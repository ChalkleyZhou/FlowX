import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { FlowXProtocolErrorPayload } from '@flowx-ai/protocol';
import { isOrganizationAdminRole } from '../auth/organization-role';
import { ACTIVE_EXECUTION_SESSION_STATUSES } from '../execution-sessions/execution-session-state';

export type WorkflowDeletionActor = {
  user: { id: string; displayName?: string };
  organization?: { id?: string | null } | null;
};

export type WorkflowDeletionOptions = {
  /** 由 HTTP 入口传入；内部级联删除不传。 */
  actor?: WorkflowDeletionActor;
  terminate?: boolean;
};

export type WorkflowDeletionTask = {
  stage: string;
  kind: 'LOCAL' | 'CLOUD' | 'CODE_DELIVERY';
  executor: string | null;
  description: string | null;
};

export type WorkflowDeletionPreview = {
  workflowRunId: string;
  requiresTermination: boolean;
  canDelete: boolean;
  blockedReason: string | null;
  activeTasks: WorkflowDeletionTask[];
  resetExecutionItemCount: number;
};

const RESETTABLE_ITEM_STATUSES = ['IN_PROGRESS', 'BLOCKED'];
const LOCAL_SOURCES = new Set(['LOCAL_OPENDESIGN', 'LOCAL_SPEC_PLAN', 'LOCAL_OD_MCP']);

export function workflowNotFound() {
  const payload: FlowXProtocolErrorPayload = { code: 'WORKFLOW_RUN_NOT_FOUND', message: '工作流不存在或已被删除。' };
  return new NotFoundException(payload);
}

export async function orWorkflowNotFound<T>(query: PromiseLike<T>): Promise<T> {
  try {
    return await query;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') throw workflowNotFound();
    throw error;
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function userId(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

async function inspect(db: Prisma.TransactionClient, id: string) {
  const workflow = await db.workflowRun.findUnique({
    where: { id },
    include: {
      workItem: { select: { ownerUserId: true, createdByUserId: true, workspace: { select: { organizationId: true } }, project: { select: { workspace: { select: { organizationId: true } } } } } },
      stageExecutions: { where: { status: 'RUNNING' }, orderBy: { createdAt: 'asc' }, include: { codeBranchSubmissions: { select: { submittedByUserId: true } } } },
      executionSessions: { where: { status: { in: [...ACTIVE_EXECUTION_SESSION_STATUSES] } }, orderBy: { createdAt: 'asc' }, include: { stageExecution: { select: { stage: true } }, executionItem: { select: { title: true } } } },
      executionPlans: { include: { items: { where: { status: { in: RESETTABLE_ITEM_STATUSES } } } } },
      _count: { select: { testDesignLinks: true, testRequestLinks: true } },
    },
  });
  if (!workflow) throw workflowNotFound();
  if (workflow.supersededByChangeId) throw new ConflictException('此流程已由正式需求变更取代，请进入新一轮流程继续操作。');

  const tasks: Array<Omit<WorkflowDeletionTask, 'executor'> & { executorIds: string[] }> = [];
  const coveredSessions = new Set<string>();
  const coveredItems = new Set<string>();

  for (const stage of workflow.stageExecutions) {
    const input = record(stage.input);
    const sessions = workflow.executionSessions.filter((session) => session.stageExecutionId === stage.id);
    sessions.forEach((session) => {
      coveredSessions.add(session.id);
      if (session.executionItemId) coveredItems.add(session.executionItemId);
    });
    const kind: WorkflowDeletionTask['kind'] = input.executor === 'CODE_DELIVERY' ? 'CODE_DELIVERY'
      : input.executor === 'LOCAL' || LOCAL_SOURCES.has(String(input.source ?? '')) || sessions.some((session) => session.executorType === 'LOCAL') ? 'LOCAL'
        : 'CLOUD';
    const executorIds = [
      ...sessions.map((session) => session.claimedByUserId),
      userId(input.claimedByUserId),
      userId(record(input.notifier).flowxUserId),
      ...stage.codeBranchSubmissions.map((submission) => submission.submittedByUserId),
    ].filter((value): value is string => !!value);
    tasks.push({ stage: stage.stage, kind, description: stage.statusMessage, executorIds });
  }

  for (const session of workflow.executionSessions) {
    if (coveredSessions.has(session.id)) continue;
    if (session.executionItemId) coveredItems.add(session.executionItemId);
    tasks.push({
      stage: session.stageExecution?.stage ?? 'EXECUTION',
      kind: session.executorType === 'LOCAL' ? 'LOCAL' : 'CLOUD',
      description: session.executionItem ? `执行项：${session.executionItem.title}` : session.summary,
      executorIds: session.claimedByUserId ? [session.claimedByUserId] : [],
    });
  }

  const items = workflow.executionPlans.flatMap((plan) => plan.items);
  for (const item of items) {
    if (coveredItems.has(item.id)) continue;
    tasks.push({ stage: 'EXECUTION', kind: 'LOCAL', description: `执行项：${item.title}`, executorIds: item.ownerUserId ? [item.ownerUserId] : [] });
  }

  return { workflow, tasks, items };
}

async function permission(db: Prisma.TransactionClient, state: Awaited<ReturnType<typeof inspect>>, actor: WorkflowDeletionActor | undefined) {
  const callerId = userId(actor?.user?.id);
  if (!callerId) throw new UnauthorizedException('请先登录。');
  const organizationId = userId(actor?.organization?.id);
  if (!organizationId) throw new ForbiddenException('需要组织上下文。');
  const { workItem } = state.workflow;
  const workflowOrganizationId = workItem.workspace?.organizationId ?? workItem.project.workspace.organizationId;
  if (workflowOrganizationId !== organizationId) throw new ForbiddenException('该工作流属于其他组织。');

  if (state.workflow._count.testDesignLinks > 0 || state.workflow._count.testRequestLinks > 0) {
    return '该工作流已关联测试设计或提测，请先解除关联后再删除。';
  }
  if (state.tasks.length === 0) return null;

  const membership = await db.userOrganization.findUnique({ where: { userId_organizationId: { userId: callerId, organizationId } } });
  if (membership && isOrganizationAdminRole(membership.role)) return null;

  const executors = new Set(state.tasks.flatMap((task) => task.executorIds));
  const ownsWorkItem = workItem.ownerUserId === callerId || workItem.createdByUserId === callerId;
  const hasUnownedTask = state.tasks.some((task) => task.executorIds.length === 0);
  const othersInvolved = [...executors].some((id) => id !== callerId);
  if (!othersInvolved && (hasUnownedTask ? ownsWorkItem : executors.has(callerId))) return null;
  return '仅当前执行人、工作项负责人（无执行人记录时）或组织管理员可以终止并删除该工作流。';
}

export async function previewWorkflowDeletion(db: Prisma.TransactionClient, id: string, actor?: WorkflowDeletionActor): Promise<WorkflowDeletionPreview> {
  const state = await inspect(db, id);
  const blockedReason = await permission(db, state, actor);
  const ids = [...new Set(state.tasks.flatMap((task) => task.executorIds))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } }) : [];
  const names = new Map(users.map((user) => [user.id, user.displayName]));
  return {
    workflowRunId: id,
    requiresTermination: state.tasks.length > 0,
    canDelete: !blockedReason,
    blockedReason,
    activeTasks: state.tasks.map(({ executorIds, ...task }) => ({
      ...task,
      executor: [...new Set(executorIds)].map((executorId) => names.get(executorId) ?? '未知成员').join('、') || null,
    })),
    resetExecutionItemCount: state.items.length,
  };
}

/** 在删除事务内复核活动任务与权限。 */
export async function prepareWorkflowDeletion(tx: Prisma.TransactionClient, id: string, options: WorkflowDeletionOptions) {
  // 先取得写锁，避免检查后被并发领取。
  const locked = await tx.workflowRun.updateMany({ where: { id }, data: { updatedAt: new Date() } });
  if (locked.count !== 1) throw workflowNotFound();
  const state = await inspect(tx, id);
  const active = state.tasks.length > 0;
  if (options.terminate || options.actor) {
    const blockedReason = await permission(tx, state, options.actor);
    if (state.workflow._count.testDesignLinks > 0 || state.workflow._count.testRequestLinks > 0) throw new ConflictException(blockedReason);
    if (active && !options.terminate) throw new BadRequestException('当前工作流仍有任务在执行中，请确认终止后再删除。');
    if (blockedReason) throw new ForbiddenException(blockedReason);
  } else if (state.workflow.stageExecutions.length > 0) {
    throw new BadRequestException('当前工作流仍有阶段在执行中，请等待完成后再删除。');
  }
}

export async function cleanupWorkflowDeletion(tx: Prisma.TransactionClient, id: string) {
  await tx.executionItem.updateMany({
    where: { executionPlan: { workflowRunId: id }, status: { in: RESETTABLE_ITEM_STATUSES } },
    data: { status: 'READY', claimKey: null, claimedAt: null, blockedReason: null },
  });
  await tx.workItem.updateMany({ where: { fixWorkflowRunId: id, status: 'FIXING' }, data: { status: 'CONFIRMED' } });
}

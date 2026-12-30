import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HumanReviewDecision } from '../common/enums';
import { WorkflowStateMachine } from '../common/workflow-state-machine';
import { ReviewArtifactsController } from '../review-artifacts/review-artifacts.controller';
import { ReviewArtifactsService } from '../review-artifacts/review-artifacts.service';
import { RepositorySyncService } from '../workspaces/repository-sync.service';
import { ContextPackageService } from '../edge/context-package.service';
import { EdgeHandoffService } from '../edge/edge-handoff.service';
import { EdgeTasksService } from '../edge/edge-tasks.service';
import { CursorLocalService } from '../cursor-local/cursor-local.service';
import { WorkItemsService } from '../work-items/work-items.service';
import { WorkflowService } from './workflow.service';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 120_000 });
const directory = mkdtempSync(join(tmpdir(), 'flowx-bug-fix-'));
const url = `file:${join(directory, 'test.db')}`;
const prisma = new PrismaClient({ datasources: { db: { url } } });
const source = join(directory, 'source');
const remote = join(directory, 'remote.git');
const previousRoot = process.env.WORKSPACE_REPOS_ROOT;
process.env.WORKSPACE_REPOS_ROOT = join(directory, 'workflows');
const sync = new RepositorySyncService(prisma as never, { getAccessTokenForProvider: vi.fn() } as never);
let organizationId: string, projectId: string, workspaceId: string, repositoryId: string;

function git(args: string[], cwd = directory) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

beforeAll(async () => {
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  const env = { ...process.env, DATABASE_URL: url };
  const sql = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', resolve('../../prisma/schema.prisma'), '--script'], { env, encoding: 'utf8' });
  execFileSync(process.execPath, [cli, 'db', 'execute', '--url', url, '--stdin'], { env, input: sql });
  organizationId = (await prisma.organization.create({ data: { provider: 'test', providerOrganizationId: 'bug-fix', name: '缺陷组织' } })).id;
  workspaceId = (await prisma.workspace.create({ data: { name: '缺陷空间', organizationId } })).id;
  projectId = (await prisma.project.create({ data: { name: '缺陷项目', workspaceId } })).id;
  git(['init', '--initial-branch=main', source]);
  git(['config', 'user.email', 'test@example.com'], source);
  git(['config', 'user.name', 'Test'], source);
  writeFileSync(join(source, 'base.txt'), 'base');
  git(['add', '.'], source);
  git(['commit', '-m', 'base'], source);
  git(['clone', '--bare', source, remote]);
  await prisma.user.create({ data: { id: 'dev-1', displayName: '开发甲' } });
  await prisma.userOrganization.create({ data: { userId: 'dev-1', organizationId } });
  repositoryId = (await prisma.repository.create({ data: { workspaceId, name: 'web', url: remote, defaultBranch: 'main', currentBranch: 'main' } })).id;
  await sync.syncWorkspaceRepositories(workspaceId);
});

afterAll(async () => {
  await prisma.$disconnect();
  rmSync(directory, { recursive: true, force: true });
  if (previousRoot === undefined) delete process.env.WORKSPACE_REPOS_ROOT;
  else process.env.WORKSPACE_REPOS_ROOT = previousRoot;
});

function harness() {
  const executeTask = vi.fn(async () => ({ patchSummary: '修复完成', changedFiles: [], codeChanges: [], diffArtifacts: [] }));
  const reviewCode = vi.fn(async () => ({ issues: [], bugs: [], missingTests: [], suggestions: [], impactScope: [] }));
  const resolveInvocationContext = vi.fn(async (_provider: string, recipient?: { flowxOrganizationId?: string | null } | null) => {
    if (recipient?.flowxOrganizationId !== organizationId) throw new Error('当前组织未配置 Codex 凭据，在线 AI 不可用。');
    return {};
  });
  const notifyStageCompleted = vi.fn();
  const resolveOnlineProvider = vi.fn(async () => 'codex');
  const service = new WorkflowService(
    prisma as never,
    new WorkflowStateMachine(),
    sync,
    { notifyStageCompleted } as never,
    { normalizeAiProvider: () => 'codex', resolveOnlineProvider, resolveInvocationContext } as never,
    { get: () => ({ executeTask, reviewCode }) } as never,
    {} as never,
    {} as never,
  );
  const jobs: Array<() => Promise<void>> = [];
  vi.spyOn(service as never, 'runInBackground' as never).mockImplementation(((_key: string, task: () => Promise<void>) => { jobs.push(task); }) as never);
  const drain = async () => {
    while (jobs.length) await jobs.shift()!();
  };
  const controller = new ReviewArtifactsController(new ReviewArtifactsService(prisma as never, service));
  const workItems = new WorkItemsService(prisma as never, service);
  const tasks = new EdgeTasksService(prisma as never);
  const context = new ContextPackageService(prisma as never);
  const local = new CursorLocalService(tasks, new EdgeHandoffService(prisma as never, service, context, workItems), context);
  return { service, controller, drain, executeTask, reviewCode, resolveInvocationContext, notifyStageCompleted, resolveOnlineProvider, workItems, tasks, local };
}

async function createBug() {
  return prisma.workItem.create({
    data: { kind: 'BUG', status: 'OPEN', title: '登录失败', description: '登录返回 500', expectedBehavior: '登录成功', workspaceId, projectId },
  });
}

function loadRun(id: string) {
  return prisma.workflowRun.findUniqueOrThrow({ where: { id }, include: { stageExecutions: { orderBy: { createdAt: 'asc' } } } });
}

describe('缺陷修复工作流', () => {
  const authSession = () => ({ user: { id: 'dev-1', displayName: '开发甲' }, organization: { id: organizationId } });

  it('准备完成后停在待执行，由用户选择执行方式并统一进入审查', async () => {
    const { service, controller, drain, executeTask, reviewCode, resolveInvocationContext } = harness();
    const bug = await createBug();

    const result = await controller.startBugFixWorkflow(bug.id, { repositoryIds: [repositoryId] }, { authSession: authSession() });
    expect(result.autoStart).toBe(false);
    await drain();

    const prepared = await loadRun(result.workflowRun.id);
    const order = ['REPOSITORY_GROUNDING', 'BRAINSTORM', 'DESIGN', 'SPEC_PLAN'];
    const stages = [...prepared.stageExecutions].sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage));
    expect(stages.map((stage) => [stage.stage, stage.status, stage.errorMessage])).toEqual([
      ['REPOSITORY_GROUNDING', 'COMPLETED', null],
      ['BRAINSTORM', 'SKIPPED', null],
      ['DESIGN', 'SKIPPED', null],
      ['SPEC_PLAN', 'COMPLETED', null],
    ]);
    expect(prepared).toMatchObject({ status: 'EXECUTION_PENDING', runType: 'BUG_FIX' });
    expect(executeTask).not.toHaveBeenCalled();

    await service.runExecution(prepared.id, undefined, undefined, authSession());
    await drain();
    expect((await loadRun(prepared.id)).status).toBe('REVIEW_PENDING');
    expect(resolveInvocationContext).toHaveBeenCalledWith('codex', expect.objectContaining({ flowxUserId: 'dev-1', flowxOrganizationId: organizationId }));

    await service.runReview(prepared.id, undefined, authSession());
    await drain();
    expect(reviewCode).toHaveBeenCalledWith(expect.objectContaining({ previousOutput: null }), {});
    expect((await loadRun(prepared.id)).status).toBe('HUMAN_REVIEW_PENDING');

    await service.decideHumanReview(prepared.id, HumanReviewDecision.ACCEPT, authSession());
    expect((await prisma.workItem.findUniqueOrThrow({ where: { id: bug.id } })).status).toBe('FIXED');
  });

  it.each(['workflow-runs', 'work-item'] as const)('通用入口 %s 启动缺陷时绑定执行计划和修复状态', async (entry) => {
    const { service, drain, workItems } = harness();
    const bug = await createBug();
    await prisma.workItem.update({ where: { id: bug.id }, data: { repositoryId } });
    const run = entry === 'workflow-runs'
      ? await service.createWorkflowRun({ workItemId: bug.id })
      : await workItems.startWorkflow(bug.id, {}, authSession());
    await drain();

    expect(await loadRun(run.id)).toMatchObject({ runType: 'BUG_FIX', status: 'EXECUTION_PENDING' });
    expect(await prisma.workItem.findUniqueOrThrow({ where: { id: bug.id } })).toMatchObject({ status: 'FIXING', fixWorkflowRunId: run.id });
    const plan = await prisma.executionPlan.findFirstOrThrow({ where: { workflowRunId: run.id }, include: { items: true } });
    expect(plan.items).toEqual([expect.objectContaining({ status: 'READY', target: 'LOCAL' })]);
    expect(await prisma.workflowRepository.findMany({ where: { workflowRunId: run.id } })).toEqual([expect.objectContaining({ repositoryId })]);
  });

  it('拒绝非开放状态的缺陷，并发启动只保留一轮', async () => {
    const { service, drain } = harness();
    const fixed = await createBug();
    await prisma.workItem.update({ where: { id: fixed.id }, data: { status: 'FIXED' } });
    await expect(service.createWorkflowRun({ workItemId: fixed.id })).rejects.toThrow('只有开放或已确认状态的缺陷');

    const bug = await createBug();
    const spy = vi.spyOn(sync, 'syncWorkspaceRepositories').mockResolvedValue(undefined as never);
    const results = await Promise.allSettled([
      service.createWorkflowRun({ workItemId: bug.id }),
      service.createWorkflowRun({ workItemId: bug.id }),
    ]);
    spy.mockRestore();
    await drain();
    expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
    expect(await prisma.workflowRun.count({ where: { workItemId: bug.id } })).toBe(1);
  });

  it('未配置在线 AI 时仍可启动工作流，显式指定不可用执行器时拒绝', async () => {
    const { service, drain, resolveOnlineProvider } = harness();
    resolveOnlineProvider.mockRejectedValue(new BadRequestException('当前组织未配置 AI 凭据，在线 AI 不可用。'));
    const bug = await createBug();
    await expect(service.createWorkflowRun({ workItemId: bug.id, aiProvider: 'cursor' })).rejects.toThrow('在线 AI 不可用');
    const run = await service.createWorkflowRun({ workItemId: bug.id });
    await drain();
    expect((await loadRun(run.id)).status).toBe('EXECUTION_PENDING');
  });

  it('本地领取返回交接信息，返工后可以再次领取', async () => {
    const { service, drain, workItems, tasks, local } = harness();
    const bug = await createBug();
    await prisma.workItem.update({ where: { id: bug.id }, data: { reproductionSteps: ['打开登录页'] } });
    const run = await service.createWorkflowRun({ workItemId: bug.id, repositoryIds: [repositoryId] });
    const item = await prisma.executionItem.findFirstOrThrow({ where: { executionPlan: { workflowRunId: run.id } } });
    await expect(workItems.claimExecutionItem(item.id, { userId: 'dev-1', claimKey: `${run.id}-early` }, authSession())).rejects.toThrow('尚未进入执行阶段');
    await drain();

    const position = (await tasks.listWorkflowPositions({ workflowRunId: run.id, session: authSession() })).items[0];
    expect(position.executionItems).toEqual([expect.objectContaining({ id: item.id, status: 'READY' })]);
    const listed = (await tasks.listTasks({ projectId, pageSize: 100, session: authSession() })).items.find((task) => task.id === item.id);
    expect(listed).toMatchObject({ eligible: true, repository: { id: repositoryId } });

    const claimed = await workItems.claimExecutionItem(item.id, { userId: 'dev-1', claimKey: `${run.id}-1` }, authSession());
    const repository = await prisma.workflowRepository.findFirstOrThrow({ where: { workflowRunId: run.id } });
    expect(claimed).toMatchObject({
      handoff: {
        workflowRunId: run.id,
        executionSessionId: claimed.executionSessionId,
        workItem: { kind: 'BUG', description: expect.stringContaining('打开登录页') },
        repositories: [expect.objectContaining({ workflowRepositoryId: repository.id, workingBranch: repository.workingBranch })],
      },
    });
    const retried = await workItems.claimExecutionItem(item.id, { userId: 'dev-1', claimKey: `${run.id}-1` }, authSession());
    expect(retried).toMatchObject({ handoff: { executionSessionId: claimed.executionSessionId } });
    expect(await local.getTaskContext(item.id, authSession())).toMatchObject({ handoff: { executionSessionId: claimed.executionSessionId } });
    expect(await local.getTaskContext(item.id, { user: { id: 'other', displayName: '其他人' }, organization: { id: organizationId } })).not.toHaveProperty('handoff');

    await service.cancelLocalExecution(run.id);
    await service.runExecution(run.id, undefined, undefined, authSession());
    await drain();
    await service.skipReview(run.id, authSession());
    await service.decideHumanReview(run.id, HumanReviewDecision.REWORK, authSession());
    expect(await prisma.executionItem.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ status: 'READY', claimKey: null, completedAt: null });
    expect((await prisma.workItem.findUniqueOrThrow({ where: { id: bug.id } })).status).toBe('FIXING');
    await expect(workItems.claimExecutionItem(item.id, { userId: 'dev-1', claimKey: `${run.id}-2` }, authSession())).resolves.toHaveProperty('handoff');
  });

  it('失败工作流的执行项不进入任务列表，也不阻止删除缺陷', async () => {
    const { service, drain, workItems, tasks } = harness();
    const bug = await createBug();
    const spy = vi.spyOn(sync, 'prepareWorkflowRepositories').mockRejectedValueOnce(new Error('clone failed'));
    await expect(service.createWorkflowRun({ workItemId: bug.id })).rejects.toThrow('clone failed');
    spy.mockRestore();
    await drain();
    expect((await prisma.workItem.findUniqueOrThrow({ where: { id: bug.id } })).status).toBe('CONFIRMED');
    const listed = await tasks.listTasks({ projectId, pageSize: 100, session: authSession() });
    expect(listed.items.some((task) => task.workItemId === bug.id)).toBe(false);
    await prisma.workItem.update({ where: { id: bug.id }, data: { reportedByUserId: 'dev-1' } });
    await expect(workItems.remove(bug.id, authSession())).resolves.toMatchObject({ id: bug.id });
  });

  it('工作流直接挂在缺陷上，执行和审查使用组装后的缺陷上下文', async () => {
    const { service, controller, drain, executeTask, reviewCode } = harness();
    const bug = await createBug();
    await prisma.workItem.update({ where: { id: bug.id }, data: { actualBehavior: '页面报错', reproductionSteps: ['打开登录页'] } });
    const before = await prisma.workItem.count({ where: { kind: 'REQUIREMENT' } });

    const result = await controller.startBugFixWorkflow(bug.id, { repositoryIds: [repositoryId] }, { authSession: authSession() });
    await drain();
    await service.runExecution(result.workflowRun.id, undefined, undefined, authSession());
    await drain();

    expect(result.workflowRun.workItemId).toBe(bug.id);
    expect(result.workItem.id).toBe(bug.id);
    expect(await prisma.workItem.count({ where: { kind: 'REQUIREMENT' } })).toBe(before);
    const stored = await prisma.workItem.findUniqueOrThrow({ where: { id: bug.id } });
    expect(stored).toMatchObject({ status: 'FIXING', fixWorkItemId: null, fixWorkflowRunId: result.workflowRun.id, description: '登录返回 500', acceptanceCriteria: '' });

    const context = expect.objectContaining({
      id: bug.id,
      title: '登录失败',
      description: expect.stringMatching(/登录返回 500[\s\S]*打开登录页[\s\S]*页面报错/),
      acceptanceCriteria: '登录成功',
    });
    expect(executeTask).toHaveBeenCalledWith(expect.objectContaining({ workItem: context }), {});
    await service.runReview(result.workflowRun.id, undefined, authSession());
    await drain();
    expect(reviewCode).toHaveBeenCalledWith(expect.objectContaining({ workItem: context }), {});
  });

  it('仓库校验失败时不留下任何新工作项，重试时仍挂在缺陷上', async () => {
    const { service, drain } = harness();
    const bug = await createBug();
    const before = await prisma.workItem.count();

    await expect(service.createBugFixWorkflowRun(bug.id, { repositoryIds: ['missing'] })).rejects.toThrow();
    expect(await prisma.workItem.count()).toBe(before);
    expect((await prisma.workItem.findUniqueOrThrow({ where: { id: bug.id } })).status).toBe('OPEN');

    const first = await service.createBugFixWorkflowRun(bug.id, { repositoryIds: [repositoryId] });
    await drain();
    await prisma.workflowRun.update({ where: { id: first.workflowRun.id }, data: { status: 'FAILED' } });
    await prisma.workItem.update({ where: { id: bug.id }, data: { status: 'CONFIRMED' } });
    const second = await service.createBugFixWorkflowRun(bug.id, { repositoryIds: [repositoryId] });
    await drain();
    expect(second.workflowRun.workItemId).toBe(bug.id);
    expect(await prisma.workItem.count()).toBe(before);
  });

  it('保留历史修复需求及其旧工作流上下文，新一轮修复挂在缺陷上', async () => {
    const { service, drain, executeTask } = harness();
    const legacy = await prisma.workItem.create({
      data: { kind: 'REQUIREMENT', title: '[BugFix] 登录失败', description: '历史描述', acceptanceCriteria: '历史标准', workspaceId, projectId },
    });
    const bug = await createBug();
    await prisma.workItem.update({ where: { id: bug.id }, data: { fixWorkItemId: legacy.id } });

    const { workflowRun } = await service.createBugFixWorkflowRun(bug.id, { repositoryIds: [repositoryId] });
    await drain();
    expect(workflowRun.workItemId).toBe(bug.id);
    expect((await prisma.workItem.findUniqueOrThrow({ where: { id: bug.id } })).fixWorkItemId).toBe(legacy.id);

    await prisma.workflowRun.update({ where: { id: workflowRun.id }, data: { workItemId: legacy.id, status: 'EXECUTION_PENDING', currentStage: 'EXECUTION' } });
    await service.runExecution(workflowRun.id, undefined, { triggerType: 'bug_fix' });
    await drain();
    expect(executeTask).toHaveBeenCalledWith(expect.objectContaining({
      workItem: expect.objectContaining({ id: legacy.id, description: '历史描述', acceptanceCriteria: '历史标准' }),
    }), {});
    expect((await loadRun(workflowRun.id)).status).toBe('HUMAN_REVIEW_PENDING');
    await service.decideHumanReview(workflowRun.id, HumanReviewDecision.ACCEPT, authSession());
    expect((await prisma.workItem.findUniqueOrThrow({ where: { id: bug.id } })).status).toBe('FIXED');
  });

  it('LOCAL_CHAT bootstrap 同样通过真实状态机', async () => {
    const { service, drain } = harness();
    const bug = await createBug();

    const workflow = await service.createLocalChatBugWorkflowRun(bug.id, { repositoryIds: [repositoryId] });
    await drain();

    const run = await loadRun(workflow.id);
    expect(run.workItemId).toBe(bug.id);
    expect(run.status).toBe('EXECUTION_PENDING');
    expect(run.stageExecutions.filter((stage) => stage.status === 'PENDING' && stage.stage !== 'EXECUTION')).toEqual([]);
    expect(run.stageExecutions.filter((stage) => stage.stage === 'SPEC_PLAN').map((stage) => stage.status)).toEqual(['COMPLETED']);
    const payload = await prisma.workflowRun.findUniqueOrThrow({
      where: { id: workflow.id },
      include: { workItem: { include: { changes: true, executionPlans: { include: { items: true } } } }, stageExecutions: true, workflowRepositories: true },
    });
    const handoff = await (service as unknown as {
      buildLocalHandoffForWorkflow: (workflow: unknown, status: string, session: unknown) => Promise<{ workItem: Record<string, string>; executionItem: Record<string, string> }>;
    }).buildLocalHandoffForWorkflow(payload, 'EXECUTION_RUNNING', { id: 's1', traceId: 't1', protocolVersion: '1' });
    expect(handoff.workItem).toMatchObject({ id: bug.id, kind: 'BUG', acceptanceCriteria: '登录成功' });
  });
});

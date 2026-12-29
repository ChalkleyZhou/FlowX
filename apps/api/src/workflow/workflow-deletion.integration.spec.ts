import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkflowStateMachine } from '../common/workflow-state-machine';
import { WorkflowService } from './workflow.service';

const directory = mkdtempSync(join(tmpdir(), 'flowx-workflow-deletion-'));
const url = `file:${join(directory, 'test.db')}`;
const prisma = new PrismaClient({ datasources: { db: { url } } });
const removeWorkflowStorage = vi.fn(async (_id: string) => undefined);
const brainstorm = vi.fn();
const service = new WorkflowService(
  prisma as never,
  new WorkflowStateMachine(),
  { removeWorkflowStorage } as never,
  { notifyStageCompleted: vi.fn() } as never,
  { normalizeAiProvider: () => 'codex', resolveInvocationContext: async () => ({}) } as never,
  { get: () => ({ brainstorm }) } as never,
  {} as never,
  {} as never,
);

let orgId: string;
let otherOrgId: string;
let workspaceId: string;
let projectId: string;
let executor: string;
let member: string;
let admin: string;

beforeAll(async () => {
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  const env = { ...process.env, DATABASE_URL: url };
  const sql = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', resolve('../../prisma/schema.prisma'), '--script'], { env, encoding: 'utf8' });
  execFileSync(process.execPath, [cli, 'db', 'execute', '--url', url, '--stdin'], { env, input: sql, stdio: ['pipe', 'pipe', 'pipe'] });
  orgId = (await prisma.organization.create({ data: { provider: 'test', providerOrganizationId: randomUUID(), name: '删除测试组织' } })).id;
  otherOrgId = (await prisma.organization.create({ data: { provider: 'test', providerOrganizationId: randomUUID(), name: '其他组织' } })).id;
  executor = (await prisma.user.create({ data: { displayName: '执行人' } })).id;
  member = (await prisma.user.create({ data: { displayName: '成员' } })).id;
  admin = (await prisma.user.create({ data: { displayName: '管理员' } })).id;
  await prisma.userOrganization.createMany({ data: [
    { userId: executor, organizationId: orgId, role: 'member' },
    { userId: member, organizationId: orgId, role: 'member' },
    { userId: admin, organizationId: orgId, role: 'admin' },
    { userId: admin, organizationId: otherOrgId, role: 'admin' },
  ] });
  workspaceId = (await prisma.workspace.create({ data: { name: '删除空间', organizationId: orgId } })).id;
  projectId = (await prisma.project.create({ data: { name: '删除项目', workspaceId } })).id;
}, 60_000);

afterAll(async () => { await prisma.$disconnect(); rmSync(directory, { recursive: true, force: true }); });
beforeEach(() => { removeWorkflowStorage.mockClear(); brainstorm.mockReset(); });

function actor(userId: string, organizationId = orgId) {
  return { user: { id: userId, displayName: userId }, organization: { id: organizationId } };
}

async function createRun(options: { kind?: string; stage?: string; status?: string; stageStatus?: string; ownerUserId?: string; input?: object } = {}) {
  const stage = options.stage ?? 'DESIGN';
  const item = await prisma.workItem.create({ data: {
    kind: options.kind ?? 'REQUIREMENT', title: '待删除流程', description: '', acceptanceCriteria: '', workspaceId, projectId,
    ownerUserId: options.ownerUserId ?? null,
  } });
  const run = await prisma.workflowRun.create({ data: { workItemId: item.id, status: options.status ?? `${stage}_PENDING`, currentStage: stage } });
  const stageExecution = await prisma.stageExecution.create({ data: {
    workflowRunId: run.id, stage, status: options.stageStatus ?? 'PENDING', ...(options.input ? { input: options.input } : {}),
  } });
  return { item, run, stageExecution };
}

describe('工作流删除', () => {
  it.each(['REQUIREMENT', 'ISSUE', 'BUG'])('%s 的执行中工作流需要显式终止，执行人可以终止并删除', async (kind) => {
    const { run } = await createRun({ kind });
    const { handoff } = await service.claimLocalDesign(run.id, actor(executor));

    await expect(service.deleteWorkflowRun(run.id)).rejects.toMatchObject({ status: 400 });
    await expect(service.deleteWorkflowRun(run.id, { actor: actor(executor) })).rejects.toMatchObject({ status: 400 });

    const preview = await service.getWorkflowDeletionPreview(run.id, actor(executor));
    expect(preview).toMatchObject({ workflowRunId: run.id, requiresTermination: true, canDelete: true });
    expect(preview.activeTasks).toEqual([expect.objectContaining({ stage: 'DESIGN', kind: 'LOCAL', executor: '执行人' })]);

    await expect(service.deleteWorkflowRun(run.id, { terminate: true, actor: actor(executor) })).resolves.toEqual({ success: true });
    expect(await prisma.workflowRun.findUnique({ where: { id: run.id } })).toBeNull();
    expect(await prisma.executionSession.findUnique({ where: { id: handoff.executionSessionId } })).toBeNull();
    expect(removeWorkflowStorage).toHaveBeenCalledWith(run.id);

    await expect(service.completeLocalDesignSession(handoff.executionSessionId, {} as never, { userId: executor, organizationId: orgId }))
      .rejects.toMatchObject({ status: 404, response: { code: 'EXECUTION_SESSION_NOT_FOUND' } });
    await expect(service.getLocalDesignHandoff(run.id, actor(executor)))
      .rejects.toMatchObject({ status: 404, response: { code: 'WORKFLOW_RUN_NOT_FOUND' } });
    await expect(service.findDetail(run.id))
      .rejects.toMatchObject({ status: 404, response: { code: 'WORKFLOW_RUN_NOT_FOUND' } });
  });

  it('其他成员不能终止别人的任务，管理员可以，跨组织被拒绝', async () => {
    const { run } = await createRun({ stage: 'BRAINSTORM' });
    await service.claimLocalBrainstorm(run.id, actor(executor));

    const preview = await service.getWorkflowDeletionPreview(run.id, actor(member));
    expect(preview.canDelete).toBe(false);
    expect(preview.blockedReason).toBeTruthy();
    await expect(service.deleteWorkflowRun(run.id, { terminate: true, actor: actor(member) })).rejects.toMatchObject({ status: 403 });
    await expect(service.getWorkflowDeletionPreview(run.id, actor(admin, otherOrgId))).rejects.toMatchObject({ status: 403 });
    await expect(service.deleteWorkflowRun(run.id, { terminate: true, actor: actor(admin, otherOrgId) })).rejects.toMatchObject({ status: 403 });
    await expect(service.deleteWorkflowRun(run.id, { terminate: true })).rejects.toMatchObject({ status: 401 });

    await service.deleteWorkflowRun(run.id, { terminate: true, actor: actor(admin) });
    expect(await prisma.workflowRun.count({ where: { id: run.id } })).toBe(0);
  });

  it('没有执行人记录的任务由工作项负责人终止', async () => {
    const { run } = await createRun({ stage: 'REPOSITORY_GROUNDING', stageStatus: 'RUNNING', ownerUserId: member });
    expect((await service.getWorkflowDeletionPreview(run.id, actor(executor))).canDelete).toBe(false);
    const preview = await service.getWorkflowDeletionPreview(run.id, actor(member));
    expect(preview.canDelete).toBe(true);
    expect(preview.activeTasks[0]).toMatchObject({ kind: 'CLOUD', executor: null });
    await service.deleteWorkflowRun(run.id, { terminate: true, actor: actor(member) });
  });

  it('分支交付阶段由提交人终止', async () => {
    const { run, stageExecution } = await createRun({ stage: 'EXECUTION', status: 'EXECUTION_RUNNING', stageStatus: 'RUNNING', input: { executor: 'CODE_DELIVERY' } });
    const repository = await prisma.workflowRepository.create({ data: { workflowRunId: run.id, name: 'web', url: 'https://example.com/web.git', baseBranch: 'main', workingBranch: 'feature' } });
    await prisma.codeBranchSubmission.create({ data: { workflowRunId: run.id, stageExecutionId: stageExecution.id, workflowRepositoryId: repository.id, submittedByUserId: executor, branch: 'feature', headSha: 'abc' } });
    const preview = await service.getWorkflowDeletionPreview(run.id, actor(executor));
    expect(preview.activeTasks[0]).toMatchObject({ kind: 'CODE_DELIVERY', executor: '执行人' });
    await service.deleteWorkflowRun(run.id, { terminate: true, actor: actor(executor) });
  });

  it('重置未完成执行项并保留已完成执行项', async () => {
    const { item, run } = await createRun({ stage: 'SPEC_PLAN' });
    const plan = await prisma.executionPlan.create({ data: {
      workItemId: item.id, workflowRunId: run.id, status: 'CONFIRMED', strategy: 'MANUAL',
      items: { create: [
        { title: '进行中', status: 'IN_PROGRESS', ownerUserId: executor, claimKey: randomUUID(), claimedAt: new Date() },
        { title: '阻塞', status: 'BLOCKED', ownerUserId: executor, claimKey: randomUUID(), claimedAt: new Date(), blockedReason: '等待' },
        { title: '完成', status: 'COMPLETED', ownerUserId: member },
      ] },
    }, include: { items: true } });
    const active = plan.items.find((entry) => entry.title === '进行中')!;
    await prisma.executionSession.create({ data: {
      workflowRunId: run.id, executionItemId: active.id, organizationId: orgId, workspaceId, projectId,
      status: 'RUNNING', executorType: 'LOCAL', sourceTool: 'flowx-local', protocolVersion: '1', traceId: randomUUID(), claimedByUserId: executor,
    } });

    await expect(service.deleteWorkflowRun(run.id, { actor: actor(executor) })).rejects.toMatchObject({ status: 400 });
    const preview = await service.getWorkflowDeletionPreview(run.id, actor(executor));
    expect(preview.requiresTermination).toBe(true);
    expect(preview.resetExecutionItemCount).toBe(2);

    await service.deleteWorkflowRun(run.id, { terminate: true, actor: actor(executor) });
    const after = await prisma.executionPlan.findUniqueOrThrow({ where: { id: plan.id }, include: { items: true } });
    expect(after.workflowRunId).toBeNull();
    for (const title of ['进行中', '阻塞']) {
      expect(after.items.find((entry) => entry.title === title)).toMatchObject({ status: 'READY', claimKey: null, claimedAt: null, blockedReason: null });
    }
    expect(after.items.find((entry) => entry.title === '完成')?.status).toBe('COMPLETED');
  });

  it('空闲工作流保持原有删除方式', async () => {
    const { run } = await createRun();
    expect(await service.getWorkflowDeletionPreview(run.id, actor(member))).toMatchObject({ requiresTermination: false, canDelete: true, activeTasks: [] });
    await service.deleteWorkflowRun(run.id, { actor: actor(member) });
    expect(await prisma.workflowRun.count({ where: { id: run.id } })).toBe(0);
  });

  it('删除缺陷修复工作流后缺陷回到已确认', async () => {
    const { item, run } = await createRun({ kind: 'BUG', stage: 'REPOSITORY_GROUNDING', stageStatus: 'RUNNING', ownerUserId: member });
    await prisma.workItem.update({ where: { id: item.id }, data: { status: 'FIXING', fixWorkflowRunId: run.id } });
    await service.deleteWorkflowRun(run.id, { terminate: true, actor: actor(member) });
    expect(await prisma.workItem.findUniqueOrThrow({ where: { id: item.id } })).toMatchObject({ status: 'CONFIRMED', fixWorkflowRunId: null });
  });

  it('云端任务在删除后结束时丢弃结果并再次清理工作副本', async () => {
    const { run } = await createRun({ stage: 'BRAINSTORM' });
    let finish: (value: unknown) => void = () => undefined;
    brainstorm.mockImplementation(() => new Promise((resolveJob) => { finish = resolveJob; }));
    await service.runBrainstorm(run.id, actor(executor));
    await vi.waitFor(() => expect(brainstorm).toHaveBeenCalled());

    await service.deleteWorkflowRun(run.id, { terminate: true, actor: actor(executor) });
    expect(removeWorkflowStorage).toHaveBeenCalledTimes(1);
    finish({ summary: '迟到结果' });
    await vi.waitFor(() => expect(removeWorkflowStorage).toHaveBeenCalledTimes(2));
    expect(await prisma.stageExecution.count({ where: { workflowRunId: run.id } })).toBe(0);
  });
});

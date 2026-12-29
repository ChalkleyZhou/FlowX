import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import planSchema from '../ai/dingtalk-robot-plan.output.schema.json';
import { AuthService } from '../auth/auth.service';
import { ContextPackageService } from '../edge/context-package.service';
import { EdgeTasksService } from '../edge/edge-tasks.service';
import { OrganizationContextService } from '../prisma/organization-context.service';
import { applyOrganizationScope, isOrganizationScopedModel } from '../prisma/organization-scope';
import type { PrismaService } from '../prisma/prisma.service';
import { ProjectLabelsService } from '../projects/project-labels.service';
import { ProjectVersionsService } from '../projects/project-versions.service';
import { ProjectsService } from '../projects/projects.service';
import { CaseLibrariesService } from '../quality/case-libraries.service';
import { TestDesignsService } from '../quality/test-designs.service';
import { TestReportsService } from '../quality/test-reports.service';
import { TestRequestsService } from '../quality/test-requests.service';
import { TestRunsService } from '../quality/test-runs.service';
import { WorkItemInsightService } from '../work-items/work-item-insight.service';
import { WorkItemsService } from '../work-items/work-items.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import type { RobotQuery } from './dingtalk-robot-ai.service';
import { sanitizeRobotContext } from './dingtalk-robot-context';
import { DingTalkRobotIdentityService, type DingTalkRobotCaller } from './dingtalk-robot-identity.service';
import { DingTalkRobotQueryService } from './dingtalk-robot-query.service';

const directory = mkdtempSync(join(tmpdir(), 'flowx-dingtalk-robot-'));
const url = `file:${join(directory, 'test.db')}`;
// 显式指定临时数据库，避免 PrismaService 回落到开发库。
const context = new OrganizationContextService();
const prisma = new PrismaClient({ datasources: { db: { url } } }).$extends({
  query: {
    $allModels: {
      $allOperations({ model, operation, args, query }) {
        const scope = context.getScope();
        if (!scope?.organizationId || !isOrganizationScopedModel(model)) return query(args);
        return query(applyOrganizationScope(model, operation, args, scope.organizationId));
      },
    },
  },
}) as unknown as PrismaService;

const insight = new WorkItemInsightService(prisma);
const fetchStaffUnionId = vi.fn(async (staffId: string) => `union-${staffId}`);
const identity = new DingTalkRobotIdentityService(prisma, { fetchStaffUnionId } as never);
const unused = {} as never;
const designs = new TestDesignsService(prisma, unused, unused);
const queries = new DingTalkRobotQueryService(
  insight,
  new WorkItemsService(prisma, unused),
  new AuthService(prisma, unused, unused),
  new ProjectsService(prisma),
  new ProjectVersionsService(prisma),
  new ProjectLabelsService(prisma),
  new WorkspacesService(prisma, unused, context),
  new EdgeTasksService(prisma),
  new ContextPackageService(prisma),
  new CaseLibrariesService(prisma),
  designs,
  new TestRequestsService(prisma, designs),
  new TestRunsService(prisma),
  new TestReportsService(prisma, unused),
);

const ids = { org: '', me: '', other: '', project: '', second: '', version: '' };
let caller: DingTalkRobotCaller;

async function member(organizationId: string, name: string, providerUserId: string, status = 'ACTIVE') {
  const user = await prisma.user.create({ data: { displayName: name, status, email: `${providerUserId}@example.com` } });
  await prisma.userOrganization.create({ data: { userId: user.id, organizationId } });
  await prisma.authIdentity.create({ data: { userId: user.id, provider: 'dingtalk', providerUserId, providerUnionId: providerUserId.startsWith('union-') ? providerUserId : null } });
  return user.id;
}

function query(tool: string, overrides: Partial<RobotQuery> = {}): RobotQuery {
  return {
    tool, projectId: '', versionId: '', member: '', target: '', keyword: '', label: '', status: '', kind: '', priority: '', collection: '',
    memberRole: 'OWNER', unfinishedOnly: false, workItemStatuses: [], severities: [], planningStatus: '', limit: 10, ...overrides,
  };
}

type ResultData = {
  total: number;
  title: string;
  items: Array<{ title: string; url: string }>;
  byProject: unknown[];
  executionTasks: { items: Array<{ owner: string }> };
};

async function execute(tool: string, overrides: Partial<RobotQuery> = {}) {
  return context.run({ organizationId: caller.organizationId }, async () => {
    const projects = await insight.listScopeProjects(caller.organizationId);
    const results = await queries.execute([query(tool, overrides)], caller, projects, 'https://flowx.example.com');
    return sanitizeRobotContext(results, 'https://flowx.example.com')[0] as { error?: string; data?: ResultData };
  });
}

beforeAll(async () => {
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  const env = { ...process.env, DATABASE_URL: url };
  const sql = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', resolve('../../prisma/schema.prisma'), '--script'], { env, encoding: 'utf8' });
  execFileSync(process.execPath, [cli, 'db', 'execute', '--url', url, '--stdin'], { env, input: sql, stdio: ['pipe', 'pipe', 'pipe'] });

  const org = await prisma.organization.create({ data: { provider: 'dingtalk', providerOrganizationId: 'corp-1', name: '组织一' } });
  const foreign = await prisma.organization.create({ data: { provider: 'dingtalk', providerOrganizationId: 'corp-2', name: '组织二' } });
  ids.org = org.id;
  ids.me = await member(org.id, '张三', 'union-me');
  ids.other = await member(org.id, '李四', 'staff:corp-1:other');
  await member(org.id, '停用', 'union-disabled', 'DISABLED');
  await member(foreign.id, '外部', 'union-foreign');
  caller = { userId: ids.me, displayName: '张三', organizationId: org.id, organizationName: '组织一', corpId: 'corp-1' };

  const workspaceId = (await prisma.workspace.create({ data: { organizationId: org.id, name: '工作区' } })).id;
  const foreignWorkspace = (await prisma.workspace.create({ data: { organizationId: foreign.id, name: '外部工作区' } })).id;
  ids.project = (await prisma.project.create({ data: { workspaceId, name: '项目甲' } })).id;
  ids.second = (await prisma.project.create({ data: { workspaceId, name: '项目乙' } })).id;
  ids.version = (await prisma.projectVersion.create({ data: { projectId: ids.project, name: 'v1' } })).id;
  await prisma.project.update({ where: { id: ids.project }, data: { currentVersionId: ids.version } });
  const archived = (await prisma.project.create({ data: { workspaceId, name: '归档项目', status: 'ARCHIVED' } })).id;
  const foreignProject = (await prisma.project.create({ data: { workspaceId: foreignWorkspace, name: '外部项目' } })).id;
  const foreignVersion = (await prisma.projectVersion.create({ data: { projectId: foreignProject, name: 'fv' } })).id;

  const label = await prisma.projectLabel.create({ data: { projectId: ids.project, name: '登录', nameKey: '登录' } });
  const base = { kind: 'BUG', projectId: ids.project, workspaceId, ownerUserId: ids.me, status: 'OPEN' };
  const bug = await prisma.workItem.create({ data: { ...base, displayCode: 'BUG-001', title: '登录白屏', severity: 'CRITICAL', status: 'FIXING', priority: 'URGENT', versionId: ids.version, labels: { create: { labelId: label.id } }, members: { create: { userId: ids.other, role: 'VERIFIER' } } } });
  await prisma.workItem.createMany({
    data: [
      { ...base, displayCode: 'BUG-002', title: '列表卡顿', severity: 'LOW' },
      { ...base, displayCode: 'BUG-001', title: '乙缺陷', projectId: ids.second, status: 'REPRODUCING', severity: 'MEDIUM' },
      ...['FIXED', 'VERIFIED', 'CLOSED', 'WONT_FIX'].map((status) => ({ ...base, title: status, status })),
      { ...base, title: '别人的缺陷', ownerUserId: ids.other },
      { kind: 'REQUIREMENT', projectId: ids.project, workspaceId, ownerUserId: ids.me, status: 'ACTIVE', title: '新需求', displayCode: 'REQ-001' },
      { ...base, title: '归档项目缺陷', projectId: archived },
      { ...base, title: '外部缺陷', projectId: foreignProject, workspaceId: foreignWorkspace },
    ],
  });
  const workflow = await prisma.workflowRun.create({ data: { workItemId: bug.id, status: 'EXECUTION_PENDING' } });
  await prisma.stageExecution.create({ data: { workflowRunId: workflow.id, stage: 'SPEC_PLAN', status: 'COMPLETED', output: { summary: '修复登录', token: 'hidden', repository: { name: 'web', url: 'https://user:pass@example.com/web.git' } } } });
  await prisma.executionPlan.create({ data: { workItemId: bug.id, workflowRunId: workflow.id, status: 'CONFIRMED', items: { create: { title: '修复白屏', status: 'READY', ownerUserId: ids.me } } } });
  await prisma.repository.create({ data: { workspaceId, name: 'web', url: 'https://user:pass@example.com/web.git', localPath: '/srv/web' } });

  const library = await prisma.testCaseLibrary.create({ data: { workspaceId, projectId: ids.project, scope: 'PROJECT', name: '回归库' } });
  const module = await prisma.testCaseModule.create({ data: { libraryId: library.id, name: '账号模块' } });
  await prisma.testCaseDefinition.create({ data: { libraryId: library.id, moduleId: module.id, title: '登录用例', steps: ['打开'], expected: '成功', priority: 'P0' } });
  const scope = { workspaceId, projectId: ids.project, projectVersionId: ids.version };
  await prisma.testDesign.create({ data: { ...scope, sourceFingerprint: 'f', sourceSummary: {}, workItems: { create: { workItemId: bug.id } } } });
  const request = await prisma.testRequest.create({ data: { ...scope, title: '首轮提测', traceId: 't1' } });
  const plan = await prisma.testPlan.create({ data: { testRequestId: request.id } });
  await prisma.testRun.create({ data: { testPlanId: plan.id, name: '冒烟一轮', runType: 'LOCAL_SMOKE' } });
  await prisma.testRequest.create({ data: { workspaceId: foreignWorkspace, projectId: foreignProject, projectVersionId: foreignVersion, title: '外部提测', traceId: 't2' } });
}, 30_000);

afterAll(async () => {
  await prisma.$disconnect();
  rmSync(directory, { recursive: true, force: true });
});

describe('钉钉机器人身份识别', () => {
  it('通过 unionId 或 staff 键匹配当前组织成员', async () => {
    await expect(identity.resolve('corp-1', 'me')).resolves.toMatchObject({ userId: ids.me, organizationId: ids.org });
    await expect(identity.resolve('corp-1', 'other')).resolves.toMatchObject({ userId: ids.other });
  });

  it('拒绝未知企业、未知成员、停用成员和其他组织成员', async () => {
    await expect(identity.resolve('corp-x', 'me')).resolves.toBeNull();
    for (const staffId of ['nobody', 'disabled', 'foreign']) {
      await expect(identity.resolve('corp-1', staffId)).resolves.toBeNull();
    }
  });

  it('钉钉身份查询失败时抛错', async () => {
    fetchStaffUnionId.mockRejectedValueOnce(new Error('failed'));
    await expect(identity.resolve('corp-1', 'broken')).rejects.toThrow('failed');
  });
});

describe('钉钉机器人查询', () => {
  it('统计本人未修复缺陷', async () => {
    const { data } = await execute('WORK_ITEMS', { member: 'ME', kind: 'BUG', unfinishedOnly: true, limit: 2 });
    expect(data?.total).toBe(3);
    expect(data?.items.map((item: { title: string }) => item.title)).toEqual(['登录白屏', '乙缺陷']);
    expect(data?.byProject).toEqual([{ project: '项目甲', count: 2 }, { project: '项目乙', count: 1 }]);
    expect(data?.items[0].url).toMatch(/^https:\/\/flowx\.example\.com\/bugs\//);
  });

  it('支持查询其他成员、验证者和标签', async () => {
    expect((await execute('WORK_ITEMS', { member: '李四' })).data?.total).toBe(1);
    expect((await execute('WORK_ITEMS', { member: '李四', memberRole: 'VERIFIER' })).data?.total).toBe(1);
    expect((await execute('WORK_ITEMS', { projectId: ids.project, label: '登录' })).data?.total).toBe(1);
    expect((await execute('WORK_ITEMS', { kind: 'REQUIREMENT', unfinishedOnly: true })).data?.items[0].title).toBe('新需求');
    expect((await execute('WORK_ITEMS', { member: '外部' })).error).toContain('没有找到成员');
  });

  it('编号歧义时提示补充项目', async () => {
    expect((await execute('WORK_ITEM_DETAIL', { target: 'BUG-001' })).error).toContain('匹配到多个工作项');
    expect((await execute('WORK_ITEM_DETAIL', { target: 'bug-001', projectId: ids.project })).data?.title).toBe('登录白屏');
    expect((await execute('WORK_ITEM_DETAIL', { target: '外部缺陷' })).error).toContain('没有找到工作项');
  });

  const cases: Record<string, Partial<RobotQuery>> = {
    MEMBERS: {}, PROJECTS: {}, VERSIONS: {}, REPOSITORIES: {}, LABELS: {}, WORK_ITEMS: {},
    WORK_ITEM_DETAIL: { target: 'BUG-001' }, TASKS: {}, TASK_CONTEXT: { target: 'BUG-001' },
    WORKFLOWS: {}, WORKFLOW_DETAIL: { target: 'BUG-001' }, CASE_LIBRARIES: {}, CASE_MODULES: {},
    TEST_CASES: { target: '账号模块' }, TEST_DESIGNS: { target: 'BUG-001' }, TEST_REQUESTS: { target: '首轮提测' },
    TEST_RUNS: { target: '冒烟一轮' }, TEST_REPORTS: {},
  };

  it('覆盖全部查询工具', () => {
    expect(Object.keys(cases)).toEqual(planSchema.properties.queries.items.properties.tool.enum);
  });

  it.each(Object.entries(cases))('%s 可以执行且不泄露外部或敏感数据', async (tool, overrides) => {
    const result = await execute(tool, { projectId: ids.project, ...overrides });
    expect(result.error).toBeUndefined();
    expect(result.data).toBeDefined();
    const serialized = JSON.stringify(result);
    for (const leaked of ['外部', 'user:pass', '/srv/web', '@example.com', 'hidden']) expect(serialized).not.toContain(leaked);
  });

  it('全局查询限定在当前组织', async () => {
    expect((await execute('TEST_REQUESTS')).data?.total).toBe(1);
    expect(JSON.stringify(await execute('PROJECTS'))).not.toContain('外部项目');
    expect((await execute('TASKS')).data?.executionTasks.items[0].owner).toBe('张三');
    expect((await execute('WORKFLOWS', { projectId: ids.second })).data?.total).toBe(0);
    expect((await execute('WORKFLOWS', { projectId: ids.project })).data?.total).toBe(1);
  });

  it.each([
    ['TEST_DESIGNS', 'BUG-001', ['candidates', 'smoke-cases', 'work-items', 'workflows']],
    ['TEST_REQUESTS', '首轮提测', ['work-items', 'snapshots', 'workflows', 'artifacts']],
    ['TEST_RUNS', '冒烟一轮', ['cases', 'targets', 'executions']],
  ] as const)('%s 支持展开各类明细', async (tool, target, collections) => {
    for (const collection of collections) {
      const result = await execute(tool, { projectId: ids.project, target, collection });
      expect(result.error).toBeUndefined();
      expect(result.data).toHaveProperty(collection);
    }
    expect((await execute(tool, { projectId: ids.project, target, collection: 'unknown' })).error).toContain('无效');
    expect((await execute(tool, { status: 'unknown' })).error).toContain('无效');
  });

  it('标出未生效的筛选条件', async () => {
    const result = await execute('WORKFLOWS', { member: 'ME', unfinishedOnly: true }) as { ignoredFilters?: unknown; query?: unknown };
    expect(result.query).toEqual({ tool: 'WORKFLOWS' });
    expect(result.ignoredFilters).toEqual({ member: 'ME', memberRole: 'OWNER' });
  });

  it('缺少项目时给出提示', async () => {
    expect((await execute('VERSIONS')).error).toBe('请说明要查询哪个项目。');
  });
});

import { HttpException, Injectable } from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { ContextPackageService } from '../edge/context-package.service';
import { EdgeTasksService } from '../edge/edge-tasks.service';
import { ProjectLabelsService } from '../projects/project-labels.service';
import { ProjectVersionsService } from '../projects/project-versions.service';
import { ProjectsService } from '../projects/projects.service';
import { CaseLibrariesService } from '../quality/case-libraries.service';
import { TEST_REQUEST_STATUSES } from '../quality/quality-status';
import { TestDesignsService } from '../quality/test-designs.service';
import { TestReportsService } from '../quality/test-reports.service';
import { TestRequestsService } from '../quality/test-requests.service';
import { TestRunsService } from '../quality/test-runs.service';
import { WorkItemInsightService, type WorkItemScopeProject } from '../work-items/work-item-insight.service';
import { WorkItemsService } from '../work-items/work-items.service';
import { WorkspacesService } from '../workspaces/workspaces.service';
import type { RobotQuery } from './dingtalk-robot-ai.service';
import type { DingTalkRobotCaller } from './dingtalk-robot-identity.service';

const KINDS = ['REQUIREMENT', 'ISSUE', 'BUG'];
const WORK_ITEM_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const CASE_PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
const RUN_TYPES = ['INITIAL', 'SMOKE', 'REGRESSION', 'LOCAL_SMOKE'];
const DESIGN_STATUSES = ['NOT_STARTED', 'GENERATING', 'WAITING_REVIEW', 'WAITING_CONFIRMATION', 'CONFIRMED', 'STALE', 'GENERATION_FAILED'];
const RUN_STATUSES = ['ACTIVE', 'PASSED', 'FAILED', 'BLOCKED', 'CANCELLED'];

// 各工具实际使用的筛选字段，避免未生效的条件被当作已过滤。
const TOOL_FIELDS: Record<string, Array<keyof RobotQuery>> = {
  MEMBERS: ['keyword', 'member'],
  PROJECTS: ['keyword'],
  VERSIONS: ['projectId', 'keyword'],
  REPOSITORIES: ['projectId', 'keyword'],
  LABELS: ['projectId', 'keyword', 'label'],
  WORK_ITEMS: ['projectId', 'versionId', 'kind', 'member', 'memberRole', 'unfinishedOnly', 'workItemStatuses', 'priority', 'severities', 'planningStatus', 'label', 'keyword'],
  WORK_ITEM_DETAIL: ['projectId', 'target', 'kind'],
  TASKS: ['projectId', 'versionId', 'planningStatus', 'priority', 'keyword'],
  TASK_CONTEXT: ['projectId', 'target', 'kind'],
  WORKFLOWS: ['projectId', 'keyword'],
  WORKFLOW_DETAIL: ['projectId', 'target', 'kind'],
  CASE_LIBRARIES: ['projectId', 'keyword'],
  CASE_MODULES: ['projectId', 'target', 'keyword'],
  TEST_CASES: ['projectId', 'target', 'priority', 'keyword'],
  TEST_DESIGNS: ['projectId', 'versionId', 'status', 'target', 'kind', 'keyword', 'collection'],
  TEST_REQUESTS: ['projectId', 'versionId', 'status', 'target', 'keyword', 'collection'],
  TEST_RUNS: ['projectId', 'versionId', 'status', 'kind', 'target', 'keyword', 'collection'],
  TEST_REPORTS: ['projectId', 'versionId', 'target'],
};

class QueryInputError extends Error {}

type Scope = {
  caller: DingTalkRobotCaller;
  project?: WorkItemScopeProject;
  session: { user: { id: string; displayName: string }; organization: { id: string; providerOrganizationId: string; name: string } };
  webBaseUrl: string | null;
};

/** 将查询计划映射到 MCP 查询工具背后的同一批业务服务。 */
@Injectable()
export class DingTalkRobotQueryService {
  constructor(
    private readonly insight: WorkItemInsightService,
    private readonly workItems: WorkItemsService,
    private readonly auth: AuthService,
    private readonly projects: ProjectsService,
    private readonly versions: ProjectVersionsService,
    private readonly labels: ProjectLabelsService,
    private readonly workspaces: WorkspacesService,
    private readonly tasks: EdgeTasksService,
    private readonly contexts: ContextPackageService,
    private readonly cases: CaseLibrariesService,
    private readonly designs: TestDesignsService,
    private readonly requests: TestRequestsService,
    private readonly runs: TestRunsService,
    private readonly reports: TestReportsService,
  ) {}

  async execute(queries: RobotQuery[], caller: DingTalkRobotCaller, projects: WorkItemScopeProject[], webBaseUrl: string | null) {
    const session = {
      user: { id: caller.userId, displayName: caller.displayName },
      organization: { id: caller.organizationId, providerOrganizationId: caller.corpId, name: caller.organizationName },
    };
    const results: Array<Record<string, unknown>> = [];
    for (const query of queries) {
      const project = projects.find((candidate) => candidate.id === query.projectId);
      const version = project?.versions.find((candidate) => candidate.id === query.versionId);
      const fields = new Set<string>(['tool', ...(TOOL_FIELDS[query.tool] ?? [])]);
      const applied: Record<string, unknown> = {};
      const ignored: Record<string, unknown> = {};
      for (const [key, value] of Object.entries({ ...query, projectId: project?.name, versionId: version?.name })) {
        if (key === 'limit' || !value || (Array.isArray(value) && !value.length)) continue;
        if (key === 'memberRole' && !query.member) continue;
        // 任务和工作流列表本身只含进行中的记录。
        if (key === 'unfinishedOnly' && (query.tool === 'TASKS' || query.tool === 'WORKFLOWS')) continue;
        (fields.has(key) ? applied : ignored)[key] = value;
      }
      const filters = { query: applied, ...(Object.keys(ignored).length ? { ignoredFilters: ignored } : {}) };
      try {
        results.push({ ...filters, data: await this.run(query, { caller, project, session, webBaseUrl }) });
      } catch (error) {
        if (!(error instanceof QueryInputError) && !(error instanceof HttpException)) throw error;
        results.push({ ...filters, error: error.message });
      }
    }
    return results;
  }

  private async run(q: RobotQuery, s: Scope): Promise<unknown> {
    const page = { pageSize: q.limit };
    const search = { ...page, q: opt(q.keyword) };
    const quality = { projectId: s.project?.id, projectVersionId: opt(q.versionId) };

    switch (q.tool) {
      case 'MEMBERS': {
        const result = await this.auth.listOrganizationMembersPage(s.caller.organizationId, { ...page, q: opt(q.keyword || q.member) });
        return { total: result.total, items: result.items.map(({ displayName, status, role }) => ({ displayName, status, role })) };
      }
      case 'PROJECTS': {
        const result = await this.projects.findPage(search);
        return {
          total: result.total,
          items: result.items.map((item) => ({ name: item.name, code: item.code, status: item.status, description: item.description, workspace: item.workspace.name, currentVersion: item.currentVersion?.name, workItemCount: item._count.workItems, versionCount: item._count.versions })),
        };
      }
      case 'VERSIONS': {
        const project = need(s);
        const result = await this.versions.listPage(project.id, search);
        return { total: result.total, items: result.items.map((item) => ({ name: item.name, current: item.id === project.currentVersionId, createdAt: item.createdAt })) };
      }
      case 'REPOSITORIES': {
        const result = await this.workspaces.listRepositories(need(s).workspaceId, search);
        return { total: result.total, items: result.items.map(({ name, status, defaultBranch, currentBranch, syncStatus, lastSyncedAt }) => ({ name, status, defaultBranch, currentBranch, syncStatus, lastSyncedAt })) };
      }
      case 'LABELS': {
        const result = await this.labels.listPage(need(s).id, { ...page, q: opt(q.keyword || q.label) }, s.session);
        return { total: result.total, items: result.items.map(({ name, workItemCount }) => ({ name, workItemCount })) };
      }
      case 'WORK_ITEMS': return this.workItemList(q, s);
      case 'WORK_ITEM_DETAIL': return this.workItemDetail(q, s);
      case 'TASKS': {
        const result = await this.tasks.listTasks({
          ...search, projectId: s.project?.id, versionId: opt(q.versionId), planningStatus: opt(q.planningStatus),
          priority: pick(q.priority, WORK_ITEM_PRIORITIES, '优先级'), session: s.session,
        });
        const openDesign = await this.tasks.listOpenDesignTasks({ q: search.q, pageSize: s.project ? 100 : q.limit, workspaceId: s.project?.workspaceId, session: s.session });
        const inProject = s.project
          ? await this.insight.idsInProject(s.caller.organizationId, s.project.id, openDesign.items.map((item) => item.workItemId))
          : null;
        const openDesignItems = inProject ? openDesign.items.filter((item) => inProject.has(item.workItemId)) : openDesign.items;
        const owners = await this.insight.memberNames(s.caller.organizationId, result.items.map((item) => item.ownerUserId));
        return {
          executionTasks: {
            total: result.total,
            items: result.items.map((item) => ({ title: item.title, workItem: item.workItemTitle, kind: item.kind, status: item.status, priority: item.priority, planningStatus: item.scheduleSignal, owner: item.ownerUserId ? owners.get(item.ownerUserId) : null, repository: item.repository?.name, url: link(s, item.kind, item.workItemId) })),
          },
          brainstormAndDesignTasks: {
            total: inProject ? openDesignItems.length : openDesign.total,
            items: openDesignItems.slice(0, q.limit).map(({ title, status, suggestedAction }) => ({ title, status, suggestedAction })),
          },
        };
      }
      case 'TASK_CONTEXT': {
        const item = await this.findWorkItem(q, s);
        const plan = item.executionPlans[0];
        const contexts = [];
        let base: unknown = null;
        for (const execution of plan?.items.slice(0, 5) ?? []) {
          const context = await this.contexts.getTaskContext(execution.id);
          const workItem = context.executionPlan.workItem;
          base ??= {
            acceptanceCriteria: workItem.acceptanceCriteria,
            labels: workItem.labels.map((label) => label.name),
            repositories: (workItem.repository ? [workItem.repository] : workItem.requirementRepositories.map(({ repository }) => repository)).map((repository) => repository.name),
            changes: workItem.changes.slice(-3).map(({ revision, reason, content }) => ({ revision, reason, content })),
          };
          contexts.push({ title: context.title, description: context.description, status: context.status, target: context.target, verification: context.verification, required: context.required, blockedReason: context.blockedReason, completionSummary: context.completionSummary });
        }
        return { workItem: this.workItemSummary(item, s), context: base, executionPlan: plan ? { status: plan.status, strategy: plan.strategy, total: plan.items.length } : null, executionItems: contexts };
      }
      case 'WORKFLOWS': {
        const result = await this.tasks.listWorkflowPositions({ ...search, projectId: s.project?.id, session: s.session });
        return { total: result.total, items: result.items.map((item) => ({ title: item.title, status: item.status, stage: item.stage, message: item.message, executor: item.executionSession?.claimedByUser?.displayName })) };
      }
      case 'WORKFLOW_DETAIL': {
        const item = await this.findWorkItem(q, s);
        const run = item.workflowRuns[0];
        if (!run) return { workItem: this.workItemSummary(item, s), workflow: '该工作项还没有工作流。' };
        const [position] = (await this.tasks.listWorkflowPositions({ workflowRunId: run.id, pageSize: 1, session: s.session })).items;
        const outputs = await this.insight.workflowOutputs(s.caller.organizationId, run.id);
        return {
          workItem: this.workItemSummary(item, s),
          workflow: { runType: run.runType, status: position.status, stage: position.stage, message: position.message, executor: position.executionSession?.claimedByUser?.displayName, priorOutputs: position.priorOutputs.map(({ stage, status, summary }) => ({ stage, status, summary })) },
          stageOutputs: outputs,
        };
      }
      case 'CASE_LIBRARIES': {
        const project = need(s);
        const result = await this.cases.listLibraries({ ...search, workspaceId: project.workspaceId, projectId: project.id });
        return { total: result.total, items: result.items.map((item) => ({ name: item.name, scope: item.scope, caseCount: item._count.definitions, moduleCount: item._count.modules })) };
      }
      case 'CASE_MODULES': {
        const libraries = await this.libraries(need(s));
        const library = choose(libraries, q.target, (item) => item.name, '用例库');
        const result = await this.cases.listModules(library.id, search);
        const names = new Map(result.items.map((item) => [item.id, item.name]));
        return { library: library.name, total: result.total, items: result.items.map((item) => ({ name: item.name, parent: item.parentId ? names.get(item.parentId) ?? '其他模块' : null, caseCount: item._count.cases, childCount: item._count.children })) };
      }
      case 'TEST_CASES': {
        const project = need(s);
        let libraryId: string | undefined;
        let moduleId: string | undefined;
        if (q.target) {
          const libraries = await this.libraries(project);
          libraryId = libraries.find((item) => item.name === q.target)?.id;
          if (!libraryId) {
            const modules = [];
            for (const library of libraries) {
              const found = await this.cases.listModules(library.id, { q: q.target, pageSize: 10 });
              modules.push(...found.items);
            }
            if (modules.length) {
              const module = choose(modules, q.target, (item) => item.name, '用例模块');
              libraryId = module.libraryId;
              moduleId = module.id;
            } else libraryId = choose(libraries, q.target, (item) => item.name, '用例库').id;
          }
        }
        const result = await this.cases.listCases({ ...search, workspaceId: project.workspaceId, projectId: project.id, libraryId, moduleId, priority: pick(q.priority, CASE_PRIORITIES, '用例优先级') });
        return { total: result.total, summary: result.summary, items: result.items.map(({ library, module, coverageLinks, ...item }) => ({ ...item, library: library.name, module: module?.name, coverageCount: coverageLinks.length })) };
      }
      case 'TEST_DESIGNS': {
        const workItem = q.target ? await this.findWorkItem(q, s) : null;
        const status = pick(q.status, DESIGN_STATUSES, '测试设计状态');
        const collection = chooseCollection(q.collection, ['candidates', 'smoke-cases', 'work-items', 'workflows']);
        const result = await this.designs.listDesigns({ ...(workItem ? page : search), ...quality, status, workItemId: workItem?.id });
        if (!workItem || !result.items.length) return result;
        const design = await this.designs.getDesignBrowse(result.items[0].id);
        const data = collection === 'smoke-cases' ? await this.designs.listSmokeCases(design.id, search)
          : collection === 'work-items' ? await this.designs.listLinks(design.id, 'workItems', page)
            : collection === 'workflows' ? await this.designs.listLinks(design.id, 'workflows', page)
              : await this.designs.listCandidates(design.id, search);
        return { workItem: this.workItemSummary(workItem, s), design, [collection]: data };
      }
      case 'TEST_REQUESTS': {
        const status = pick(q.status, TEST_REQUEST_STATUSES, '提测单状态');
        const collection = chooseCollection(q.collection, ['work-items', 'snapshots', 'workflows', 'artifacts']);
        if (!q.target) return this.requests.listRequests({ ...search, ...quality, status });
        const request = await this.findRequest(q, s);
        const detail = await this.requests.getRequestBrowse(request.id);
        const data = collection === 'snapshots' ? await this.requests.listSnapshots(request.id, search)
          : collection === 'workflows' ? await this.requests.listLinks(request.id, 'workflows', page)
            : collection === 'artifacts' ? await this.requests.listLinks(request.id, 'artifacts', page)
              : await this.requests.listLinks(request.id, 'workItems', page);
        return { request: detail, [collection]: data };
      }
      case 'TEST_RUNS': {
        const filters = { ...quality, status: pick(q.status, RUN_STATUSES, '测试轮次状态'), runType: pick(q.kind, RUN_TYPES, '测试类型') };
        const collection = chooseCollection(q.collection, ['cases', 'targets', 'executions']);
        if (!q.target) return this.runs.listAllRuns({ ...search, ...filters });
        const matches = await this.runs.listAllRuns({ ...filters, q: q.target, pageSize: 10 });
        const run = choose(matches.items, q.target, (item) => item.name, '测试轮次');
        if (collection === 'targets') return { run, targets: await this.runs.listTargets(run.id, page) };
        if (collection === 'executions') return { run, executions: await this.runs.listExecutions(run.id, page) };
        const { run: detail, ...cases } = await this.runs.listCases(run.id, search);
        return { run: detail, cases };
      }
      case 'TEST_REPORTS': {
        const request = q.target ? await this.findRequest(q, s) : (await this.requests.listRequests({ ...quality, pageSize: 1 })).items[0];
        if (!request) return { total: 0, items: [] };
        return { testRequest: request.title, ...(await this.reports.list(request.id, page)) };
      }
      default:
        throw new QueryInputError('不支持的查询。');
    }
  }

  private async workItemList(q: RobotQuery, s: Scope) {
    const kind = pick(q.kind, KINDS, '工作项类型');
    const priority = pick(q.priority, WORK_ITEM_PRIORITIES, '优先级');
    const member = q.member ? await this.findMember(q.member, s.caller) : undefined;
    let labelId: string | undefined;
    if (q.label) {
      const found = await this.labels.listPage(need(s).id, { q: q.label, pageSize: 10 }, s.session);
      labelId = choose(found.items, q.label, (item) => item.name, '标签').id;
    }
    const result = await this.insight.search(s.caller.organizationId, {
      projectId: s.project?.id,
      versionId: opt(q.versionId),
      kind,
      statuses: q.workItemStatuses,
      unfinished: q.unfinishedOnly,
      severities: q.severities,
      priorities: priority ? [priority] : [],
      planningStatus: opt(q.planningStatus),
      member: member && { userId: member.id, role: q.memberRole },
      labelId,
      keyword: q.keyword,
    }, q.limit);
    return { member: member?.displayName, ...result, items: result.items.map((item) => ({ ...item, url: link(s, item.kind, item.id) })) };
  }

  private async workItemDetail(q: RobotQuery, s: Scope) {
    const item = await this.findWorkItem(q, s);
    return {
      ...this.workItemSummary(item, s),
      acceptanceCriteria: item.acceptanceCriteria, functionalModule: item.functionalModule, riskImpact: item.riskImpact,
      productRequirement: item.productRequirementDocument, remark: item.remark, expectedBehavior: item.expectedBehavior,
      actualBehavior: item.actualBehavior, reproductionSteps: item.reproductionSteps, resolution: item.resolution,
      planningStatus: item.planningStatus, createdAt: item.createdAt, updatedAt: item.updatedAt,
      labels: item.labels.map((label) => label.name),
      members: item.members.map((member) => ({ role: member.role, name: member.user.displayName })),
      schedule: item.assignments.map((assignment) => ({ name: assignment.user.displayName, role: assignment.role, start: assignment.plannedStartDate, end: assignment.plannedEndDate })),
      workflows: item.workflowRuns.slice(0, 3).map((run) => ({ runType: run.runType, status: run.status, stage: run.currentStage })),
      executionItems: item.executionPlans[0]?.items.map(({ title, status, blockedReason, completionSummary }) => ({ title, status, blockedReason, completionSummary })) ?? [],
    };
  }

  private workItemSummary(item: Awaited<ReturnType<WorkItemsService['findOne']>>, s: Scope) {
    return {
      displayCode: item.displayCode, kind: item.kind, title: item.title, status: item.status, priority: item.priority,
      severity: item.severity, description: item.description, project: item.project.name, version: item.version?.name,
      owner: item.ownerUser?.displayName, url: link(s, item.kind, item.id),
    };
  }

  private async findWorkItem(q: RobotQuery, s: Scope) {
    if (!q.target) throw new QueryInputError('请说明工作项编号或标题。');
    const matches = await this.insight.findByReference(s.caller.organizationId, q.target, { projectId: s.project?.id, kind: pick(q.kind, KINDS, '工作项类型') });
    if (!matches.length) throw new QueryInputError(`没有找到工作项「${q.target}」。`);
    if (matches.length > 1) {
      throw new QueryInputError(`「${q.target}」匹配到多个工作项：${matches.map((item) => `${item.project.name} ${item.displayCode ?? ''} ${item.title}`).join('；')}`);
    }
    return this.workItems.findOne(matches[0].id, s.session);
  }

  private async findMember(name: string, caller: DingTalkRobotCaller) {
    if (name.toUpperCase() === 'ME') return { id: caller.userId, displayName: caller.displayName };
    const result = await this.auth.listOrganizationMembersPage(caller.organizationId, { q: name, pageSize: 10 });
    const member = choose(result.items, name, (item) => item.displayName, '成员');
    return { id: member.id, displayName: member.displayName };
  }

  private async libraries(project: WorkItemScopeProject) {
    return (await this.cases.listLibraries({ workspaceId: project.workspaceId, projectId: project.id, pageSize: 100 })).items;
  }

  private async findRequest(q: RobotQuery, s: Scope) {
    const result = await this.requests.listRequests({ projectId: s.project?.id, projectVersionId: opt(q.versionId), q: q.target, pageSize: 10 });
    return choose(result.items, q.target, (item) => item.title, '提测单');
  }
}

function opt(value: string) {
  return value || undefined;
}

function chooseCollection(value: string, allowed: string[]) {
  const name = value.toLowerCase();
  if (!name || name === 'overview') return allowed[0];
  if (!allowed.includes(name)) throw new QueryInputError(`展开内容「${value}」无效，可选：${allowed.join('、')}。`);
  return name;
}

function pick(value: string, allowed: readonly string[], label: string) {
  if (!value) return undefined;
  const normalized = value.toUpperCase();
  if (!allowed.includes(normalized)) throw new QueryInputError(`${label}「${value}」无效，可选：${allowed.join('、')}。`);
  return normalized;
}

function need(s: Scope) {
  if (!s.project) throw new QueryInputError('请说明要查询哪个项目。');
  return s.project;
}

function choose<T>(items: T[], name: string, read: (item: T) => string, label: string): T {
  const exact = items.filter((item) => read(item) === name);
  const matches = exact.length ? exact : name ? items.filter((item) => read(item).includes(name)) : items;
  if (matches.length === 1) return matches[0];
  if (!items.length) throw new QueryInputError(`没有找到${label}${name ? `「${name}」` : ''}。`);
  const candidates = (matches.length ? matches : items).slice(0, 10).map(read).join('、');
  throw new QueryInputError(`无法唯一确定${label}${name ? `「${name}」` : ''}，可选：${candidates}`);
}

function link(s: Scope, kind: string, id: string) {
  return s.webBaseUrl ? `${s.webBaseUrl}/${kind === 'BUG' ? 'bugs' : 'work-items'}/${encodeURIComponent(id)}` : undefined;
}

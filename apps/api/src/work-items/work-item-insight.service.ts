import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BUG_STATUSES } from '../review-artifacts/dto/update-bug-status.dto';

/** 仍需负责人处理的工作项状态。 */
export const UNFINISHED_WORK_ITEM_STATUSES: Record<string, string[]> = {
  REQUIREMENT: ['ACTIVE', 'OPEN', 'IN_PROGRESS'],
  ISSUE: ['ACTIVE', 'OPEN', 'IN_PROGRESS'],
  BUG: BUG_STATUSES.filter((status) => status === 'OPEN' || status === 'CONFIRMED' || status === 'REPRODUCING' || status === 'FIXING'),
};

const SEVERITY_RANK: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
const PRIORITY_RANK: Record<string, number> = { URGENT: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
const MAX_SCOPE_PROJECTS = 200;
const MAX_SCOPE_VERSIONS = 30;
const RANKING_LIMIT = 1000;

export type WorkItemScopeProject = {
  id: string;
  name: string;
  code: string | null;
  workspaceId: string;
  currentVersionId: string | null;
  versions: Array<{ id: string; name: string }>;
};

export type WorkItemInsightFilters = {
  projectId?: string;
  versionId?: string;
  kind?: string;
  statuses?: string[];
  unfinished?: boolean;
  severities?: string[];
  priorities?: string[];
  planningStatus?: string;
  member?: { userId: string; role: 'OWNER' | 'PARTICIPANT' | 'VERIFIER' };
  labelId?: string;
  keyword?: string;
};

const insightSelect = {
  id: true, displayCode: true, kind: true, title: true, status: true, priority: true, severity: true,
  planningStatus: true, createdAt: true, updatedAt: true,
  project: { select: { id: true, name: true } },
  version: { select: { name: true } },
  ownerUser: { select: { displayName: true } },
  labels: { select: { label: { select: { name: true } } } },
  members: { select: { role: true, user: { select: { displayName: true } } } },
} satisfies Prisma.WorkItemSelect;

function toInsight(row: Prisma.WorkItemGetPayload<{ select: typeof insightSelect }>) {
  const { labels, members, ownerUser, version, ...rest } = row;
  return {
    ...rest,
    version: version?.name ?? null,
    owner: ownerUser?.displayName ?? null,
    labels: labels.map(({ label }) => label.name),
    members: members.map(({ role, user }) => ({ role, name: user.displayName })),
  };
}

/** 面向问答的工作项只读检索与统计。 */
@Injectable()
export class WorkItemInsightService {
  constructor(private readonly prisma: PrismaService) {}

  async listScopeProjects(organizationId: string): Promise<WorkItemScopeProject[]> {
    const projects = await this.prisma.project.findMany({
      where: this.activeProjectWhere(organizationId),
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: MAX_SCOPE_PROJECTS,
      select: {
        id: true, name: true, code: true, workspaceId: true, currentVersionId: true,
        currentVersion: { select: { id: true, name: true } },
        versions: { orderBy: { createdAt: 'desc' }, take: MAX_SCOPE_VERSIONS, select: { id: true, name: true } },
      },
    });
    return projects.map(({ currentVersion, versions, ...project }) => ({
      ...project,
      versions: currentVersion && !versions.some((version) => version.id === currentVersion.id)
        ? [currentVersion, ...versions]
        : versions,
    }));
  }

  async search(organizationId: string, filters: WorkItemInsightFilters, limit = 10) {
    const where = this.where(organizationId, filters);
    const [total, groups, rows] = await Promise.all([
      this.prisma.workItem.count({ where }),
      this.prisma.workItem.groupBy({ by: ['projectId', 'ownerUserId', 'kind', 'status'], where, _count: { _all: true } }),
      this.prisma.workItem.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: RANKING_LIMIT, select: insightSelect }),
    ]);
    const projectNames = new Map((await this.prisma.project.findMany({
      where: { ...this.activeProjectWhere(organizationId), id: { in: [...new Set(groups.map((group) => group.projectId))] } },
      select: { id: true, name: true },
    })).map((project) => [project.id, project.name]));
    const ownerIds = groups.flatMap((group) => group.ownerUserId ? [group.ownerUserId] : []);
    const ownerNames = new Map((await this.prisma.user.findMany({
      where: { id: { in: [...new Set(ownerIds)] }, memberships: { some: { organizationId } } },
      select: { id: true, displayName: true },
    })).map((user) => [user.id, user.displayName]));

    const byProject = new Map<string, number>();
    const byOwner = new Map<string, number>();
    const byStatus = new Map<string, number>();
    for (const group of groups) {
      const count = group._count._all;
      add(byProject, group.projectId, count);
      add(byOwner, group.ownerUserId ?? '', count);
      add(byStatus, `${group.kind}:${group.status}`, count);
    }
    const top = <T>(counts: Map<string, number>, map: (key: string, count: number) => T) =>
      [...counts].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([key, count]) => map(key, count));

    return {
      total,
      byProject: top(byProject, (id, count) => ({ project: projectNames.get(id) ?? '未知项目', count })),
      byOwner: top(byOwner, (id, count) => ({ owner: id ? ownerNames.get(id) ?? '已离开组织的成员' : '未指派', count })),
      byStatus: top(byStatus, (key, count) => {
        const [kind, status] = key.split(':');
        return { kind, status, count };
      }),
      items: rows
        .sort((a, b) =>
          (SEVERITY_RANK[b.severity ?? ''] ?? 0) - (SEVERITY_RANK[a.severity ?? ''] ?? 0)
          || (PRIORITY_RANK[b.priority] ?? 0) - (PRIORITY_RANK[a.priority] ?? 0))
        .slice(0, limit)
        .map(toInsight),
    };
  }

  async findByReference(organizationId: string, reference: string, scope: { projectId?: string; kind?: string } = {}) {
    const base = this.where(organizationId, scope);
    const select = { id: true, displayCode: true, kind: true, title: true, project: { select: { id: true, name: true } } };
    const exact = await this.prisma.workItem.findMany({
      where: { AND: [base, { OR: [{ id: reference }, { displayCode: reference.toUpperCase() }, { title: reference }] }] },
      select, take: 10,
    });
    if (exact.length) return exact;
    return this.prisma.workItem.findMany({
      where: { AND: [base, { title: { contains: reference } }] },
      select, take: 10, orderBy: { updatedAt: 'desc' },
    });
  }

  /** 只读读取工作流各阶段最近一次产出，不领取本地会话。 */
  async workflowOutputs(organizationId: string, workflowRunId: string) {
    const stages = await this.prisma.stageExecution.findMany({
      where: { workflowRunId, workflowRun: { workItem: { project: { workspace: { organizationId } } } } },
      orderBy: [{ attempt: 'desc' }, { createdAt: 'desc' }],
      select: { stage: true, status: true, attempt: true, output: true },
    });
    const latest = new Map<string, (typeof stages)[number]>();
    for (const stage of stages) if (!latest.has(stage.stage)) latest.set(stage.stage, stage);
    return [...latest.values()];
  }

  async idsInProject(organizationId: string, projectId: string, ids: string[]) {
    const rows = await this.prisma.workItem.findMany({ where: { ...this.where(organizationId, { projectId }), id: { in: ids } }, select: { id: true } });
    return new Set(rows.map((row) => row.id));
  }

  async memberNames(organizationId: string, userIds: Array<string | null>) {
    const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
    const users = ids.length ? await this.prisma.user.findMany({
      where: { id: { in: ids }, memberships: { some: { organizationId } } },
      select: { id: true, displayName: true },
    }) : [];
    return new Map(users.map((user) => [user.id, user.displayName]));
  }

  private where(organizationId: string, filters: WorkItemInsightFilters): Prisma.WorkItemWhereInput {
    if (!organizationId) throw new Error('工作项查询缺少组织。');
    const and: Prisma.WorkItemWhereInput[] = [];
    if (filters.unfinished) {
      and.push({ OR: Object.entries(UNFINISHED_WORK_ITEM_STATUSES).map(([kind, statuses]) => ({ kind, status: { in: statuses } })) });
    }
    if (filters.member) {
      const { userId, role } = filters.member;
      and.push(role === 'OWNER' ? { ownerUserId: userId } : { members: { some: { userId, role } } });
    }
    const keyword = filters.keyword?.trim();
    if (keyword) and.push({ OR: [{ title: { contains: keyword } }, { description: { contains: keyword } }, { displayCode: { contains: keyword } }] });
    return {
      project: this.activeProjectWhere(organizationId),
      ...(filters.projectId ? { projectId: filters.projectId } : {}),
      ...(filters.versionId ? { versionId: filters.versionId } : {}),
      ...(filters.kind ? { kind: filters.kind } : {}),
      ...(filters.statuses?.length ? { status: { in: filters.statuses } } : {}),
      ...(filters.severities?.length ? { severity: { in: filters.severities } } : {}),
      ...(filters.priorities?.length ? { priority: { in: filters.priorities } } : {}),
      ...(filters.planningStatus ? { planningStatus: filters.planningStatus } : {}),
      ...(filters.labelId ? { labels: { some: { labelId: filters.labelId } } } : {}),
      ...(and.length ? { AND: and } : {}),
    };
  }

  private activeProjectWhere(organizationId: string): Prisma.ProjectWhereInput {
    return { status: 'ACTIVE', workspace: { organizationId } };
  }
}

function add(counts: Map<string, number>, key: string, count: number) {
  counts.set(key, (counts.get(key) ?? 0) + count);
}

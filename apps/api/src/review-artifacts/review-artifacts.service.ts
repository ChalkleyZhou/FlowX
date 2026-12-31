import { assertCanDeleteWorkItemComment, loadWorkItemDeletePermission, withWorkItemDeletePermission, type WorkItemDeleteActor } from '../work-items/work-item-delete-permission';
import { loadWorkItemCreatorNames, resolveWorkItemCreatorName } from '../work-items/work-item-creator.service';
import { prepareWorkItemMembers, replaceWorkItemMembers, verifierInclude } from '../work-items/work-item-members.service';
import { assertProjectLabelIds, labelFilterWhere, labelIdsInput, replaceWorkItemLabels, withProjectLabels, workItemLabelsInclude } from '../projects/project-labels.service';
import { filterValue, parseFilterValues, parsePagination, pageResult, type PaginationQuery } from '../common/pagination';
import { workItemOrderBy } from '../common/work-item-query';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import { WorkflowService } from '../workflow/workflow.service';
import {
  parseBugScreenshots,
  persistBugScreenshots,
  readBugScreenshotFile,
} from './bug-screenshot.storage';
import { ConvertToBugDto } from './dto/convert-to-bug.dto';
import { CreateBugDto } from './dto/create-bug.dto';
import { ConvertToIssueDto } from './dto/convert-to-issue.dto';
import { StartBugFixWorkflowDto } from './dto/start-bug-fix-workflow.dto';
import { UpdateBugDto } from './dto/update-bug.dto';
import { UpdateIssueDto } from './dto/update-issue.dto';
import { UpdateReviewFindingDto } from './dto/update-review-finding.dto';
import { reserveWorkItemDisplayCode } from '../work-items/work-item-identifier.service';
import { FileStorageService } from '../artifacts/file-storage.service';
import { AI_EXECUTOR_REGISTRY, type AIExecutorRegistry } from '../ai/ai-executor';
import { AiInvocationContextService } from '../ai/ai-invocation-context.service';
import { WorkItemChangeNotificationService } from '../notifications/work-item-change-notification.service';
import type { CreateBugAttachmentUploadDto } from './dto/create-bug-attachment-upload.dto';
import type { AssistBugDto } from './dto/assist-bug.dto';

type FindingType = 'ISSUE' | 'BUG' | 'MISSING_TEST' | 'SUGGESTION';

const BUG_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const BUG_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

function normalizeBugSeverity(value: string | null | undefined) {
  const normalized = value?.trim().toUpperCase() ?? '';
  if (BUG_SEVERITIES.includes(normalized as typeof BUG_SEVERITIES[number])) return normalized;
  if (['P0', 'BLOCKER', 'FATAL', '严重', '致命', 'URGENT'].includes(normalized)) return 'CRITICAL';
  if (['P1', 'MAJOR', 'HIGH', '高'].includes(normalized)) return 'HIGH';
  if (['P2', 'NORMAL', 'MEDIUM', '中'].includes(normalized)) return 'MEDIUM';
  if (['P3', 'MINOR', 'LOW', '低'].includes(normalized)) return 'LOW';
  return 'MEDIUM';
}

function normalizeBugPriority(value: string | null | undefined) {
  const normalized = value?.trim().toUpperCase() ?? '';
  if (BUG_PRIORITIES.includes(normalized as typeof BUG_PRIORITIES[number])) return normalized;
  if (['P0', 'BLOCKER', 'FATAL', 'CRITICAL', '严重', '致命'].includes(normalized)) return 'URGENT';
  if (['P1', 'MAJOR', 'HIGH', '高'].includes(normalized)) return 'HIGH';
  if (['P2', 'NORMAL', 'MEDIUM', '中'].includes(normalized)) return 'MEDIUM';
  if (['P3', 'MINOR', 'LOW', '低'].includes(normalized)) return 'LOW';
  return 'MEDIUM';
}

function toPlainText(value: string) {
  return value
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/^```[^\n]*\n?/, '').replace(/```$/, ''))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/[*_~`]/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
}

const MAX_BUG_EXPORT_ROWS = 10000;

export type BugListFilterQuery = { workspaceId?: string; projectId?: string; versionId?: string; ownerId?: string; workflowRunId?: string; status?: string; priority?: string; severity?: string; labelIds?: string; q?: string; sortBy?: string; sortOrder?: string };

/** 缺陷列表与导出共用的筛选条件。 */
function bugListWhere(query: BugListFilterQuery): Prisma.WorkItemWhereInput {
  const statuses = parseFilterValues(query.status);
  const priorities = parseFilterValues(query.priority);
  const severities = parseFilterValues(query.severity);
  const ownerIds = parseFilterValues(query.ownerId);
  const versionIds = parseFilterValues(query.versionId);
  return {
    ...labelFilterWhere(query.labelIds),
    kind: 'BUG', ...(query.workspaceId ? { workspaceId: query.workspaceId } : {}), ...(query.projectId ? { projectId: query.projectId } : {}), ...(filterValue(versionIds) !== undefined ? { versionId: filterValue(versionIds) } : {}), ...(filterValue(ownerIds) !== undefined ? { ownerUserId: filterValue(ownerIds) } : {}),
    ...(query.workflowRunId ? { sourceWorkflowRunId: query.workflowRunId } : {}), ...(filterValue(statuses) !== undefined ? { status: filterValue(statuses) } : {}),
    ...(filterValue(priorities) !== undefined ? { priority: filterValue(priorities) } : {}), ...(filterValue(severities) !== undefined ? { severity: filterValue(severities) } : {}),
    ...(query.q?.trim() ? { OR: [{ title: { contains: query.q.trim() } }, { description: { contains: query.q.trim() } }, { displayCode: { contains: query.q.trim() } }, { workspace: { name: { contains: query.q.trim() } } }] } : {}),
  };
}

const MAX_BUG_ATTACHMENT_BYTES = 100 * 1024 * 1024;
const BUG_ATTACHMENT_CHUNK_BYTES = 5 * 1024 * 1024;

type BugAttachmentUploadMetadata = {
  bugId: string;
  userId: string | null;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  totalChunks: number;
  createdAt: string;
};

@Injectable()
export class ReviewArtifactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly workflowService: WorkflowService,
    @Optional() private readonly fileStorage?: FileStorageService,
    @Optional() @Inject(AI_EXECUTOR_REGISTRY) private readonly aiExecutorRegistry?: AIExecutorRegistry,
    @Optional() private readonly aiInvocationContextService?: AiInvocationContextService,
    @Optional() private readonly workItemChangeNotificationService?: WorkItemChangeNotificationService,
  ) {}

  async assistBug(dto: AssistBugDto, organizationId: string | null, userId: string | null, displayName: string | null) {
    if (!this.aiExecutorRegistry || !this.aiInvocationContextService) {
      throw new BadRequestException('当前服务未启用 AI 执行器。');
    }
    const description = dto.description.trim();
    if (!description) throw new BadRequestException('请先描述遇到的问题。');
    const providers = await this.aiInvocationContextService.resolveOnlineProviderCandidates(organizationId, dto.aiProvider);
    let lastError: unknown;
    for (const provider of providers) {
      try {
        const context = await this.aiInvocationContextService.resolveInvocationContext(provider, {
          flowxUserId: userId ?? 'system',
          displayName: displayName ?? 'FlowX',
          flowxOrganizationId: organizationId,
        });
        return await this.aiExecutorRegistry.get(provider).generateBugReport({
          description,
          attachmentNames: dto.attachmentNames,
        }, context);
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message : String(error);
        if (!/AUTH_|authentication failed|invalid[_ ]api[_ ]key|credential/i.test(message) || provider === providers[providers.length - 1]) {
          throw error;
        }
      }
    }
    throw lastError instanceof Error ? lastError : new BadRequestException('在线 AI 不可用。');
  }

  async organizeBug(id: string, dto: AssistBugDto, organizationId: string | null, userId: string | null, displayName: string | null) {
    const bug = await this.getBug(id);
    if (organizationId && bug.workspace?.organizationId && bug.workspace.organizationId !== organizationId) {
      throw new BadRequestException('缺陷不属于当前组织。');
    }
    const draft = await this.assistBug(dto, organizationId, userId, displayName);
    const updated = await this.updateBug(id, {
      updatedAt: bug.updatedAt.toISOString(),
      title: draft.title.trim() || bug.title,
      expectedBehavior: draft.expectedBehavior.trim() || undefined,
      actualBehavior: draft.actualBehavior.trim() || undefined,
      reproductionSteps: draft.reproductionSteps,
      severity: normalizeBugSeverity(draft.severity),
      priority: normalizeBugPriority(draft.priority),
    });
    return {
      bug: updated,
      draft: { ...draft, severity: normalizeBugSeverity(draft.severity) as typeof draft.severity, priority: normalizeBugPriority(draft.priority) as typeof draft.priority },
      status: 'SUCCEEDED' as const,
    };
  }

  async getWorkflowRunReviewFindingsPage(workflowRunId: string, query: PaginationQuery = {}) {
    const paging = parsePagination(query);
    await this.prisma.workflowRun.findUniqueOrThrow({ where: { id: workflowRunId }, select: { id: true } });
    const where = { workflowRunId };
    const [items, total, pendingCount] = await Promise.all([this.prisma.reviewFinding.findMany({ where, skip: paging.skip, take: paging.take, orderBy: [{ createdAt: 'asc' }, { sourceIndex: 'asc' }, { id: 'asc' }] }), this.prisma.reviewFinding.count({ where }), this.prisma.reviewFinding.count({ where: { ...where, convertedWorkItemId: null, convertedBugId: null } })]);
    return { ...pageResult(items, total, paging), summary: { pendingCount } };
  }

  async getWorkflowRunReviewFindings(workflowRunId: string) {
    await this.prisma.workflowRun.findUniqueOrThrow({ where: { id: workflowRunId } });
    return this.prisma.reviewFinding.findMany({
      where: { workflowRunId },
      orderBy: [{ createdAt: 'asc' }, { sourceIndex: 'asc' }],
    });
  }

  async syncReviewFindings(reviewReportId: string) {
    const reviewReport = await this.prisma.reviewReport.findUnique({
      where: { id: reviewReportId },
      include: {
        workflowRun: {
          include: {
            stageExecutions: {
              where: { stage: 'AI_REVIEW' },
              orderBy: { attempt: 'desc' },
            },
            workItem: true,
          },
        },
        reviewFindings: true,
      },
    });

    if (!reviewReport) {
      throw new NotFoundException('Review report not found.');
    }

    const latestReviewStage = reviewReport.workflowRun.stageExecutions[0] ?? null;
    const impactScope = this.toStringArray(reviewReport.impactScope);
    const serializedFindings = [
      ...this.serializeFindingGroup(reviewReport.workflowRunId, reviewReportId, 'ISSUE', this.toStringArray(reviewReport.issues), impactScope),
      ...this.serializeFindingGroup(reviewReport.workflowRunId, reviewReportId, 'BUG', this.toStringArray(reviewReport.bugs), impactScope),
      ...this.serializeFindingGroup(reviewReport.workflowRunId, reviewReportId, 'MISSING_TEST', this.toStringArray(reviewReport.missingTests), impactScope),
      ...this.serializeFindingGroup(reviewReport.workflowRunId, reviewReportId, 'SUGGESTION', this.toStringArray(reviewReport.suggestions), impactScope),
    ];

    await this.prisma.$transaction(async (tx) => {
      for (const finding of serializedFindings) {
        const existing = await tx.reviewFinding.findUnique({
          where: {
            reviewReportId_sourceType_sourceIndex: {
              reviewReportId,
              sourceType: finding.sourceType,
              sourceIndex: finding.sourceIndex,
            },
          },
        });

        if (existing && (existing.convertedBugId || existing.convertedWorkItemId)) {
          await tx.reviewFinding.update({
            where: { id: existing.id },
            data: {
              title: finding.title,
              description: finding.description,
              recommendation: finding.recommendation,
              impactScope: finding.impactScope,
              metadata: finding.metadata,
              severity: finding.severity,
              sourceStageExecutionId: latestReviewStage?.id ?? null,
            },
          });
          continue;
        }

        await tx.reviewFinding.upsert({
          where: {
            reviewReportId_sourceType_sourceIndex: {
              reviewReportId,
              sourceType: finding.sourceType,
              sourceIndex: finding.sourceIndex,
            },
          },
          create: {
            ...finding,
            sourceStageExecutionId: latestReviewStage?.id ?? null,
          },
          update: {
            status: 'OPEN',
            type: finding.type,
            severity: finding.severity,
            title: finding.title,
            description: finding.description,
            recommendation: finding.recommendation,
            impactScope: finding.impactScope,
            metadata: finding.metadata,
            sourceStageExecutionId: latestReviewStage?.id ?? null,
          },
        });
      }
    });

    return this.getWorkflowRunReviewFindings(reviewReport.workflowRunId);
  }

  async updateReviewFinding(id: string, dto: UpdateReviewFindingDto) {
    await this.getFindingOrThrow(id);
    return this.prisma.reviewFinding.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.recommendation !== undefined ? { recommendation: dto.recommendation } : {}),
        ...(dto.severity !== undefined ? { severity: dto.severity } : {}),
      },
    });
  }

  async acceptReviewFinding(id: string) {
    const finding = await this.getFindingOrThrow(id);
    if (finding.status === 'DISMISSED') {
      throw new BadRequestException('已忽略的条目不能直接接受，请先人工修改。');
    }
    return this.prisma.reviewFinding.update({
      where: { id },
      data: { status: 'ACCEPTED' },
    });
  }

  async dismissReviewFinding(id: string) {
    const finding = await this.getFindingOrThrow(id);
    if (finding.convertedWorkItemId || finding.convertedBugId) {
      throw new BadRequestException('已转化的条目不能忽略。');
    }
    return this.prisma.reviewFinding.update({
      where: { id },
      data: { status: 'DISMISSED' },
    });
  }

  async convertReviewFindingToIssue(id: string, dto: ConvertToIssueDto, userId: string | null) {
    const finding = await this.getFindingOrThrow(id);
    if (finding.convertedWorkItemId) {
      throw new BadRequestException('该条目已经转成 Issue。');
    }
    if (finding.convertedBugId) {
      throw new BadRequestException('该条目已经转成 Bug。');
    }

    const workflowRun = await this.prisma.workflowRun.findUnique({
      where: { id: finding.workflowRunId },
      include: { workItem: true },
    });
    if (!workflowRun?.workItem.workspaceId) {
      throw new BadRequestException('当前工作流未绑定工作区，无法创建 Issue。');
    }

    const displayCode = await reserveWorkItemDisplayCode(this.prisma, workflowRun.workItem.projectId, 'ISSUE');
    const issue = await this.prisma.workItem.create({
      data: {
        displayCode,
        status: 'OPEN',
        priority: dto.priority ?? this.mapSeverityToPriority(finding.severity),
        title: dto.title ?? this.getFindingDefaultTitle(finding),
        description: dto.description ?? this.getFindingDefaultDescription(finding),
        kind: 'ISSUE',
        workspaceId: workflowRun.workItem.workspaceId,
        projectId: workflowRun.workItem.projectId,
        versionId: workflowRun.workItem.versionId,
        sourceWorkflowRunId: workflowRun.id,
        repositoryId: dto.repositoryId ?? null,
        branchName: dto.branchName ?? this.inferBranchName(workflowRun.id),
        reportedByUserId: userId,
        executionPlans: {
          create: {
            status: 'CONFIRMED',
            strategy: 'SINGLE',
            ...(userId ? { createdByUserId: userId } : {}),
            items: {
              create: {
                title: dto.title ?? this.getFindingDefaultTitle(finding),
                description: dto.description ?? this.getFindingDefaultDescription(finding),
                target: 'LOCAL',
                status: 'READY',
              },
            },
          },
        },
      },
    });

    await this.prisma.reviewFinding.update({
      where: { id },
      data: {
        status: 'CONVERTED_TO_ISSUE',
        convertedWorkItemId: issue.id,
      },
    });

    return issue;
  }

  async convertReviewFindingToBug(id: string, dto: ConvertToBugDto, userId: string | null) {
    const finding = await this.getFindingOrThrow(id);
    if (finding.convertedBugId) {
      throw new BadRequestException('该条目已经转成 Bug。');
    }
    if (finding.convertedWorkItemId) {
      throw new BadRequestException('该条目已经转成 Issue。');
    }

    const workflowRun = await this.prisma.workflowRun.findUnique({
      where: { id: finding.workflowRunId },
      include: { workItem: true },
    });
    if (!workflowRun?.workItem.workspaceId) {
      throw new BadRequestException('当前工作流未绑定工作区，无法创建 Bug。');
    }

    const useWorkItem = Boolean(this.prisma.workItem?.create);
    const bug = useWorkItem
      ? await this.prisma.workItem.create({
          data: {
            displayCode: await reserveWorkItemDisplayCode(this.prisma, workflowRun.workItem.projectId, 'BUG'),
            status: 'OPEN', kind: 'BUG', severity: normalizeBugSeverity(dto.severity ?? finding.severity),
            priority: normalizeBugPriority(dto.priority ?? this.mapSeverityToPriority(dto.severity ?? finding.severity)),
            title: dto.title ?? this.getFindingDefaultTitle(finding), description: dto.description ?? this.getFindingDefaultDescription(finding),
            expectedBehavior: dto.expectedBehavior, actualBehavior: dto.actualBehavior, reproductionSteps: dto.reproductionSteps ?? [],
            workspaceId: workflowRun.workItem.workspaceId, projectId: workflowRun.workItem.projectId, sourceWorkflowRunId: workflowRun.id,
            repositoryId: dto.repositoryId ?? null, branchName: dto.branchName ?? this.inferBranchName(workflowRun.id), reportedByUserId: userId,
            members: userId ? { create: [{ userId, role: 'VERIFIER' }] } : undefined,
            executionPlans: { create: { status: 'CONFIRMED', strategy: 'SINGLE', ...(userId ? { createdByUserId: userId } : {}), items: { create: { title: dto.title ?? this.getFindingDefaultTitle(finding), description: dto.description ?? this.getFindingDefaultDescription(finding), target: 'LOCAL', status: 'READY' } } } },
          },
        })
      : await this.prisma.bug.create({
          data: {
            status: 'OPEN', severity: dto.severity ?? finding.severity,
            priority: dto.priority ?? this.mapSeverityToPriority(dto.severity ?? finding.severity),
            title: dto.title ?? this.getFindingDefaultTitle(finding), description: dto.description ?? this.getFindingDefaultDescription(finding),
            expectedBehavior: dto.expectedBehavior, actualBehavior: dto.actualBehavior, reproductionSteps: dto.reproductionSteps ?? [],
            workspaceId: workflowRun.workItem.workspaceId, projectId: workflowRun.workItem.projectId, workItemId: workflowRun.workItemId,
            workflowRunId: workflowRun.id, repositoryId: dto.repositoryId ?? null, branchName: dto.branchName ?? this.inferBranchName(workflowRun.id), reportedByUserId: userId,
          },
        });

    await this.prisma.reviewFinding.update({
      where: { id },
      data: {
        status: 'CONVERTED_TO_BUG',
        ...(useWorkItem ? { convertedWorkItemId: bug.id } : { convertedBugId: bug.id }),
      },
    });

    return bug;
  }

  async getIssuesPage(query: PaginationQuery & { workspaceId?: string; projectId?: string; versionId?: string; ownerId?: string; workflowRunId?: string; status?: string; priority?: string; severity?: string; labelIds?: string; q?: string; sortBy?: string; sortOrder?: string } = {}) {
    const paging = parsePagination(query);
    const statuses = parseFilterValues(query.status);
    const priorities = parseFilterValues(query.priority);
    const ownerIds = parseFilterValues(query.ownerId);
    const versionIds = parseFilterValues(query.versionId);
    const scope = {};
    const where = { kind: 'ISSUE', ...scope, ...labelFilterWhere(query.labelIds), ...(query.workspaceId ? { workspaceId: query.workspaceId } : {}), ...(query.workflowRunId ? { sourceWorkflowRunId: query.workflowRunId } : {}), ...(filterValue(statuses) !== undefined ? { status: filterValue(statuses) } : {}), ...(filterValue(priorities) !== undefined ? { priority: filterValue(priorities) } : {}), ...(filterValue(ownerIds) !== undefined ? { ownerUserId: filterValue(ownerIds) } : {}), ...(filterValue(versionIds) !== undefined ? { versionId: filterValue(versionIds) } : {}), ...(query.projectId ? { projectId: query.projectId } : {}), ...(query.q?.trim() ? { OR: [{ title: { contains: query.q.trim() } }, { description: { contains: query.q.trim() } }, { displayCode: { contains: query.q.trim() } }, { workspace: { name: { contains: query.q.trim() } } }] } : {}) };
    const [items, total, scopeTotal, openCount] = await Promise.all([
      this.prisma.workItem.findMany({ where, skip: paging.skip, take: paging.take, orderBy: workItemOrderBy(query.sortBy, query.sortOrder), include: { labels: workItemLabelsInclude, workspace: true, sourceWorkflowRun: true } }),
      this.prisma.workItem.count({ where }), this.prisma.workItem.count({ where: scope }), this.prisma.workItem.count({ where: { ...scope, status: 'OPEN' } }),
    ]);
    return { ...pageResult(items.map(withProjectLabels), total, paging), summary: { total: scopeTotal, visible: total, openCount, inProgressCount: await this.prisma.workItem.count({ where: { ...scope, status: 'IN_PROGRESS' } }) } };
  }

  async getIssues(filters: { workspaceId?: string; workflowRunId?: string; status?: string }) {
    const rows = await this.prisma.workItem.findMany({
      where: {
        ...(filters.workspaceId ? { workspaceId: filters.workspaceId } : {}),
        ...(filters.workflowRunId ? { sourceWorkflowRunId: filters.workflowRunId } : {}),
        kind: 'ISSUE',
        ...(filters.status ? { status: filters.status } : {}),
      },
      include: {
        labels: workItemLabelsInclude,
        workspace: true,
        sourceWorkflowRun: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(withProjectLabels);
  }

  async getIssue(id: string) {
    const issue = await this.prisma.workItem.findUnique({
      where: { id },
      include: {
        labels: workItemLabelsInclude,
        workspace: true,
        sourceWorkflowRun: true,
        reviewFinding: true,
        executionPlans: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: { items: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } } },
      },
    });
    if (!issue) {
      throw new NotFoundException('Issue not found.');
    }
    return withProjectLabels(issue);
  }

  async updateIssue(id: string, dto: UpdateIssueDto) {
    await this.getIssue(id);
    const updated = await this.prisma.workItem.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.resolution !== undefined ? { resolution: dto.resolution } : {}),
        ...(dto.branchName !== undefined ? { branchName: dto.branchName } : {}),
      },
      include: {
        labels: workItemLabelsInclude,
        workspace: true,
        sourceWorkflowRun: true,
        reviewFinding: true,
      },
    });
    return withProjectLabels(updated);
  }

  async createBug(dto: CreateBugDto, userId: string | null) {
    const workspace = await this.prisma.workspace.findUnique({ where: { id: dto.workspaceId } });
    if (!workspace) throw new NotFoundException('Workspace not found.');

    const verifierUserId = dto.verifierUserId?.trim() || userId || undefined;
    const { members } = await prepareWorkItemMembers(this.prisma, workspace.organizationId, { ...dto, verifierUserId });
    let projectId = dto.projectId;
    if (projectId) {
      const project = await this.prisma.project.findFirst({ where: { id: projectId, workspaceId: dto.workspaceId, status: 'ACTIVE' } });
      if (!project) throw new BadRequestException('Project does not belong to the selected workspace.');
    } else {
      const project = await this.prisma.project.findFirst({ where: { workspaceId: dto.workspaceId, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });
      if (project) projectId = project.id;
      else {
        const created = await this.prisma.project.create({ data: { workspaceId: dto.workspaceId, name: '缺陷池', description: '缺陷工作项默认项目' } });
        projectId = created.id;
      }
    }

    if (dto.versionId) {
      const version = await this.prisma.projectVersion.findFirst({ where: { id: dto.versionId, projectId }, select: { id: true } });
      if (!version) throw new BadRequestException('版本不属于所选项目。');
    }

    if (dto.repositoryId) {
      const repository = await this.prisma.repository.findFirst({ where: { id: dto.repositoryId, workspaceId: dto.workspaceId, status: 'ACTIVE' } });
      if (!repository) throw new BadRequestException('Repository does not belong to the selected workspace.');
    }

    const labelIds = dto.labelIds === undefined ? [] : labelIdsInput(dto.labelIds);
    const bug = await this.prisma.$transaction(async tx => {
      await assertProjectLabelIds(tx, projectId, labelIds);
      const displayCode = await reserveWorkItemDisplayCode(tx, projectId, 'BUG');
      return tx.workItem.create({
        data: {
          labels: labelIds.length ? { create: labelIds.map(labelId => ({ labelId })) } : undefined,
          displayCode,
          kind: 'BUG', status: 'OPEN', severity: normalizeBugSeverity(dto.severity), priority: normalizeBugPriority(dto.priority),
          title: toPlainText(dto.title), description: toPlainText(dto.description), expectedBehavior: dto.expectedBehavior ? toPlainText(dto.expectedBehavior) : null,
          actualBehavior: dto.actualBehavior ? toPlainText(dto.actualBehavior) : null, reproductionSteps: (dto.reproductionSteps ?? []).map(toPlainText).filter(Boolean), screenshots: [],
          workspaceId: dto.workspaceId, projectId, versionId: dto.versionId ?? null, repositoryId: dto.repositoryId ?? null, branchName: dto.branchName?.trim() || null,
          reportedByUserId: userId,
          members: members.length ? { create: members } : undefined,
          executionPlans: { create: { status: 'CONFIRMED', strategy: 'SINGLE', ...(userId ? { createdByUserId: userId } : {}), items: { create: { title: toPlainText(dto.title), description: toPlainText(dto.description), target: 'LOCAL', status: 'READY' } } } },
        },
        include: { labels: workItemLabelsInclude, workspace: true, project: true, version: { select: { id: true, name: true } }, ownerUser: { select: { id: true, displayName: true, avatarUrl: true } }, members: verifierInclude, sourceWorkflowRun: true, fixWorkflowRun: true, fixWorkItem: true, reviewFinding: true },
      });
    });

    if (!dto.screenshots?.length) return { ...withProjectLabels(bug), workflowRun: bug.sourceWorkflowRun, workflowRunId: bug.sourceWorkflowRunId, workItemId: bug.id };
    try {
      const screenshots = await persistBugScreenshots(bug.id, dto.screenshots);
      const updated = await this.prisma.workItem.update({
        where: { id: bug.id },
        data: { screenshots: screenshots as unknown as Prisma.InputJsonValue },
        include: { labels: workItemLabelsInclude, workspace: true, project: true, version: { select: { id: true, name: true } }, ownerUser: { select: { id: true, displayName: true, avatarUrl: true } }, members: verifierInclude, sourceWorkflowRun: true, fixWorkflowRun: true, fixWorkItem: true, reviewFinding: true },
      });
      return { ...withProjectLabels(updated), workflowRun: updated.sourceWorkflowRun, workflowRunId: updated.sourceWorkflowRunId, workItemId: updated.id };
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : '截图保存失败');
    }
  }

  async getBugScreenshotFile(bugId: string, screenshotId: string) {
    const bug = await this.getBug(bugId);
    const screenshots = parseBugScreenshots(bug.screenshots);
    try { return await readBugScreenshotFile(bugId, screenshotId, screenshots); }
    catch { throw new NotFoundException('Screenshot not found.'); }
  }

  async startBugFixWorkflow(bugId: string, dto: StartBugFixWorkflowDto, notifyRecipient?: Parameters<WorkflowService['createBugFixWorkflowRun']>[2]) {
    return this.workflowService.createBugFixWorkflowRun(bugId, dto, notifyRecipient);
  }

  async getBugsPage(query: PaginationQuery & BugListFilterQuery = {}) {
    const paging = parsePagination(query);
    const where = bugListWhere(query);
    const [items, total, openCount, criticalCount] = await Promise.all([
      this.prisma.workItem.findMany({ where, skip: paging.skip, take: paging.take, orderBy: workItemOrderBy(query.sortBy, query.sortOrder), include: { labels: workItemLabelsInclude, workspace: true, project: true, version: { select: { id: true, name: true } }, ownerUser: { select: { id: true, displayName: true, avatarUrl: true } }, members: verifierInclude, sourceWorkflowRun: true, fixWorkflowRun: true, fixWorkItem: true, reviewFinding: true } }),
      this.prisma.workItem.count({ where }), this.prisma.workItem.count({ where: { ...where, status: 'OPEN' } }), this.prisma.workItem.count({ where: { ...where, severity: 'CRITICAL' } }),
    ]);
    return { ...pageResult(items.map(item => ({ ...withProjectLabels(item), workflowRun: item.sourceWorkflowRun, workflowRunId: item.sourceWorkflowRunId, workItemId: item.id })), total, paging), summary: { total, visible: total, openCount, criticalCount } };
  }

  /** 按缺陷列表的筛选和排序一次性返回导出数据，仅包含导出需要的字段。 */
  async exportBugs(query: BugListFilterQuery = {}) {
    if (typeof query.projectId !== 'string' || !query.projectId.trim()) throw new BadRequestException('请先选择项目再导出缺陷。');
    const where = bugListWhere(query);
    const limitError = () => new BadRequestException(`单次最多导出 ${MAX_BUG_EXPORT_ROWS} 条缺陷，请缩小筛选范围后重试。`);
    if (await this.prisma.workItem.count({ where }) > MAX_BUG_EXPORT_ROWS) throw limitError();
    const user = { select: { id: true, displayName: true } };
    const named = { select: { id: true, name: true } };
    const workflow = { select: { id: true, status: true } };
    const rows = await this.prisma.workItem.findMany({
      where,
      orderBy: workItemOrderBy(query.sortBy, query.sortOrder),
      take: MAX_BUG_EXPORT_ROWS + 1,
      select: {
        id: true, displayCode: true, title: true, description: true, status: true, severity: true, priority: true,
        branchName: true, expectedBehavior: true, actualBehavior: true, reproductionSteps: true, resolution: true,
        remark: true, sourceUrl: true, createdAt: true, updatedAt: true, createdByUserId: true, createdByName: true, reportedByUserId: true,
        labels: workItemLabelsInclude, project: named, workspace: named, version: named, ownerUser: user,
        members: { select: { role: true, user }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        sourceWorkflowRun: workflow, fixWorkflowRun: workflow,
      },
    });
    if (rows.length > MAX_BUG_EXPORT_ROWS) throw limitError();

    const creatorName = await loadWorkItemCreatorNames(this.prisma, rows);
    const items = rows.map(({ createdByUserId, createdByName, reportedByUserId, sourceWorkflowRun, ...row }) => ({
      ...withProjectLabels(row),
      workflowRun: sourceWorkflowRun,
      creatorName: creatorName({ createdByUserId, createdByName, reportedByUserId }),
    }));
    return { items, total: items.length };
  }

  async getBugs(filters: { workspaceId?: string; workflowRunId?: string; status?: string }) {
    const items = await this.prisma.workItem.findMany({
      where: { kind: 'BUG', ...(filters.workspaceId ? { workspaceId: filters.workspaceId } : {}), ...(filters.workflowRunId ? { sourceWorkflowRunId: filters.workflowRunId } : {}), ...(filters.status ? { status: filters.status } : {}) },
      include: { labels: workItemLabelsInclude, workspace: true, project: true, version: { select: { id: true, name: true } }, ownerUser: { select: { id: true, displayName: true, avatarUrl: true } }, members: verifierInclude, sourceWorkflowRun: true, fixWorkflowRun: true, fixWorkItem: true, reviewFinding: true }, orderBy: { createdAt: 'desc' },
    });
    return items.map(item => ({ ...withProjectLabels(item), workflowRun: item.sourceWorkflowRun, workflowRunId: item.sourceWorkflowRunId, workItemId: item.id }));
  }

  async withDeletePermission<T extends { projectId: string; createdByUserId?: string | null; reportedByUserId?: string | null }>(bug: T, auth?: WorkItemDeleteActor) {
    const [result] = await withWorkItemDeletePermission(this.prisma, [bug], auth);
    return result;
  }

  async getBug(id: string, db: Pick<Prisma.TransactionClient, 'workItem' | 'user'> = this.prisma) {
    const bug = await db.workItem.findFirst({ where: { id, kind: 'BUG' }, include: { labels: workItemLabelsInclude, workspace: true, project: { include: { workspace: { include: { organization: true } } } }, version: { select: { id: true, name: true } }, ownerUser: { select: { id: true, displayName: true, avatarUrl: true } }, members: { include: { user: { select: { id: true, displayName: true } } }, orderBy: { createdAt: 'asc' } }, sourceWorkflowRun: true, fixWorkflowRun: true, fixWorkItem: true, reviewFinding: true, executionPlans: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: { items: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } } } } });
    if (!bug) throw new NotFoundException('Bug not found.');
    return { ...withProjectLabels(bug), creatorName: await resolveWorkItemCreatorName(db, bug), workflowRun: bug.sourceWorkflowRun, workflowRunId: bug.sourceWorkflowRunId, workItemId: bug.id };
  }

  async updateBug(id: string, dto: UpdateBugDto, actor?: { id?: string; displayName?: string }) {
    const bug = await this.getBug(id);
    if (dto.versionId !== undefined && dto.versionId !== null) {
      const version = await this.prisma.projectVersion.findFirst({ where: { id: dto.versionId, projectId: bug.projectId }, select: { id: true } });
      if (!version) throw new BadRequestException('版本不存在或不属于当前项目。');
    }
    const memberChanges = await prepareWorkItemMembers(this.prisma, bug.workspace.organizationId, dto);
    if (dto.ownerUserId) {
      const membership = await this.prisma.userOrganization.findFirst({ where: { userId: dto.ownerUserId, organizationId: bug.project?.workspace.organizationId ?? bug.workspaceId }, select: { id: true } });
      if (!membership) throw new BadRequestException('负责人不属于当前组织。');
    }
    const labelIds = dto.labelIds === undefined ? undefined : labelIdsInput(dto.labelIds);
    const existingScreenshots = parseBugScreenshots(bug.screenshots);
    let nextScreenshots: Prisma.InputJsonValue | undefined;
    if (dto.screenshots?.length) {
      try { nextScreenshots = [...existingScreenshots, ...await persistBugScreenshots(id, dto.screenshots, existingScreenshots)] as unknown as Prisma.InputJsonValue; }
      catch (error) { throw new BadRequestException(error instanceof Error ? error.message : '截图保存失败'); }
    }
    if (dto.updatedAt !== undefined && Number.isNaN(Date.parse(dto.updatedAt))) throw new BadRequestException("updatedAt 无效。");
    const updated = await this.prisma.$transaction(async tx => {
      const cas = await tx.workItem.updateMany({
        where: { id, kind: 'BUG', ...(dto.updatedAt !== undefined ? { updatedAt: new Date(dto.updatedAt) } : {}) },
        data: {
          updatedAt: new Date(),
          ...(dto.title !== undefined ? { title: toPlainText(dto.title) } : {}), ...(dto.description !== undefined ? { description: toPlainText(dto.description) } : {}),
          ...(dto.versionId !== undefined ? { versionId: dto.versionId } : {}), ...(dto.ownerUserId !== undefined ? { ownerUserId: dto.ownerUserId } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}), ...(dto.severity !== undefined ? { severity: normalizeBugSeverity(dto.severity) } : {}),
          ...(dto.priority !== undefined ? { priority: normalizeBugPriority(dto.priority) } : {}), ...(dto.expectedBehavior !== undefined ? { expectedBehavior: toPlainText(dto.expectedBehavior) } : {}),
          ...(dto.actualBehavior !== undefined ? { actualBehavior: toPlainText(dto.actualBehavior) } : {}), ...(dto.reproductionSteps !== undefined ? { reproductionSteps: dto.reproductionSteps.map(toPlainText).filter(Boolean) } : {}),
          ...(dto.resolution !== undefined ? { resolution: dto.resolution } : {}), ...(dto.branchName !== undefined ? { branchName: dto.branchName } : {}),
          ...(nextScreenshots !== undefined ? { screenshots: nextScreenshots } : {}),
        },
      });
      if (cas.count !== 1) throw new ConflictException({ code: "RESOURCE_UPDATED", message: "工作项已被其他人更新，请刷新后重试。" });
      if (labelIds !== undefined) await replaceWorkItemLabels(tx, bug.projectId, id, labelIds);
      await replaceWorkItemMembers(tx, id, memberChanges);
      return tx.workItem.findUniqueOrThrow({
        where: { id },
        include: { labels: workItemLabelsInclude, workspace: true, project: true, version: { select: { id: true, name: true } }, ownerUser: { select: { id: true, displayName: true, avatarUrl: true } }, members: { include: { user: { select: { id: true, displayName: true } } }, orderBy: { createdAt: 'asc' } }, sourceWorkflowRun: true, fixWorkflowRun: true, fixWorkItem: true, reviewFinding: true },
      });
    });
    const existingParticipants = (bug.members ?? []).filter((member: { role: string }) => member.role === 'PARTICIPANT').map((member: { user: { id: string; displayName: string | null } }) => ({ id: member.user.id, displayName: member.user.displayName ?? member.user.id }));
    const updatedParticipants = (updated.members ?? []).filter((member: { role: string }) => member.role === 'PARTICIPANT').map((member: { user: { id: string; displayName: string | null } }) => ({ id: member.user.id, displayName: member.user.displayName ?? member.user.id }));
    const participantChange = dto.participantUserIds === undefined ? undefined : {
      added: updatedParticipants.filter((member) => !existingParticipants.some((previous) => previous.id === member.id)),
      removed: existingParticipants.filter((member) => !updatedParticipants.some((next) => next.id === member.id)),
    };
    const notificationChanges = {
      ownerChanged: dto.ownerUserId !== undefined && bug.ownerUserId !== updated.ownerUserId,
      statusChanged: dto.status !== undefined && bug.status !== updated.status,
      ...(actor?.id ? { actorId: actor.id } : {}),
    };
    if (notificationChanges.ownerChanged || notificationChanges.statusChanged || participantChange) {
      this.workItemChangeNotificationService?.schedule(bug, updated, notificationChanges, actor?.displayName, participantChange);
    }
    // 创建者不可修改，沿用更新前解析的名称。
    return { ...withProjectLabels(updated), creatorName: bug.creatorName, workflowRun: updated.sourceWorkflowRun, workflowRunId: updated.sourceWorkflowRunId, workItemId: updated.id };
  }

  async updateBugStatus(id: string, dto: { status: string; updatedAt?: string }, actor?: { id?: string; displayName?: string }) {
    if (dto.updatedAt !== undefined && Number.isNaN(Date.parse(dto.updatedAt))) throw new BadRequestException('updatedAt 无效。');
    const { before, after } = await this.prisma.$transaction(async tx => {
      const before = await this.getBug(id, tx);
      const updated = await tx.workItem.updateMany({
        where: { id, kind: 'BUG', ...(dto.updatedAt ? { updatedAt: new Date(dto.updatedAt) } : {}) },
        data: { status: dto.status },
      });
      if (updated.count !== 1) throw new ConflictException({ code: 'RESOURCE_UPDATED', message: '缺陷已被其他人更新，请刷新后重试。' });
      return { before, after: await this.getBug(id, tx) };
    });
    if (before.status !== after.status) {
      this.workItemChangeNotificationService?.schedule(before, after, {
        ownerChanged: false, statusChanged: true, actorId: actor?.id,
      }, actor?.displayName);
    }
    return after;
  }

  private async withCommentDeletePermission<T extends { createdByUserId: string | null }>(comments: T[], organizationId: string, auth?: WorkItemDeleteActor) {
    if (!comments.length) return [];
    const canDelete = await loadWorkItemDeletePermission(this.prisma, organizationId, auth);
    return comments.map(comment => ({ ...comment, canDelete: canDelete({ createdByUserId: comment.createdByUserId }) }));
  }

  private async getBugComment(id: string, commentId: string) {
    const comment = await this.prisma.workItemComment.findFirst({
      where: { id: commentId, workItemId: id, deletedAt: null, workItem: { kind: 'BUG' } },
      include: { workItem: { select: { project: { select: { workspace: { select: { organizationId: true } } } } } } },
    });
    if (!comment) throw new NotFoundException('评论不存在。');
    return { ...comment, organizationId: comment.workItem.project.workspace.organizationId };
  }

  async getBugComments(id: string, auth?: WorkItemDeleteActor) {
    const bug = await this.getBug(id);
    const comments = await this.prisma.workItemComment.findMany({
      where: { workItemId: id, deletedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: { createdByUser: { select: { id: true, displayName: true, avatarUrl: true } }, attachments: true },
    });
    return this.withCommentDeletePermission(comments, bug.project.workspace.organizationId, auth);
  }

  async createBugComment(id: string, dto: { content: string }, auth?: WorkItemDeleteActor & { user?: { displayName?: string } | null }) {
    const bug = await this.getBug(id);
    const content = dto.content.trim();
    if (!content) throw new BadRequestException('评论内容不能为空。');
    const comment = await this.prisma.workItemComment.create({
      data: { workItemId: id, content, createdByUserId: auth?.user?.id ?? null, createdByName: auth?.user?.displayName?.trim() || '未记录' },
      include: { createdByUser: { select: { id: true, displayName: true, avatarUrl: true } }, attachments: true },
    });
    const [result] = await this.withCommentDeletePermission([comment], bug.project.workspace.organizationId, auth);
    return result;
  }

  async updateBugComment(id: string, commentId: string, dto: { content: string }, auth?: WorkItemDeleteActor) {
    const comment = await this.getBugComment(id, commentId);
    const userId = auth?.user?.id;
    if (!userId || comment.createdByUserId !== userId) throw new ForbiddenException('只有评论作者可以修改评论。');
    const content = dto.content.trim();
    if (!content) throw new BadRequestException('评论内容不能为空。');
    const updated = await this.prisma.workItemComment.update({ where: { id: commentId }, data: { content }, include: { createdByUser: { select: { id: true, displayName: true, avatarUrl: true } }, attachments: true } });
    const [result] = await this.withCommentDeletePermission([updated], comment.organizationId, auth);
    return result;
  }

  async deleteBugComment(id: string, commentId: string, auth?: WorkItemDeleteActor) {
    const comment = await this.getBugComment(id, commentId);
    await assertCanDeleteWorkItemComment(this.prisma, comment, comment.organizationId, auth);
    const { count } = await this.prisma.workItemComment.updateMany({ where: { id: commentId, deletedAt: null }, data: { deletedAt: new Date() } });
    if (count !== 1) throw new NotFoundException('评论不存在。');
    return { ok: true };
  }

  async getBugAttachments(id: string) {
    await this.getBug(id);
    return this.prisma.workItemAttachment.findMany({ where: { workItemId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  }

  async uploadBugAttachment(id: string, file: { buffer: Buffer; originalname: string; mimetype: string; size: number } | undefined, userId: string | null) {
    await this.getBug(id);
    if (!file?.buffer?.length) throw new BadRequestException('请选择要上传的文件。');
    const fileName = file.originalname.trim().replace(/[\\/\r\n]/g, '_').slice(0, 200);
    if (!fileName) throw new BadRequestException('文件名不能为空。');
    if (!this.fileStorage) throw new BadRequestException('文件存储服务不可用。');
    const provider = this.fileStorage.defaultProviderName;
    const storageKey = `managed/work-items/${id}/attachments/${randomUUID()}`;
    const stored = await this.fileStorage.write(provider, storageKey, file.buffer);
    return this.prisma.workItemAttachment.create({
      data: { workItemId: id, fileName, contentType: file.mimetype || 'application/octet-stream', sizeBytes: stored.byteSize, storageProvider: provider, storageKey: stored.storageKey, sha256: stored.sha256, category: file.mimetype?.startsWith('image/') ? 'SCREENSHOT' : 'FILE', createdByUserId: userId },
    });
  }

  async createBugAttachmentUpload(id: string, dto: CreateBugAttachmentUploadDto, userId: string | null) {
    await this.getBug(id);
    if (!Number.isInteger(dto.sizeBytes) || dto.sizeBytes < 1 || dto.sizeBytes > MAX_BUG_ATTACHMENT_BYTES) {
      throw new BadRequestException('附件大小必须在 1B 到 100MB 之间。');
    }
    const fileName = this.normalizeAttachmentFileName(dto.fileName);
    const uploadId = randomUUID();
    const totalChunks = Math.ceil(dto.sizeBytes / BUG_ATTACHMENT_CHUNK_BYTES);
    const metadata: BugAttachmentUploadMetadata = {
      bugId: id,
      userId,
      fileName,
      contentType: dto.contentType?.trim() || 'application/octet-stream',
      sizeBytes: dto.sizeBytes,
      totalChunks,
      createdAt: new Date().toISOString(),
    };
    const directory = this.bugAttachmentUploadDirectory(uploadId);
    await mkdir(directory, { recursive: true });
    await writeFile(this.bugAttachmentUploadMetadataPath(uploadId), JSON.stringify(metadata), 'utf8');
    return { uploadId, chunkSize: BUG_ATTACHMENT_CHUNK_BYTES, totalChunks };
  }

  async uploadBugAttachmentChunk(id: string, uploadId: string, chunkIndexValue: string, content: Buffer | undefined, userId: string | null) {
    const metadata = await this.readBugAttachmentUpload(uploadId, id, userId);
    const chunkIndex = Number(chunkIndexValue);
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= metadata.totalChunks) {
      throw new BadRequestException('附件分片序号无效。');
    }
    if (!content?.length) throw new BadRequestException('附件分片不能为空。');
    const expectedSize = chunkIndex === metadata.totalChunks - 1
      ? metadata.sizeBytes - chunkIndex * BUG_ATTACHMENT_CHUNK_BYTES
      : BUG_ATTACHMENT_CHUNK_BYTES;
    if (content.byteLength !== expectedSize) {
      throw new BadRequestException('附件分片大小不符合预期。');
    }
    await writeFile(this.bugAttachmentChunkPath(uploadId, chunkIndex), content);
    return { uploadId, chunkIndex, receivedBytes: content.byteLength };
  }

  async completeBugAttachmentUpload(id: string, uploadId: string, userId: string | null) {
    const metadata = await this.readBugAttachmentUpload(uploadId, id, userId);
    const chunks: Buffer[] = [];
    try {
      for (let index = 0; index < metadata.totalChunks; index += 1) {
        const chunk = await readFile(this.bugAttachmentChunkPath(uploadId, index));
        const expectedSize = index === metadata.totalChunks - 1
          ? metadata.sizeBytes - index * BUG_ATTACHMENT_CHUNK_BYTES
          : BUG_ATTACHMENT_CHUNK_BYTES;
        if (chunk.byteLength !== expectedSize) throw new BadRequestException('附件分片大小不符合预期。');
        chunks.push(chunk);
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('附件尚未上传完整，请重试缺失分片。');
    }

    const content = Buffer.concat(chunks);
    const sha256 = createHash('sha256').update(content).digest('hex');
    const provider = this.fileStorage?.defaultProviderName;
    if (!provider) throw new BadRequestException('文件存储服务不可用。');
    const storageKey = `managed/work-items/${id}/attachments/${randomUUID()}`;
    let stored: { storageKey: string; byteSize: number; sha256: string } | null = null;
    try {
      stored = await this.fileStorage.write(provider, storageKey, content);
      const attachment = await this.prisma.workItemAttachment.create({
        data: {
          workItemId: id,
          fileName: metadata.fileName,
          contentType: metadata.contentType,
          sizeBytes: stored.byteSize,
          storageProvider: provider,
          storageKey: stored.storageKey,
          sha256: stored.sha256 || sha256,
          category: metadata.contentType.startsWith('image/') ? 'SCREENSHOT' : 'FILE',
          createdByUserId: userId,
        },
      });
      return attachment;
    } catch (error) {
      if (stored) {
        try { await this.fileStorage.remove(provider, stored.storageKey); } catch { /* best effort cleanup */ }
      }
      throw error;
    } finally {
      await rm(this.bugAttachmentUploadDirectory(uploadId), { recursive: true, force: true });
    }
  }

  async getBugAttachmentFile(id: string, attachmentId: string) {
    const attachment = await this.prisma.workItemAttachment.findFirst({ where: { id: attachmentId, workItemId: id } });
    if (!attachment) throw new NotFoundException('附件不存在。');
    try {
      if (!this.fileStorage) throw new Error('文件存储服务不可用。');
      return { buffer: await this.fileStorage.read(attachment.storageProvider, attachment.storageKey), contentType: attachment.contentType, fileName: attachment.fileName };
    } catch {
      throw new NotFoundException('附件文件不存在。');
    }
  }

  async deleteBugAttachment(id: string, attachmentId: string) {
    const attachment = await this.prisma.workItemAttachment.findFirst({ where: { id: attachmentId, workItemId: id } });
    if (!attachment) throw new NotFoundException('附件不存在。');
    if (this.fileStorage) {
      try { await this.fileStorage.remove(attachment.storageProvider, attachment.storageKey); } catch { /* database record still needs removal */ }
    }
    await this.prisma.workItemAttachment.delete({ where: { id: attachmentId } });
    return { ok: true };
  }

  private normalizeAttachmentFileName(value: string) {
    const fileName = value.trim().replace(/[\\/\r\n]/g, '_').slice(0, 200);
    if (!fileName) throw new BadRequestException('文件名不能为空。');
    return fileName;
  }

  private bugAttachmentUploadRoot() {
    return process.env.FLOWX_BUG_ATTACHMENT_UPLOAD_ROOT?.trim()
      || join(process.cwd(), '.flowx-data', 'bug-attachment-uploads');
  }

  private bugAttachmentUploadDirectory(uploadId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(uploadId)) throw new BadRequestException('附件上传会话无效。');
    return join(this.bugAttachmentUploadRoot(), uploadId);
  }

  private bugAttachmentUploadMetadataPath(uploadId: string) {
    return join(this.bugAttachmentUploadDirectory(uploadId), 'metadata.json');
  }

  private bugAttachmentChunkPath(uploadId: string, index: number) {
    return join(this.bugAttachmentUploadDirectory(uploadId), `chunk-${index}.part`);
  }

  private async readBugAttachmentUpload(uploadId: string, bugId: string, userId: string | null) {
    let metadata: BugAttachmentUploadMetadata;
    try {
      metadata = JSON.parse(await readFile(this.bugAttachmentUploadMetadataPath(uploadId), 'utf8')) as BugAttachmentUploadMetadata;
    } catch {
      throw new NotFoundException('附件上传会话不存在或已过期。');
    }
    if (metadata.bugId !== bugId || metadata.userId !== userId) throw new ForbiddenException('无权操作该附件上传会话。');
    return metadata;
  }

  private async getFindingOrThrow(id: string) {
    const finding = await this.prisma.reviewFinding.findUnique({ where: { id } });
    if (!finding) {
      throw new NotFoundException('Review finding not found.');
    }
    return finding;
  }

  private serializeFindingGroup(
    workflowRunId: string,
    reviewReportId: string,
    type: FindingType,
    items: string[],
    impactScope: string[],
  ) {
    return items.map((item, index) => {
      const normalized = this.normalizeFindingText(item);

      return {
        workflowRunId,
        reviewReportId,
        type,
        sourceType: type,
        sourceIndex: index,
        severity: this.defaultSeverityForType(type),
        title: normalized.title,
        description: normalized.description,
        recommendation: null,
        impactScope,
        metadata: { sourceValue: item },
        status: 'OPEN',
      };
    });
  }

  private toStringArray(value: Prisma.JsonValue): string[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.filter((item): item is string => typeof item === 'string');
  }

  private defaultSeverityForType(type: FindingType) {
    switch (type) {
      case 'BUG':
        return 'HIGH';
      case 'ISSUE':
      case 'MISSING_TEST':
        return 'MEDIUM';
      case 'SUGGESTION':
      default:
        return 'LOW';
    }
  }

  private mapSeverityToPriority(severity?: string) {
    switch (severity) {
      case 'CRITICAL':
        return 'URGENT';
      case 'HIGH':
        return 'HIGH';
      case 'LOW':
        return 'LOW';
      case 'MEDIUM':
      default:
        return 'MEDIUM';
    }
  }

  private inferBranchName(workflowRunId: string) {
    return workflowRunId ? `workflow/${workflowRunId}` : null;
  }

  private getFindingDefaultTitle(finding: {
    title: string;
    description: string;
    metadata: Prisma.JsonValue;
  }) {
    if (finding.title && finding.title !== finding.description) {
      return finding.title;
    }

    const sourceValue =
      finding.metadata && typeof finding.metadata === 'object' && !Array.isArray(finding.metadata)
        ? (finding.metadata as Record<string, unknown>).sourceValue
        : null;

    if (typeof sourceValue === 'string' && sourceValue.trim()) {
      return this.normalizeFindingText(sourceValue).title;
    }

    return this.extractFindingTitle(finding.title || finding.description);
  }

  private getFindingDefaultDescription(finding: {
    title: string;
    description: string;
    metadata: Prisma.JsonValue;
  }) {
    if (finding.description && finding.description.trim()) {
      return finding.description;
    }

    const sourceValue =
      finding.metadata && typeof finding.metadata === 'object' && !Array.isArray(finding.metadata)
        ? (finding.metadata as Record<string, unknown>).sourceValue
        : null;

    if (typeof sourceValue === 'string') {
      return sourceValue;
    }

    return finding.title;
  }

  private normalizeFindingText(value: string) {
    const source = value.trim().replace(/\s+/g, ' ');
    if (!source) {
      return {
        title: '未命名条目',
        description: '',
      };
    }

    const title = this.extractFindingTitle(source);
    const description = title === source ? source : source;

    return {
      title,
      description,
    };
  }

  private extractFindingTitle(source: string) {
    const delimiters = ['。', '；', ';', '\n'];
    for (const delimiter of delimiters) {
      const index = source.indexOf(delimiter);
      if (index > 0) {
        return this.truncateFindingTitle(source.slice(0, index).trim());
      }
    }

    const colonMatch = source.match(/^([^:：]{1,80})[:：]\s*(.+)$/);
    if (colonMatch?.[1]) {
      return this.truncateFindingTitle(colonMatch[1].trim());
    }

    return this.truncateFindingTitle(source);
  }

  private truncateFindingTitle(value: string) {
    const trimmed = value.trim();
    if (trimmed.length <= 80) {
      return trimmed;
    }

    return `${trimmed.slice(0, 77).trimEnd()}...`;
  }
}

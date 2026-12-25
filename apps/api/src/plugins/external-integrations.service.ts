import { parsePagination, pageResult, type PaginationQuery } from '../common/pagination';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { isOrganizationAdminRole } from '../auth/organization-role';
import { YunxiaoMembersService } from './yunxiao-members.service';
import type {
  BuiltInPluginUpdateOptions,
  YunxiaoBugImportInput,
  YunxiaoMemberMappingInput,
} from './plugin.types';
import { WorkItemsService } from '../work-items/work-items.service';
import { FileStorageService } from '../artifacts/file-storage.service';
import { createHash, randomUUID } from 'node:crypto';

const YUNXIAO_PROVIDER = 'YUNXIAO';

@Injectable()
export class ExternalIntegrationsService {
  private readonly logger = new Logger(ExternalIntegrationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly yunxiaoMembers: YunxiaoMembersService,
    private readonly workItemsService?: WorkItemsService,
    private readonly fileStorage?: FileStorageService,
  ) {}

  async getYunxiaoStatus(organizationId: string) {
    const integration = await this.prisma.externalIntegration.findFirst({
      where: { organizationId, provider: YUNXIAO_PROVIDER },
    });
    return this.toStatus(
      integration?.enabled ?? this.hasWebhookSecret(),
      integration?.yunxiaoOrganizationIdentifier ?? null,
    );
  }

  async updateYunxiaoStatus(
    organizationId: string,
    actingUserId: string,
    enabled: boolean,
    options?: BuiltInPluginUpdateOptions,
  ) {
    if (enabled && !this.hasWebhookSecret()) {
      throw new BadRequestException(
        'Yunxiao integration requires YUNXIAO_WEBHOOK_SECRET before it can be enabled.',
      );
    }
    const membership = await this.prisma.userOrganization.findUnique({
      where: {
        userId_organizationId: {
          userId: actingUserId,
          organizationId,
        },
      },
    });
    if (!membership || !isOrganizationAdminRole(membership.role)) {
      throw new ForbiddenException('Organization admin permission required.');
    }

    const current = await this.prisma.externalIntegration.findFirst({
      where: { organizationId, provider: YUNXIAO_PROVIDER },
    });
    const shouldUpdateBinding = options !== undefined;
    const yunxiaoOrganizationIdentifier = shouldUpdateBinding
      ? this.normalizeOrganizationIdentifier(options.yunxiaoOrganizationIdentifier)
      : current?.yunxiaoOrganizationIdentifier ?? null;
    if (enabled && !yunxiaoOrganizationIdentifier) {
      throw new BadRequestException(
        'Yunxiao integration requires a Yunxiao organization identifier before it can be enabled.',
      );
    }

    const bindingData = shouldUpdateBinding
      ? { yunxiaoOrganizationIdentifier }
      : {};
    let integration;
    try {
      integration = current
        ? await this.prisma.externalIntegration.update({
            where: { id: current.id },
            data: { enabled, ...bindingData },
          })
        : await this.prisma.externalIntegration.create({
            data: {
              organizationId,
              provider: YUNXIAO_PROVIDER,
              enabled,
              ...bindingData,
            },
          });
    } catch (error) {
      if (
        shouldUpdateBinding
        && yunxiaoOrganizationIdentifier
        && error instanceof Prisma.PrismaClientKnownRequestError
        && error.code === 'P2002'
      ) {
        throw new ConflictException(
          'This Yunxiao organization is already bound to another FlowX organization.',
        );
      }
      throw error;
    }

    return this.toStatus(integration.enabled, integration.yunxiaoOrganizationIdentifier);
  }

  async isYunxiaoEnabled(organizationId: string) {
    const integration = await this.prisma.externalIntegration.findFirst({
      where: { organizationId, provider: YUNXIAO_PROVIDER },
    });
    return integration?.enabled ?? this.hasWebhookSecret();
  }

  async listYunxiaoUnmatchedRecipients(organizationId: string, query: PaginationQuery & { q?: string } = {}) {
    const paging = parsePagination(query);
    const where = { organizationId, status: { not: 'MATCHED' }, ...(query.q?.trim() ? { OR: [{ yunxiaoDisplayName: { contains: query.q.trim() } }, { yunxiaoUserIdentifier: { contains: query.q.trim() } }, { workItemId: { contains: query.q.trim() } }] } : {}) };
    const [items, total] = await Promise.all([
 this.prisma.yunxiaoWebhookRecipient.findMany({
      where,
      orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
      skip: paging.skip,
      take: paging.take,
      select: {
        id: true,
        eventId: true,
        workItemId: true,
        projectId: true,
        yunxiaoUserIdentifier: true,
        yunxiaoDisplayName: true,
        roles: true,
        status: true,
        reason: true,
        dingTalkId: true,
        firstSeenAt: true,
        lastSeenAt: true,
      },
    }),
      this.prisma.yunxiaoWebhookRecipient.count({ where }),
    ]);
    return pageResult(items, total, paging);
  }

  async clearYunxiaoUnmatchedRecipients(organizationId: string, actingUserId: string) {
    const membership = await this.prisma.userOrganization.findUnique({
      where: {
        userId_organizationId: {
          userId: actingUserId,
          organizationId,
        },
      },
    });
    if (!membership || !isOrganizationAdminRole(membership.role)) {
      throw new ForbiddenException('Organization admin permission required.');
    }

    const result = await this.prisma.yunxiaoWebhookRecipient.deleteMany({
      where: {
        organizationId,
        status: { not: 'MATCHED' },
      },
    });
    this.logger.log(JSON.stringify({
      event: 'YUNXIAO_UNMATCHED_RECIPIENTS_CLEARED',
      organizationId,
      actingUserId,
      deletedCount: result.count,
    }));
    return { deletedCount: result.count };
  }

  async listYunxiaoProjectMembers(organizationId: string, projectId: string) {
    const normalizedProjectId = projectId.trim();
    if (!normalizedProjectId) throw new BadRequestException('Yunxiao project identifier is required.');
    const integration = await this.prisma.externalIntegration.findFirst({ where: { organizationId, provider: YUNXIAO_PROVIDER }, select: { yunxiaoOrganizationIdentifier: true } });
    const yunxiaoOrganizationIdentifier = integration?.yunxiaoOrganizationIdentifier;
    if (!yunxiaoOrganizationIdentifier) throw new BadRequestException('Please bind a Yunxiao organization before listing members.');
    const [members, mappings] = await Promise.all([
      this.yunxiaoMembers.listProjectMembers(yunxiaoOrganizationIdentifier, normalizedProjectId),
      this.prisma.yunxiaoMemberMapping.findMany({
        where: { organizationId, yunxiaoOrganizationIdentifier },
        select: {
          yunxiaoMemberId: true,
          yunxiaoUserId: true,
          aliyunAccountId: true,
          yunxiaoUserIdentifier: true,
          flowxUserId: true,
          flowxUser: { select: { displayName: true, account: true } },
        },
      }),
    ]);
    const mappingByIdentifier = new Map<string, { id: string; displayName: string }>();
    for (const mapping of mappings) {
      const flowxUser = {
        id: mapping.flowxUserId,
        displayName: mapping.flowxUser.displayName || mapping.flowxUser.account || mapping.flowxUserId,
      };
      for (const identifier of [mapping.aliyunAccountId, mapping.yunxiaoUserId, mapping.yunxiaoMemberId, mapping.yunxiaoUserIdentifier]) {
        if (identifier) mappingByIdentifier.set(identifier, flowxUser);
      }
    }
    const resolvedMembers = members.map((member) => ({
      ...member,
      flowxUser: [member.aliyunAccountId, member.userId, member.memberId, member.identifier]
        .filter((identifier): identifier is string => Boolean(identifier))
        .map((identifier) => mappingByIdentifier.get(identifier))
        .find((flowxUser): flowxUser is { id: string; displayName: string } => Boolean(flowxUser)) ?? null,
    }));
    const responseMembers = resolvedMembers.map(({ flowxUser, ...member }) => ({
      ...member,
      flowxUserId: flowxUser?.id ?? null,
      flowxUserDisplayName: flowxUser?.displayName ?? null,
    }));
    this.logger.log(JSON.stringify({
      event: 'YUNXIAO_MEMBER_MAPPING_RESOLUTION',
      organizationId,
      projectId: normalizedProjectId,
      cloudMemberCount: members.length,
      mappingCount: mappings.length,
      resolvedCount: responseMembers.filter((member) => Boolean(member.flowxUserId)).length,
      unresolvedCount: responseMembers.filter((member) => !member.flowxUserId).length,
      mappings: mappings.slice(0, 50).map((mapping) => ({
        yunxiaoMemberId: mapping.yunxiaoMemberId,
        yunxiaoUserId: mapping.yunxiaoUserId,
        aliyunAccountId: mapping.aliyunAccountId,
        yunxiaoUserIdentifier: mapping.yunxiaoUserIdentifier,
        flowxUserId: mapping.flowxUserId,
      })),
      members: responseMembers.slice(0, 50).map((member) => ({
        displayName: member.displayName,
        identifier: member.identifier ?? null,
        userId: member.userId,
        memberId: member.memberId,
        aliyunAccountId: member.aliyunAccountId,
        flowxUserId: member.flowxUserId,
        flowxUserDisplayName: member.flowxUserDisplayName,
      })),
    }));
    return {
      projectId: normalizedProjectId,
      yunxiaoOrganizationIdentifier,
      identityScope: 'project' as const,
      members: responseMembers,
    };
  }

  async setYunxiaoMemberMapping(
    organizationId: string,
    actingUserId: string,
    input: YunxiaoMemberMappingInput,
  ) {
    const membership = await this.prisma.userOrganization.findUnique({
      where: {
        userId_organizationId: {
          userId: actingUserId,
          organizationId,
        },
      },
    });
    if (!membership || !isOrganizationAdminRole(membership.role)) {
      throw new ForbiddenException('Organization admin permission required.');
    }

    const integration = await this.prisma.externalIntegration.findFirst({
      where: { organizationId, provider: YUNXIAO_PROVIDER },
      select: { yunxiaoOrganizationIdentifier: true },
    });
    const yunxiaoOrganizationIdentifier = integration?.yunxiaoOrganizationIdentifier;
    if (!yunxiaoOrganizationIdentifier) {
      throw new BadRequestException(
        'Please bind a Yunxiao organization before saving member mappings.',
      );
    }

    const yunxiaoMemberId = this.normalizeIdentifier(input.yunxiaoMemberId);
    const yunxiaoUserId = this.normalizeIdentifier(input.yunxiaoUserId);
    const aliyunAccountId = this.normalizeIdentifier(input.aliyunAccountId);
    const legacyYunxiaoUserIdentifier = this.normalizeIdentifier(input.yunxiaoUserIdentifier);
    const normalizedYunxiaoUserIdentifier =
      aliyunAccountId ?? yunxiaoUserId ?? yunxiaoMemberId ?? legacyYunxiaoUserIdentifier;
    if (!normalizedYunxiaoUserIdentifier) {
      throw new BadRequestException('At least one Yunxiao member identifier is required.');
    }
    const identityWhere: Prisma.YunxiaoMemberMappingWhereInput = {
      organizationId,
      yunxiaoOrganizationIdentifier,
      OR: [
        ...(yunxiaoMemberId ? [{ yunxiaoMemberId }] : []),
        ...(yunxiaoUserId ? [{ yunxiaoUserId }] : []),
        ...(aliyunAccountId ? [{ aliyunAccountId }] : []),
        ...(legacyYunxiaoUserIdentifier
          ? [{ yunxiaoUserIdentifier: legacyYunxiaoUserIdentifier }]
          : []),
      ],
    };
    const mappingUnique = {
      organizationId_yunxiaoOrganizationIdentifier_yunxiaoUserIdentifier: {
        organizationId,
        yunxiaoOrganizationIdentifier,
        yunxiaoUserIdentifier: normalizedYunxiaoUserIdentifier,
      },
    };
    if (!input.flowxUserId) {
      await this.prisma.yunxiaoMemberMapping.deleteMany({ where: identityWhere });
      this.logger.log(JSON.stringify({
        event: 'YUNXIAO_MEMBER_MAPPING_REMOVED',
        organizationId,
        actingUserId,
        yunxiaoOrganizationIdentifier,
        yunxiaoMemberId,
        yunxiaoUserId,
        aliyunAccountId,
      }));
      return { mapped: false };
    }

    const flowxMembership = await this.prisma.userOrganization.findUnique({
      where: {
        userId_organizationId: { userId: input.flowxUserId, organizationId },
      },
      include: {
        user: { select: { id: true, displayName: true, account: true, email: true, status: true } },
      },
    });
    if (!flowxMembership || flowxMembership.user.status === 'DISABLED') {
      throw new BadRequestException('FlowX user must be an active member of the organization.');
    }

    // 同一云效人员可能已经有旧版本的映射，先按三种身份合并，避免留下旧 ID 记录。
    await this.prisma.yunxiaoMemberMapping.deleteMany({ where: identityWhere });
    const mapping = await this.prisma.yunxiaoMemberMapping.upsert({
      where: mappingUnique,
      create: {
        organizationId,
        yunxiaoOrganizationIdentifier,
        yunxiaoUserIdentifier: normalizedYunxiaoUserIdentifier,
        yunxiaoMemberId,
        yunxiaoUserId,
        aliyunAccountId,
        yunxiaoDisplayName: input.yunxiaoDisplayName?.trim() || '未知云效用户',
        flowxUserId: input.flowxUserId,
      },
      update: {
        yunxiaoMemberId,
        yunxiaoUserId,
        aliyunAccountId,
        yunxiaoDisplayName: input.yunxiaoDisplayName?.trim() || '未知云效用户',
        flowxUserId: input.flowxUserId,
      },
      select: {
        yunxiaoMemberId: true,
        yunxiaoUserId: true,
        aliyunAccountId: true,
        yunxiaoUserIdentifier: true,
        yunxiaoDisplayName: true,
        flowxUserId: true,
      },
    });
    this.logger.log(JSON.stringify({
      event: 'YUNXIAO_MEMBER_MAPPING_SAVED',
      organizationId,
      actingUserId,
      yunxiaoOrganizationIdentifier,
      yunxiaoMemberId,
      yunxiaoUserId,
      aliyunAccountId,
      yunxiaoUserIdentifier: normalizedYunxiaoUserIdentifier,
      yunxiaoDisplayName: input.yunxiaoDisplayName?.trim() || '未知云效用户',
      flowxUserId: input.flowxUserId,
    }));
    return mapping;
  }

  async importYunxiaoBugs(
    organizationId: string,
    actingUserId: string,
    input: YunxiaoBugImportInput,
  ) {
    const membership = await this.prisma.userOrganization.findUnique({
      where: { userId_organizationId: { userId: actingUserId, organizationId } },
    });
    if (!membership || !isOrganizationAdminRole(membership.role)) {
      throw new ForbiddenException('Organization admin permission required.');
    }
    if (!this.workItemsService) {
      throw new BadRequestException('工作项服务未配置，暂时无法导入云效缺陷。');
    }
    const yunxiaoProjectId = input.yunxiaoProjectId.trim();
    const projectId = input.projectId.trim();
    const versionId = input.versionId.trim();
    const createdAfter = input.createdAfter?.trim() || '2026-10-01';
    if (!yunxiaoProjectId || !projectId || !versionId) {
      throw new BadRequestException('云效项目、FlowX 项目和版本均为必填项。');
    }
    if (Number.isNaN(Date.parse(`${createdAfter}T00:00:00.000Z`))) {
      throw new BadRequestException('导入时间必须是有效的日期。');
    }
    const targetProject = await this.prisma.project.findFirst({
      where: { id: projectId, workspace: { organizationId } },
      select: { id: true },
    });
    if (!targetProject) throw new BadRequestException('目标 FlowX 项目不存在或不属于当前组织。');
    const targetVersion = await this.prisma.projectVersion.findFirst({
      where: { id: versionId, projectId },
      select: { id: true },
    });
    if (!targetVersion) throw new BadRequestException('目标 FlowX 版本不存在或不属于当前项目。');

    const yunxiaoOrganizationIdentifier = await this.requireYunxiaoOrganizationIdentifier(organizationId);
    const queryResult = typeof this.yunxiaoMembers.listProjectBugsWithDiagnostics === 'function'
      ? await this.yunxiaoMembers.listProjectBugsWithDiagnostics(yunxiaoOrganizationIdentifier, yunxiaoProjectId, createdAfter)
      : {
        items: await this.yunxiaoMembers.listProjectBugs(yunxiaoOrganizationIdentifier, yunxiaoProjectId, createdAfter),
        fetchedCount: 0,
        eligibleCount: 0,
        excludedByTimeCount: 0,
        excludedByStatusCount: 0,
        missingCreatedAtCount: 0,
        descriptionCount: 0,
        descriptionSampleLengths: [],
      };
    const bugs = queryResult.items;
    const sourceIds = bugs.map((bug) => bug.identifier);
    const cloudIdentifiers = bugs.flatMap((bug) => [bug.assignedToIdentifier, ...(bug.participantIdentifiers ?? []), bug.verifierIdentifier]).filter((value): value is string => Boolean(value));
    const mappings = cloudIdentifiers.length
      ? await this.prisma.yunxiaoMemberMapping.findMany({
        where: { organizationId, yunxiaoOrganizationIdentifier, OR: [
          { yunxiaoUserIdentifier: { in: cloudIdentifiers } },
          { yunxiaoMemberId: { in: cloudIdentifiers } },
          { yunxiaoUserId: { in: cloudIdentifiers } },
          { aliyunAccountId: { in: cloudIdentifiers } },
        ] },
        select: { yunxiaoUserIdentifier: true, yunxiaoMemberId: true, yunxiaoUserId: true, aliyunAccountId: true, flowxUserId: true },
      })
      : [];
    const flowxUserByCloudId = new Map<string, string>();
    for (const mapping of mappings) {
      for (const identifier of [mapping.yunxiaoUserIdentifier, mapping.yunxiaoMemberId, mapping.yunxiaoUserId, mapping.aliyunAccountId]) {
        if (identifier) flowxUserByCloudId.set(identifier, mapping.flowxUserId);
      }
    }
    const existing = sourceIds.length
      ? await this.prisma.workItem.findMany({
        where: { sourceProvider: 'yunxiao', sourceId: { in: sourceIds } },
        select: { id: true, sourceId: true, description: true },
      })
      : [];
    const existingIds = new Set(existing.map((item) => item.sourceId).filter((value): value is string => Boolean(value)));
    const existingBySourceId = new Map(existing.map((item) => [item.sourceId, item]));
    let importedCount = 0;
    let skippedCount = existingIds.size;
    const imported: Array<{ id: string; sourceId: string; title: string }> = [];
    const backgroundTasks: Array<() => Promise<void>> = [];
    for (const bug of bugs) {
      if (existingIds.has(bug.identifier)) {
        const existingItem = existingBySourceId.get(bug.identifier);
        if (existingItem?.id) backgroundTasks.push(() => this.syncImportedWorkItemFields(existingItem.id, bug, flowxUserByCloudId, organizationId, actingUserId));
        if (existingItem?.id) backgroundTasks.push(() => this.syncImportedAttachments(existingItem.id, yunxiaoOrganizationIdentifier, bug.identifier, organizationId, actingUserId));
        continue;
      }
      try {
        const item = await this.workItemsService.create(
          projectId,
          versionId,
          {
            kind: 'BUG',
            status: bug.flowxStatus || 'OPEN',
            title: bug.subject,
            description: bug.document ?? '',
            priority: bug.priority ?? undefined,
            severity: bug.severity ?? undefined,
            ownerUserId: bug.assignedToIdentifier ? flowxUserByCloudId.get(bug.assignedToIdentifier) : undefined,
            verifierUserId: bug.verifierIdentifier ? flowxUserByCloudId.get(bug.verifierIdentifier) : undefined,
            participantUserIds: (bug.participantIdentifiers ?? []).map((identifier) => flowxUserByCloudId.get(identifier)).filter((value): value is string => Boolean(value)),
            sourceProvider: 'yunxiao',
            sourceId: bug.identifier,
            sourceUrl: bug.sourceUrl,
            remark: bug.serialNumber ? `云效编号：${bug.serialNumber}` : undefined,
          },
          { user: { id: actingUserId }, organization: { id: organizationId } },
        );
        imported.push({ id: item.id, sourceId: bug.identifier, title: bug.subject });
        importedCount += 1;
        existingIds.add(bug.identifier);
        existingBySourceId.set(bug.identifier, { id: item.id, sourceId: bug.identifier, description: bug.document ?? '' });
        backgroundTasks.push(() => this.syncImportedAttachments(item.id, yunxiaoOrganizationIdentifier, bug.identifier, organizationId, actingUserId));
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          skippedCount += 1;
          existingIds.add(bug.identifier);
          continue;
        }
        throw error;
      }
    }
    this.logger.log(JSON.stringify({
      event: 'YUNXIAO_BUGS_IMPORTED',
      organizationId,
      actingUserId,
      yunxiaoProjectId,
      projectId,
      versionId,
      fetchedCount: bugs.length,
      importedCount,
      skippedCount,
      cloudFetchedCount: queryResult.fetchedCount,
      cloudEligibleCount: queryResult.eligibleCount,
      cloudExcludedByTimeCount: queryResult.excludedByTimeCount,
      cloudExcludedByStatusCount: queryResult.excludedByStatusCount,
      cloudMissingCreatedAtCount: queryResult.missingCreatedAtCount,
      cloudDescriptionCount: queryResult.descriptionCount,
      cloudDescriptionSampleLengths: queryResult.descriptionSampleLengths,
      assignedCount: bugs.filter((bug) => Boolean(bug.assignedToIdentifier)).length,
      assignedMappedCount: bugs.filter((bug) => Boolean(bug.assignedToIdentifier && flowxUserByCloudId.has(bug.assignedToIdentifier))).length,
      verifierCount: bugs.filter((bug) => Boolean(bug.verifierIdentifier)).length,
      verifierMappedCount: bugs.filter((bug) => Boolean(bug.verifierIdentifier && flowxUserByCloudId.has(bug.verifierIdentifier))).length,
      participantMappedCount: bugs.reduce((count, bug) => count + (bug.participantIdentifiers ?? []).filter((identifier) => flowxUserByCloudId.has(identifier)).length, 0),
    }));
    void this.runImportBackgroundTasks(backgroundTasks);
    return {
      yunxiaoProjectId,
      projectId,
      versionId,
      fetchedCount: bugs.length,
      importedCount,
      skippedCount,
      cloudFetchedCount: queryResult.fetchedCount,
      cloudEligibleCount: queryResult.eligibleCount,
      cloudExcludedByTimeCount: queryResult.excludedByTimeCount,
      cloudExcludedByStatusCount: queryResult.excludedByStatusCount,
      cloudMissingCreatedAtCount: queryResult.missingCreatedAtCount,
      cloudDescriptionCount: queryResult.descriptionCount,
      cloudDescriptionSampleLengths: queryResult.descriptionSampleLengths,
      items: imported,
    };
  }

  private async runImportBackgroundTasks(tasks: Array<() => Promise<void>>) {
    for (const task of tasks) {
      await task();
    }
  }

  private async syncImportedWorkItemFields(
    workItemId: string,
    bug: { subject: string; document: string | null; flowxStatus: 'OPEN' | 'CONFIRMED' | 'REPRODUCING' | 'FIXING' | 'FIXED' | 'VERIFIED' | 'CLOSED' | 'WONT_FIX'; priority: string | null; severity: string | null; assignedToIdentifier: string | null; verifierIdentifier: string | null; participantIdentifiers: string[] },
    flowxUserByCloudId: Map<string, string>,
    organizationId: string,
    actingUserId: string,
  ) {
    if (!this.workItemsService) return;
    try {
      const participantUserIds = (bug.participantIdentifiers ?? []).map((identifier) => flowxUserByCloudId.get(identifier)).filter((value): value is string => Boolean(value));
      const verifierUserId = bug.verifierIdentifier ? flowxUserByCloudId.get(bug.verifierIdentifier) : undefined;
      await this.withBackgroundRetry(() => this.workItemsService!.update(workItemId, {
        title: bug.subject,
        description: bug.document?.trim() || undefined,
        status: bug.flowxStatus,
        priority: bug.priority ?? undefined,
        severity: bug.severity ?? undefined,
        ownerUserId: bug.assignedToIdentifier ? flowxUserByCloudId.get(bug.assignedToIdentifier) : undefined,
        ...(verifierUserId ? { verifierUserId } : {}),
        ...(participantUserIds.length ? { participantUserIds } : {}),
      }, { user: { id: actingUserId }, organization: { id: organizationId } }));
      this.logger.log(JSON.stringify({ event: 'YUNXIAO_BUG_FIELDS_RESYNCED', workItemId, organizationId, descriptionLength: bug.document?.length ?? 0, ownerMapped: Boolean(bug.assignedToIdentifier && flowxUserByCloudId.has(bug.assignedToIdentifier)), participantMappedCount: participantUserIds.length }));
    } catch (error) {
      this.logger.warn(JSON.stringify({ event: 'YUNXIAO_BUG_FIELDS_RESYNC_FAILED', workItemId, organizationId, reason: error instanceof Error ? error.message : 'unknown' }));
    }
  }

  private async withBackgroundRetry<T>(operation: () => Promise<T>) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message : String(error);
        if (!/socket timeout|database failed to respond|timed out/i.test(message) || attempt === 2) throw error;
        await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
    throw lastError;
  }

  private async syncImportedAttachments(workItemId: string, cloudOrganizationId: string, cloudWorkItemId: string, organizationId: string, actingUserId: string) {
    if (!this.fileStorage) return;
    try {
      const attachments = await this.yunxiaoMembers.listWorkItemAttachments(cloudOrganizationId, cloudWorkItemId);
      const provider = this.fileStorage.defaultProviderName;
      for (const attachment of attachments) {
        const existing = await this.prisma.workItemAttachment.findFirst({ where: { workItemId, fileName: attachment.fileName } });
        if (existing) continue;
        const content = await this.yunxiaoMembers.downloadWorkItemAttachment(cloudOrganizationId, cloudWorkItemId, attachment);
        const storageKey = `managed/work-items/${workItemId}/attachments/${randomUUID()}`;
        const stored = await this.fileStorage.write(provider, storageKey, content);
        await this.prisma.workItemAttachment.create({ data: { workItemId, fileName: attachment.fileName, contentType: 'application/octet-stream', sizeBytes: stored.byteSize, storageProvider: provider, storageKey: stored.storageKey, sha256: stored.sha256 || createHash('sha256').update(content).digest('hex'), category: 'FILE', createdByUserId: actingUserId } });
      }
      this.logger.log(JSON.stringify({ event: 'YUNXIAO_BUG_ATTACHMENTS_SYNCED', workItemId, cloudWorkItemId, count: attachments.length }));
    } catch (error) {
      this.logger.warn(JSON.stringify({ event: 'YUNXIAO_BUG_ATTACHMENTS_SYNC_FAILED', workItemId, cloudWorkItemId, reason: error instanceof Error ? error.message : 'unknown' }));
    }
  }

  private toStatus(enabled: boolean, yunxiaoOrganizationIdentifier: string | null) {
    const configured = this.hasWebhookSecret();
    return {
      provider: YUNXIAO_PROVIDER,
      enabled,
      configured,
      openApiConfigured: this.hasYunxiaoOpenApiCredentials(),
      webhookPath: '/api/yunxiao-webhooks',
      yunxiaoOrganizationIdentifier,
    };
  }

  private normalizeOrganizationIdentifier(value: string | null | undefined) {
    if (value === null || value === undefined) {
      return null;
    }
    const normalized = value.trim();
    return normalized || null;
  }

  private normalizeIdentifier(value: string | null | undefined) {
    if (value === null || value === undefined) {
      return null;
    }
    const normalized = value.trim();
    return normalized || null;
  }

  private hasWebhookSecret() {
    return Boolean(this.configService.get<string>('YUNXIAO_WEBHOOK_SECRET')?.trim());
  }

  private hasYunxiaoOpenApiCredentials() {
    return Boolean(
      this.configService.get<string>('YUNXIAO_PERSONAL_ACCESS_TOKEN')?.trim()
      || (
        this.configService.get<string>('YUNXIAO_ACCESS_KEY_ID')?.trim()
        && this.configService.get<string>('YUNXIAO_ACCESS_KEY_SECRET')?.trim()
      ),
    );
  }

  private async requireYunxiaoOrganizationIdentifier(organizationId: string) {
    const integration = await this.prisma.externalIntegration.findFirst({
      where: { organizationId, provider: YUNXIAO_PROVIDER },
      select: { yunxiaoOrganizationIdentifier: true },
    });
    const identifier = integration?.yunxiaoOrganizationIdentifier?.trim();
    if (!identifier) throw new BadRequestException('请先绑定云效组织 ID。');
    return identifier;
  }
}

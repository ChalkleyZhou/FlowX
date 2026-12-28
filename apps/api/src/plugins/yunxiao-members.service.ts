import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import YunxiaoClient, {
  ListProjectMembersRequest,
  ListWorkitemsRequest,
} from '@alicloud/devops20210625';
import { $OpenApiUtil } from '@alicloud/openapi-core';

export type YunxiaoProjectMember = {
  /** 云效项目成员接口的旧身份标识，历史映射仍可能使用该字段。 */
  identifier?: string | null;
  memberId: string | null;
  userId: string | null;
  aliyunAccountId: string | null;
  dingTalkId: string | null;
  displayName: string;
  displayRealName: string | null;
  stamp: string | null;
  roleName: string | null;
  roleId: string | null;
};

export type YunxiaoBugWorkItem = {
  identifier: string;
  categoryIdentifier: string | null;
  serialNumber: string | null;
  subject: string;
  document: string | null;
  status: string | null;
  logicalStatus: string | null;
  spaceIdentifier: string | null;
  gmtCreate: number | null;
  gmtModified: number | null;
  sourceUrl: string;
  flowxStatus: 'OPEN' | 'CONFIRMED' | 'REPRODUCING' | 'FIXING' | 'FIXED' | 'VERIFIED' | 'CLOSED' | 'WONT_FIX';
  priority: string | null;
  severity: string | null;
  assignedToIdentifier: string | null;
  participantIdentifiers: string[];
  verifierIdentifier: string | null;
};

export type YunxiaoBugQueryResult = {
  items: YunxiaoBugWorkItem[];
  fetchedCount: number;
  eligibleCount: number;
  excludedByTimeCount: number;
  excludedByStatusCount: number;
  missingCreatedAtCount: number;
  descriptionCount: number;
  descriptionSampleLengths: number[];
};

export type YunxiaoWorkItemAttachment = {
  id: string;
  fileId: string;
  fileName: string;
  size: number;
  url: string | null;
};

@Injectable()
export class YunxiaoMembersService {
  private readonly logger = new Logger(YunxiaoMembersService.name);

  constructor(private readonly configService: ConfigService) {}

  isConfigured() {
    return Boolean(this.getPersonalAccessToken() || this.hasAccessKeyCredentials());
  }

  async getOrganizationMember(organizationId: string, userId: string) {
    const token = this.getPersonalAccessToken();
    if (!token) throw new BadRequestException({ code: 'YUNXIAO_MEMBER_LOOKUP_UNSUPPORTED', message: '按 userId 查询云效组织身份需要配置 YUNXIAO_PERSONAL_ACCESS_TOKEN。' });
    const body = await this.fetchJson(new URL(`/oapi/v1/platform/organizations/${encodeURIComponent(organizationId)}/members:readByUser?userId=${encodeURIComponent(userId)}`, this.getApiEndpoint()), token);
    const record = this.asRecord(body);
    const member = this.asRecord(record?.data) ?? record;
    if (!member || this.pickString(member.userId) !== userId) throw new NotFoundException('未找到指定的云效组织成员。');
    const normalized = this.normalizeMembers([member])[0];
    if (!normalized) throw new NotFoundException('未找到指定的云效组织成员。');
    const memberId = this.pickString(member.id, member.memberId);
    if (!memberId) return normalized;
    const bindsBody = await this.fetchJson(new URL(`/oapi/v1/platform/organizations/${encodeURIComponent(organizationId)}/members/${encodeURIComponent(memberId)}/binds`, this.getApiEndpoint()), token);
    const bindsRecord = this.asRecord(bindsBody);
    const bindsData = this.asRecord(bindsRecord?.data);
    const binds = Array.isArray(bindsRecord?.binds) ? bindsRecord.binds : Array.isArray(bindsData?.binds) ? bindsData.binds : [];
    const account = binds.map(bind => this.asRecord(bind)).find(bind => bind?.bindType === 'aliyunAccount');
    return { ...normalized, memberId, aliyunAccountId: this.pickString(account?.bindId) };
  }

  async listProjectMembers(organizationId: string, projectId: string) {
    const personalAccessToken = this.getPersonalAccessToken();
    if (personalAccessToken) {
      this.logger.log(JSON.stringify({
        event: 'YUNXIAO_PROJECT_MEMBERS_LOOKUP',
        organizationId,
        projectId,
        authMode: 'personal_token',
      }));
      return this.listProjectMembersWithPersonalAccessToken(
        organizationId,
        projectId,
        personalAccessToken,
      );
    }

    const accessKeyId = this.configService.get<string>('YUNXIAO_ACCESS_KEY_ID')?.trim();
    const accessKeySecret = this.configService.get<string>('YUNXIAO_ACCESS_KEY_SECRET')?.trim();
    if (!accessKeyId || !accessKeySecret) {
      throw new Error('Yunxiao API credentials are not configured.');
    }

    const client = new YunxiaoClient(new $OpenApiUtil.Config({
      accessKeyId,
      accessKeySecret,
      regionId: this.configService.get<string>('YUNXIAO_REGION_ID')?.trim() || 'cn-hangzhou',
      endpoint: this.configService.get<string>('YUNXIAO_API_ENDPOINT')?.trim() || undefined,
    }));
    const response = await client.listProjectMembers(
      organizationId,
      projectId,
      new ListProjectMembersRequest({ targetType: 'Space' }),
    );
    const body = response.body;
    this.logger.log(JSON.stringify({
      event: 'YUNXIAO_PROJECT_MEMBERS_SDK_RESPONSE',
      organizationId,
      projectId,
      success: body?.success ?? null,
      memberCount: body?.members?.length ?? 0,
      sample: (body?.members ?? []).slice(0, 10).map((member) => this.summarizeMember(member)),
    }));
    if (!body?.success) {
      throw new Error('Yunxiao project member API request failed.');
    }

    return this.normalizeMembers(body.members ?? []);
  }

  async listProjectBugs(organizationId: string, projectId: string, createdAfter?: string): Promise<YunxiaoBugWorkItem[]> {
    const result = await this.listProjectBugsWithDiagnostics(organizationId, projectId, createdAfter);
    return result.items;
  }

  async listWorkItemAttachments(organizationId: string, workItemId: string): Promise<YunxiaoWorkItemAttachment[]> {
    const token = this.getPersonalAccessToken();
    if (!token) return [];
    const url = new URL(`/oapi/v1/projex/organizations/${encodeURIComponent(organizationId)}/workitems/${encodeURIComponent(workItemId)}/attachments`, this.getApiEndpoint());
    const response = await fetch(url, { headers: { accept: 'application/json', 'x-yunxiao-token': token } });
    const body = this.parseJsonPayload(await response.text());
    if (!response.ok) throw new Error(`Yunxiao attachment list request failed (${response.status}).`);
    const items = Array.isArray(body) ? body : [];
    return items.map((value) => {
      const item = this.asRecord(value);
      const id = this.pickString(item?.id, item?.fileId);
      if (!item || !id) return null;
      return { id, fileId: this.pickString(item.fileId, item.id) ?? id, fileName: this.pickString(item.fileName, item.name) ?? id, size: typeof item.size === 'number' ? item.size : 0, url: this.pickString(item.url) };
    }).filter((item): item is YunxiaoWorkItemAttachment => item !== null);
  }

  async downloadWorkItemAttachment(organizationId: string, workItemId: string, attachment: YunxiaoWorkItemAttachment) {
    const token = this.getPersonalAccessToken();
    if (!token) throw new Error('Yunxiao Personal Token is required for attachment download.');
    const url = attachment.url ?? new URL(`/oapi/v1/projex/organizations/${encodeURIComponent(organizationId)}/workitems/${encodeURIComponent(workItemId)}/files/${encodeURIComponent(attachment.fileId)}`, this.getApiEndpoint()).toString();
    const response = await fetch(url, { headers: { accept: '*/*', 'x-yunxiao-token': token } });
    if (!response.ok) throw new Error(`Yunxiao attachment download failed (${response.status}).`);
    return Buffer.from(await response.arrayBuffer());
  }

  async listProjectBugsWithDiagnostics(organizationId: string, projectId: string, createdAfter?: string): Promise<YunxiaoBugQueryResult> {
    const personalAccessToken = this.getPersonalAccessToken();
    const bugs = this.hasAccessKeyCredentials()
      ? await this.listWorkitemsWithAccessKey(organizationId, projectId)
      : personalAccessToken
        ? await this.listWorkitemsWithPersonalAccessToken(organizationId, projectId, personalAccessToken)
        : await this.listWorkitemsWithAccessKey(organizationId, projectId);
    const createdAfterTimestamp = createdAfter ? Date.parse(`${createdAfter}T00:00:00.000Z`) : null;
    const statusEligibleBugs = bugs.filter((bug) => {
      const category = bug.categoryIdentifier?.trim().toLocaleLowerCase();
      const logicalStatus = bug.logicalStatus?.trim().toLocaleLowerCase() ?? '';
      const status = bug.status?.trim().toLocaleLowerCase() ?? '';
      return (!category || category === 'bug' || category === 'defect' || category === '缺陷'
        || !['req', 'requirement', 'issue', 'task', '需求', '问题', '任务'].includes(category))
        && !logicalStatus.includes('archiv')
        && !logicalStatus.includes('归档')
        && !status.includes('closed')
        && !status.includes('close')
        && !status.includes('关闭')
        && !status.includes('归档');
    });
    const dateEligibleBugs = statusEligibleBugs.filter((bug) => createdAfterTimestamp === null
      || (bug.gmtCreate !== null && bug.gmtCreate >= createdAfterTimestamp));
    const openBugs = await this.enrichWorkItemDescriptions(organizationId, dateEligibleBugs);
    const result = {
      items: openBugs,
      fetchedCount: bugs.length,
      eligibleCount: openBugs.length,
      excludedByTimeCount: statusEligibleBugs.length - openBugs.length,
      excludedByStatusCount: bugs.length - statusEligibleBugs.length,
      missingCreatedAtCount: statusEligibleBugs.filter((bug) => bug.gmtCreate === null).length,
      descriptionCount: openBugs.filter((bug) => Boolean(bug.document?.trim())).length,
      descriptionSampleLengths: openBugs.slice(0, 10).map((bug) => bug.document?.length ?? 0),
    } satisfies YunxiaoBugQueryResult;
    this.logger.log(JSON.stringify({
      event: 'YUNXIAO_PROJECT_BUGS_FILTERED',
      organizationId,
      projectId,
      fetchedCount: bugs.length,
      openCount: openBugs.length,
      excludedByTimeCount: result.excludedByTimeCount,
      excludedByStatusCount: result.excludedByStatusCount,
      missingCreatedAtCount: result.missingCreatedAtCount,
      createdAfter: createdAfter ?? null,
    }));
    return result;
  }

  private async enrichWorkItemDescriptions(organizationId: string, bugs: YunxiaoBugWorkItem[]) {
    const token = this.getPersonalAccessToken();
    if (!token || !bugs.some((bug) => !bug.document?.trim())) return bugs;
    const enriched = [...bugs];
    for (let offset = 0; offset < enriched.length; offset += 5) {
      const batch = enriched.slice(offset, offset + 5);
      await Promise.all(batch.map(async (bug) => {
        if (bug.document?.trim()) return;
        try {
          const url = new URL(`/oapi/v1/projex/organizations/${encodeURIComponent(organizationId)}/workitems/${encodeURIComponent(bug.identifier)}`, this.getApiEndpoint());
          const response = await fetch(url, { headers: { accept: 'application/json', 'x-yunxiao-token': token } });
          if (!response.ok) return;
          const body = this.parseJsonPayload(await response.text());
          const record = this.asRecord(body);
          const data = this.asRecord(record?.data);
          const detail = data ?? record;
          const description = this.pickText(detail?.description, detail?.document, detail?.content, detail?.richText);
          if (description) bug.document = description;
        } catch {
          // 详情接口失败时保留列表结果，不能阻塞整个导入。
        }
      }));
    }
    this.logger.log(JSON.stringify({ event: 'YUNXIAO_PROJECT_BUGS_DESCRIPTION_ENRICHED', organizationId, requestedCount: bugs.length, enrichedCount: enriched.filter((bug) => Boolean(bug.document?.trim())).length }));
    return enriched;
  }

  private async listWorkitemsWithAccessKey(organizationId: string, projectId: string) {
    const accessKeyId = this.configService.get<string>('YUNXIAO_ACCESS_KEY_ID')?.trim();
    const accessKeySecret = this.configService.get<string>('YUNXIAO_ACCESS_KEY_SECRET')?.trim();
    if (!accessKeyId || !accessKeySecret) {
      throw new Error('Yunxiao API credentials are not configured.');
    }
    const client = new YunxiaoClient(new $OpenApiUtil.Config({
      accessKeyId,
      accessKeySecret,
      regionId: this.configService.get<string>('YUNXIAO_REGION_ID')?.trim() || 'cn-hangzhou',
      endpoint: this.configService.get<string>('YUNXIAO_API_ENDPOINT')?.trim() || undefined,
    }));
    const result: YunxiaoBugWorkItem[] = [];
    let nextToken: string | undefined;
    do {
      const response = await client.listWorkitems(organizationId, new ListWorkitemsRequest({
        category: 'Bug',
        spaceIdentifier: projectId,
        spaceType: 'Project',
        searchType: 'LIST',
        maxResults: '100',
        nextToken,
      }));
      if (!response.body?.success) {
        throw new Error('Yunxiao work item API request failed.');
      }
      result.push(...this.normalizeWorkitems(response.body.workitems ?? [], projectId));
      nextToken = response.body.nextToken || undefined;
    } while (nextToken);
    return result;
  }

  private async listWorkitemsWithPersonalAccessToken(
    organizationId: string,
    projectId: string,
    personalAccessToken: string,
  ) {
    const result: YunxiaoBugWorkItem[] = [];
    const perPage = 200;
    for (let page = 1; page <= 50; page += 1) {
      const url = new URL(
        `/oapi/v1/projex/organizations/${encodeURIComponent(organizationId)}/workitems:search`,
        this.getApiEndpoint(),
      );
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'x-yunxiao-token': personalAccessToken,
        },
        body: JSON.stringify({
          category: 'Bug',
          orderBy: 'gmtCreate',
          page,
          perPage,
          sort: 'desc',
          spaceId: projectId,
          spaceType: 'Project',
        }),
      });
      let body: unknown = null;
      let responseText = '';
      try {
        if (typeof response.text === 'function') {
          responseText = await response.text();
          body = this.parseJsonPayload(responseText);
        } else {
          body = await response.json();
        }
      } catch {
        body = null;
      }
      const contentType = response.headers?.get?.('content-type')?.toLocaleLowerCase() ?? '';
      if (contentType.includes('text/html') || /^\s*<!doctype html/i.test(responseText)) {
        throw new Error('Yunxiao work item search API returned an HTML portal page. Check the Personal Token and Yunxiao API endpoint.');
      }
      const record = this.asRecord(body);
      const data = this.asRecord(record?.data);
      const rawItems = this.extractWorkitems(body, record, data);
      this.logger.log(JSON.stringify({
        event: 'YUNXIAO_PROJECT_BUGS_HTTP_RESPONSE',
        organizationId,
        projectId,
        path: url.pathname,
        status: response.status,
        payloadKeys: record ? Object.keys(record) : Array.isArray(body) ? ['array'] : [],
        dataKeys: data ? Object.keys(data) : [],
        rawItemCount: rawItems.length,
        responseBodyEmpty: !responseText && !body,
        responseBodyLength: responseText.length,
        responseContentType: contentType || null,
        responseBodyPreview: responseText ? responseText.trim().slice(0, 180).replace(/\s+/g, ' ') : null,
        sampleItemKeys: rawItems.slice(0, 3).map((item) => item && typeof item === 'object' ? Object.keys(item as Record<string, unknown>) : []),
        sampleDescriptionLengths: rawItems.slice(0, 3).map((item) => item && typeof item === 'object' ? (this.pickText((item as Record<string, unknown>).description, (item as Record<string, unknown>).document)?.length ?? 0) : 0),
      }));
      if (!response.ok) {
        throw new Error(`Yunxiao work item search API request failed (${response.status}).`);
      }
      result.push(...this.normalizeWorkitems(rawItems, projectId));
      if (rawItems.length < perPage) break;
    }
    return result;
  }

  private extractWorkitems(body: unknown, record: Record<string, unknown> | null, data: Record<string, unknown> | null) {
    if (Array.isArray(body)) return body;
    if (Array.isArray(record?.workitems)) return record.workitems;
    if (Array.isArray(record?.workItems)) return record.workItems;
    if (Array.isArray(record?.items)) return record.items;
    if (Array.isArray(record?.list)) return record.list;
    if (Array.isArray(data?.workitems)) return data.workitems;
    if (Array.isArray(data?.workItems)) return data.workItems;
    if (Array.isArray(data?.items)) return data.items;
    if (Array.isArray(data?.list)) return data.list;
    if (Array.isArray(record?.data)) return record.data;
    return [];
  }

  private parseJsonPayload(value: string): unknown {
    const normalized = value.replace(/^\uFEFF/, '').trim();
    if (!normalized) return null;
    const candidates = [
      normalized,
      normalized.replace(/^\)\]\}',?\s*/, ''),
    ];
    for (const candidate of candidates) {
      try {
        return JSON.parse(candidate) as unknown;
      } catch {
        // Try the next known response wrapper.
      }
    }
    const firstObject = normalized.indexOf('{');
    const lastObject = normalized.lastIndexOf('}');
    if (firstObject >= 0 && lastObject > firstObject) {
      try {
        return JSON.parse(normalized.slice(firstObject, lastObject + 1)) as unknown;
      } catch {
        return null;
      }
    }
    return null;
  }

  private normalizeWorkitems(items: unknown[], fallbackProjectId: string): YunxiaoBugWorkItem[] {
    return items.map((value) => {
      const item = this.asRecord(value);
      const identifier = this.pickString(item?.identifier, item?.id);
      if (!item || !identifier) return null;
      const projectId = this.pickString(item.spaceIdentifier) ?? fallbackProjectId;
      const status = this.asRecord(item.status);
      const category = this.asRecord(item.category);
      const assignedTo = this.asRecord(item.assignedTo);
      const verifier = this.asRecord(item.verifier);
      const participants = Array.isArray(item.participants) ? item.participants : [];
      const statusText = this.pickString(item.status, item.statusName, item.statusIdentifier, status?.displayName, status?.name, status?.identifier) ?? '';
      const priority = this.pickString(item.priority, this.pickCustomField(item.customFieldValues, ['priority', '优先级']));
      const severity = this.pickString(item.severity, this.pickCustomField(item.customFieldValues, ['severity', '严重级别', '严重程度']));
      return {
        identifier,
        categoryIdentifier: this.pickString(item.categoryIdentifier, item.category, category?.identifier, category?.name),
        serialNumber: this.pickStringOrNumber(item.serialNumber),
        subject: this.pickString(item.subject, item.title) ?? identifier,
        document: this.pickText(item.document, item.description, item.content, item.richText, this.pickCustomField(item.customFieldValues, ['description', '描述'])),
        status: statusText || null,
        logicalStatus: this.pickString(item.logicalStatus, status?.logicalStatus),
        spaceIdentifier: projectId || null,
        gmtCreate: this.parseTimestamp(item.gmtCreate),
        gmtModified: this.parseTimestamp(item.gmtModified),
        sourceUrl: this.resolveWorkItemUrl(projectId, identifier),
        flowxStatus: this.mapFlowxStatus(statusText),
        priority: this.mapPriority(priority),
        severity: this.mapSeverity(severity),
        assignedToIdentifier: this.pickString(assignedTo?.id, assignedTo?.identifier, item.assignedTo),
        participantIdentifiers: participants.map((value) => this.asRecord(value)).map((person) => this.pickString(person?.id, person?.identifier)).filter((value): value is string => Boolean(value)),
        verifierIdentifier: this.pickString(verifier?.id, verifier?.identifier, item.verifier),
      } satisfies YunxiaoBugWorkItem;
    }).filter((item): item is YunxiaoBugWorkItem => item !== null);
  }

  private pickCustomField(value: unknown, names: string[]) {
    if (!Array.isArray(value)) return null;
    const wanted = names.map((name) => name.toLocaleLowerCase());
    for (const entry of value) {
      const field = this.asRecord(entry);
      const fieldName = this.pickString(field?.fieldName, field?.fieldId)?.toLocaleLowerCase();
      if (!fieldName || !wanted.some((name) => fieldName.includes(name))) continue;
      const values = Array.isArray(field?.values) ? field.values : [];
      const first = this.asRecord(values[0]);
      return this.pickString(first?.displayValue, first?.value, field?.value);
    }
    return null;
  }

  private pickText(...values: unknown[]): string | null {
    for (const value of values) {
      if (typeof value === 'string' && value.trim()) {
        const text = value.trim();
        if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) {
          try {
            const parsed = JSON.parse(text) as unknown;
            const nested = this.pickText(parsed);
            if (nested) return nested;
          } catch {
            // Keep the original rich text when it is not JSON.
          }
        }
        return /<\/?[a-z][^>]*>/i.test(text) ? this.richTextToPlainText(text) : text;
      }
      if (Array.isArray(value)) {
        const text = value.map((item) => this.pickText(item)).filter(Boolean).join('\n').trim();
        if (text) return text;
      }
      const record = this.asRecord(value);
      if (record) {
        const text = this.pickText(record.htmlValue, record.content, record.html, record.text, record.value, record.description, record.body, record.children, record.blocks);
        if (text) return text;
      }
    }
    return null;
  }

  private richTextToPlainText(value: string) {
    return value
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<\/(p|div|li|article|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  private mapFlowxStatus(value: string) {
    const text = value.toLocaleLowerCase();
    if (text.includes('待确认') || text.includes('待处理') || text.includes('todo')) return 'OPEN';
    if (text.includes('关闭') || text.includes('closed')) return 'CLOSED';
    if (text.includes('拒绝') || text.includes('无需修复') || text.includes('暂不修复') || text.includes('wont')) return 'WONT_FIX';
    if (text.includes('验证') || text.includes('verify')) return 'VERIFIED';
    if (text.includes('已修复') || text.includes('修复完成') || text.includes('完成') || text.includes('解决') || text.includes('fixed') || text.includes('resolved')) return 'FIXED';
    if (text.includes('复现中') || text.includes('reproducing')) return 'REPRODUCING';
    if (text.includes('修复') || text.includes('处理中') || text.includes('进行中') || text.includes('fixing') || text.includes('progress')) return 'FIXING';
    if (text.includes('确认') || text.includes('confirmed')) return 'CONFIRMED';
    return 'OPEN';
  }

  private mapPriority(value: string | null) {
    const text = value?.toLocaleLowerCase() ?? '';
    if (text.includes('紧急') || text.includes('最高') || text.includes('critical') || text === 'p0') return 'URGENT';
    if (text.includes('高') || text === 'p1' || text.includes('high')) return 'HIGH';
    if (text.includes('低') || text === 'p3' || text.includes('low')) return 'LOW';
    return value ? 'MEDIUM' : null;
  }

  private mapSeverity(value: string | null) {
    const text = value?.toLocaleLowerCase() ?? '';
    if (text.includes('致命') || text.includes('阻塞') || text.includes('critical') || text.includes('blocker')) return 'CRITICAL';
    if (text.includes('严重') || text.includes('高') || text.includes('major') || text.includes('high')) return 'HIGH';
    if (text.includes('轻微') || text.includes('低') || text.includes('minor') || text.includes('low')) return 'LOW';
    return value ? 'MEDIUM' : null;
  }

  private resolveWorkItemUrl(projectId: string, workItemId: string) {
    if (!projectId) return `https://devops.aliyun.com/projex/workitem/${encodeURIComponent(workItemId)}`;
    return `https://devops.aliyun.com/projex/project/${encodeURIComponent(projectId)}/bug#openWorkitemIdentifier=${encodeURIComponent(workItemId)}`;
  }

  private async listProjectMembersWithPersonalAccessToken(
    organizationId: string,
    projectId: string,
    personalAccessToken: string,
  ) {
    const endpoint = this.getApiEndpoint();
    const url = new URL(
      `/oapi/v1/projex/organizations/${encodeURIComponent(organizationId)}/projects/${encodeURIComponent(projectId)}/members`,
      endpoint,
    );

    const response = await fetch(url, {
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${personalAccessToken}`,
        'x-yunxiao-token': personalAccessToken,
      },
    });
    let responseBody: unknown = null;
    try {
      responseBody = await response.json();
    } catch {
      responseBody = null;
    }
    this.logger.log(JSON.stringify({
      event: 'YUNXIAO_PROJECT_MEMBERS_HTTP_RESPONSE',
      organizationId,
      projectId,
      path: url.pathname,
      status: response.status,
      ok: response.ok,
      response: this.summarizePayload(responseBody),
    }));
    if (!response.ok) {
      throw new Error(`Yunxiao project member API request failed (${response.status}).`);
    }

    const body = this.asRecord(responseBody);
    const data = this.asRecord(body?.data);
    const members = Array.isArray(responseBody)
      ? responseBody
      : Array.isArray(body?.members)
        ? body.members
        : Array.isArray(body?.data)
          ? body.data
          : Array.isArray(data?.members)
            ? data.members
            : [];
    const normalizedMembers = this.normalizeMembers(members);
    this.logger.log(JSON.stringify({
      event: 'YUNXIAO_PROJECT_MEMBERS_NORMALIZED',
      organizationId,
      projectId,
      rawMemberCount: members.length,
      normalizedMemberCount: normalizedMembers.length,
      members: normalizedMembers.slice(0, 50).map((member) => this.summarizeMember(member)),
    }));
    return Promise.all(
      normalizedMembers.map((member) => this.enrichMemberIdentity(
        organizationId,
        member,
        personalAccessToken,
      )),
    );
  }

  private async enrichMemberIdentity(
    organizationId: string,
    member: YunxiaoProjectMember,
    personalAccessToken: string,
  ) {
    if (!member.userId) {
      return member;
    }

    try {
      const organizationMember = await this.fetchJson(
        new URL(
          `/oapi/v1/platform/organizations/${encodeURIComponent(organizationId)}/members:readByUser?userId=${encodeURIComponent(member.userId)}`,
          this.getApiEndpoint(),
        ),
        personalAccessToken,
      );
      const organizationMemberRecord = this.asRecord(organizationMember);
      const organizationMemberData = this.asRecord(organizationMemberRecord?.data);
      const memberId = this.pickString(
        organizationMemberRecord?.id,
        organizationMemberRecord?.memberId,
        organizationMemberData?.id,
        organizationMemberData?.memberId,
      );
      if (!memberId) {
        return member;
      }

      const bindInfo = await this.fetchJson(
        new URL(
          `/oapi/v1/platform/organizations/${encodeURIComponent(organizationId)}/members/${encodeURIComponent(memberId)}/binds`,
          this.getApiEndpoint(),
        ),
        personalAccessToken,
      );
      const bindInfoRecord = this.asRecord(bindInfo);
      const bindInfoData = this.asRecord(bindInfoRecord?.data);
      const binds = bindInfoRecord && Array.isArray(bindInfoRecord.binds)
        ? bindInfoRecord.binds
        : bindInfoData && Array.isArray(bindInfoData.binds)
          ? bindInfoData.binds
          : [];
      const aliyunAccountBind = binds
        .map((bind) => this.asRecord(bind))
        .find((bind) => bind?.bindType === 'aliyunAccount');

      return {
        ...member,
        memberId,
        aliyunAccountId: this.pickString(aliyunAccountBind?.bindId),
      };
    } catch (error) {
      this.logger.warn(JSON.stringify({
        event: 'YUNXIAO_MEMBER_IDENTITY_ENRICH_FAILED',
        organizationId,
        userId: member.userId,
        reason: error instanceof Error ? error.message : 'unknown',
      }));
      return member;
    }
  }

  private async fetchJson(url: URL, personalAccessToken: string) {
    const response = await fetch(url, {
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${personalAccessToken}`,
        'x-yunxiao-token': personalAccessToken,
      },
    });
    let body: unknown = null;
    try {
      body = await response.json() as unknown;
    } catch {
      body = null;
    }
    this.logger.log(JSON.stringify({
      event: 'YUNXIAO_IDENTITY_HTTP_RESPONSE',
      path: url.pathname,
      status: response.status,
      ok: response.ok,
      response: this.summarizePayload(body),
    }));
    if (!response.ok) {
      throw new Error(`Yunxiao identity API request failed (${response.status}).`);
    }
    return body;
  }

  private normalizeMembers(members: unknown[]): YunxiaoProjectMember[] {
    return members
      .map((value): YunxiaoProjectMember | null => {
        const member = this.asRecord(value);
        if (!member || member.stamp === 'UserGroup') {
          return null;
        }
        return {
          identifier: this.pickString(member.identifier, member.userId),
          memberId: null,
          userId: this.pickString(member.userId, member.identifier),
          aliyunAccountId: null,
          dingTalkId: this.pickString(member.dingTalkId),
          displayName: this.pickString(
            member.userName,
            member.displayName,
            member.displayRealName,
            member.realName,
            member.nickName,
            member.account,
            member.userId,
          ) ?? '未知云效用户',
          displayRealName: this.pickString(member.displayRealName, member.realName),
          stamp: this.pickString(member.stamp),
          roleName: this.pickString(member.roleName),
          roleId: this.pickString(member.roleId),
        };
      })
      .filter((member): member is YunxiaoProjectMember =>
        member !== null && Boolean(member.userId));
  }

  private getPersonalAccessToken() {
    return this.configService.get<string>('YUNXIAO_PERSONAL_ACCESS_TOKEN')?.trim() || null;
  }

  private hasAccessKeyCredentials() {
    return Boolean(
      this.configService.get<string>('YUNXIAO_ACCESS_KEY_ID')?.trim()
      && this.configService.get<string>('YUNXIAO_ACCESS_KEY_SECRET')?.trim(),
    );
  }

  private getApiEndpoint() {
    const configuredEndpoint = this.configService.get<string>('YUNXIAO_API_ENDPOINT')?.trim();
    if (configuredEndpoint) {
      return /^https?:\/\//i.test(configuredEndpoint)
        ? configuredEndpoint
        : `https://${configuredEndpoint}`;
    }
    return 'https://openapi-rdc.aliyuncs.com';
  }

  private asRecord(value: unknown) {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  }

  private pickString(...values: unknown[]) {
    for (const value of values) {
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
    }
    return null;
  }

  private pickStringOrNumber(value: unknown) {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return this.pickString(value);
  }

  private parseTimestamp(value: unknown) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value !== 'string' || !value.trim()) return null;
    const normalized = value.trim();
    if (/^\d+$/.test(normalized)) {
      const timestamp = Number(normalized);
      return Number.isFinite(timestamp) ? timestamp : null;
    }
    const timestamp = Date.parse(normalized);
    return Number.isNaN(timestamp) ? null : timestamp;
  }

  private summarizeMember(value: unknown) {
    const member = this.asRecord(value);
    if (!member) return null;
    return {
      keys: Object.keys(member),
      identifier: this.pickString(member.identifier),
      userId: this.pickString(member.userId),
      id: this.pickString(member.id),
      memberId: this.pickString(member.memberId),
      displayName: this.pickString(member.userName, member.displayName, member.displayRealName, member.realName),
      stamp: this.pickString(member.stamp),
    };
  }

  private summarizePayload(value: unknown) {
    if (Array.isArray(value)) {
      return { type: 'array', length: value.length, sample: value.slice(0, 3).map((item) => this.summarizeMember(item)) };
    }
    const record = this.asRecord(value);
    if (!record) return value;
    const data = this.asRecord(record.data);
    const dataMembers = data && Array.isArray(data.members) ? data.members : null;
    return {
      keys: Object.keys(record),
      success: typeof record.success === 'boolean' ? record.success : null,
      errorCode: this.pickString(record.errorCode, record.code),
      errorMessage: this.pickString(record.errorMsg, record.message),
      dataKeys: data ? Object.keys(data) : null,
      memberCount: Array.isArray(record.members) ? record.members.length : null,
      dataMemberCount: dataMembers?.length ?? null,
      sample: Array.isArray(record.members)
        ? record.members.slice(0, 3).map((item) => this.summarizeMember(item))
        : Array.isArray(record.data)
          ? record.data.slice(0, 3).map((item) => this.summarizeMember(item))
          : this.summarizeMember(record.data) ?? this.summarizeMember(record),
    };
  }
}

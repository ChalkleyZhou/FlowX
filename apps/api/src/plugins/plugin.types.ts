import type { PaginationQuery } from '../common/pagination';
export interface BuiltInPluginUpdateOptions {
  yunxiaoOrganizationIdentifier?: string | null;
}

export interface YunxiaoMemberMappingInput {
  yunxiaoMemberId?: string | null;
  yunxiaoUserId?: string | null;
  aliyunAccountId?: string | null;
  yunxiaoUserIdentifier?: string | null;
  yunxiaoDisplayName?: string;
  flowxUserId: string | null;
}

export interface YunxiaoBugImportInput {
  yunxiaoProjectId: string;
  projectId: string;
  versionId: string;
  createdAfter?: string;
}

export interface BuiltInPlugin {
  id: string;
  name: string;
  getStatus(organizationId: string): Promise<unknown>;
  updateStatus(
    organizationId: string,
    actingUserId: string,
    enabled: boolean,
    options?: BuiltInPluginUpdateOptions,
  ): Promise<unknown>;
  getUnmatchedRecipients(organizationId: string, query?: PaginationQuery & { q?: string }): Promise<unknown>;
  clearUnmatchedRecipients(organizationId: string, actingUserId: string): Promise<unknown>;
  getProjectMembers(organizationId: string, projectId: string): Promise<unknown>;
  setMemberMapping(
    organizationId: string,
    actingUserId: string,
    input: YunxiaoMemberMappingInput,
  ): Promise<unknown>;
  importBugs(
    organizationId: string,
    actingUserId: string,
    input: YunxiaoBugImportInput,
  ): Promise<unknown>;
}

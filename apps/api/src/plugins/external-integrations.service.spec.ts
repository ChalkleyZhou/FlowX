import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExternalIntegrationsService } from './external-integrations.service';

describe('ExternalIntegrationsService', () => {
  const findFirst = vi.fn();
  const findUnique = vi.fn();
  const create = vi.fn();
  const update = vi.fn();
  const mappingFindMany = vi.fn();
  const mappingUpsert = vi.fn();
  const mappingDeleteMany = vi.fn();
  const recipientDeleteMany = vi.fn();
  const recipientFindMany = vi.fn();
  const recipientCount = vi.fn();
  const organizationMemberFindMany = vi.fn();
  const listProjectMembers = vi.fn();
  const getOrganizationMember = vi.fn();
  const projectFindFirst = vi.fn();
  const projectVersionFindFirst = vi.fn();
  const workItemFindMany = vi.fn();
  const listProjectBugs = vi.fn();
  const createWorkItem = vi.fn();
  const updateWorkItem = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mappingFindMany.mockResolvedValue([]);
    mappingDeleteMany.mockResolvedValue({ count: 1 });
    recipientDeleteMany.mockResolvedValue({ count: 2 });
    projectFindFirst.mockResolvedValue({ id: 'project-1', workspaceId: 'workspace-1' });
    projectVersionFindFirst.mockResolvedValue({ id: 'version-1' });
    workItemFindMany.mockResolvedValue([]);
    createWorkItem.mockResolvedValue({ id: 'flowx-bug-1' });
  });

  function createService(secret = 'yunxiao-secret', personalAccessToken?: string) {
    return new ExternalIntegrationsService(
      {
        externalIntegration: { findFirst, create, update },
        userOrganization: { findUnique, findMany: organizationMemberFindMany },
        yunxiaoMemberMapping: {
          findMany: mappingFindMany,
          upsert: mappingUpsert,
          deleteMany: mappingDeleteMany,
        },
        yunxiaoWebhookRecipient: { deleteMany: recipientDeleteMany, findMany: recipientFindMany, count: recipientCount },
        project: { findFirst: projectFindFirst },
        projectVersion: { findFirst: projectVersionFindFirst },
        workItem: { findMany: workItemFindMany },
      } as never,
      {
        get: (key: string) => key === 'YUNXIAO_WEBHOOK_SECRET'
          ? secret
          : key === 'YUNXIAO_PERSONAL_ACCESS_TOKEN' ? personalAccessToken : undefined,
      } as never,
      { listProjectMembers, getOrganizationMember, listProjectBugs } as never,
      { create: createWorkItem, update: updateWorkItem } as never,
    );
  }

  it('没有数据库记录时沿用已配置 Secret 的兼容默认状态', async () => {
    findFirst.mockResolvedValue(null);

    await expect(createService().getYunxiaoStatus('org-1')).resolves.toEqual({
      provider: 'YUNXIAO',
      enabled: true,
      configured: true,
      openApiConfigured: false,
      webhookPath: '/api/yunxiao-webhooks',
      yunxiaoOrganizationIdentifier: null,
    });
  });

  it('管理员可以持久化停用状态', async () => {
    findUnique.mockResolvedValue({ role: 'admin' });
    findFirst.mockResolvedValue({ id: 'integration-1', enabled: true });
    update.mockResolvedValue({ enabled: false });

    await expect(createService().updateYunxiaoStatus('org-1', 'user-1', false)).resolves.toMatchObject({
      provider: 'YUNXIAO',
      enabled: false,
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'integration-1' },
      data: { enabled: false },
    });
  });

  it('子管理员可以持久化停用状态', async () => {
    findUnique.mockResolvedValue({ role: 'sub_admin' });
    findFirst.mockResolvedValue({ id: 'integration-1', enabled: true });
    update.mockResolvedValue({ enabled: false });

    await expect(createService().updateYunxiaoStatus('org-1', 'user-1', false)).resolves.toMatchObject({
      provider: 'YUNXIAO',
      enabled: false,
    });
  });

  it('非管理员不能切换云效开关', async () => {
    findUnique.mockResolvedValue({ role: 'member' });

    await expect(createService().updateYunxiaoStatus('org-1', 'user-1', false)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('没有配置 Secret 时报告未配置', async () => {
    findFirst.mockResolvedValue({ enabled: false });

    await expect(createService('').getYunxiaoStatus('org-1')).resolves.toMatchObject({
      enabled: false,
      configured: false,
    });
  });

  it('只有个人 Token 时报告云效 API 已配置', async () => {
    findFirst.mockResolvedValue({ enabled: false });

    await expect(createService('yunxiao-secret', 'personal-token').getYunxiaoStatus('org-1'))
      .resolves.toMatchObject({ openApiConfigured: true });
  });

  it('没有配置 Secret 时不能启用云效', async () => {
    await expect(createService('').updateYunxiaoStatus('org-1', 'user-1', true)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('管理员可以保存云效组织绑定', async () => {
    findUnique.mockResolvedValue({ role: 'admin' });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({
      enabled: true,
      yunxiaoOrganizationIdentifier: 'yunxiao-org-1',
    });

    await expect(
      createService().updateYunxiaoStatus(
        'org-1',
        'user-1',
        true,
        { yunxiaoOrganizationIdentifier: 'yunxiao-org-1' },
      ),
    ).resolves.toMatchObject({
      enabled: true,
      yunxiaoOrganizationIdentifier: 'yunxiao-org-1',
    });
    expect(create).toHaveBeenCalledWith({
      data: {
        organizationId: 'org-1',
        provider: 'YUNXIAO',
        enabled: true,
        yunxiaoOrganizationIdentifier: 'yunxiao-org-1',
      },
    });
  });

  it('云效组织已被其他 FlowX 组织绑定时返回冲突', async () => {
    findUnique.mockResolvedValue({ role: 'admin' });
    findFirst.mockResolvedValue(null);
    create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('duplicate', {
      code: 'P2002',
      clientVersion: '6.19.2',
    }));

    await expect(
      createService().updateYunxiaoStatus(
        'org-2',
        'user-1',
        false,
        { yunxiaoOrganizationIdentifier: 'yunxiao-org-1' },
      ),
    ).rejects.toMatchObject({
      status: 409,
      message: 'This Yunxiao organization is already bound to another FlowX organization.',
    });
  });

  it('加载全部云效项目成员并复用已有身份映射', async () => {
    findFirst.mockResolvedValue({ yunxiaoOrganizationIdentifier: 'yunxiao-org-1' });
    listProjectMembers.mockResolvedValue([{
      memberId: 'yunxiao-member-1',
      identifier: 'legacy-member-identifier',
      userId: 'yunxiao-user-1',
      aliyunAccountId: 'aliyun-account-1',
      dingTalkId: null,
      displayName: '云效张三',
      displayRealName: null,
      stamp: null,
      roleName: '项目成员',
      roleId: 'member',
    }]);
    mappingFindMany.mockResolvedValue([
      {
        yunxiaoMemberId: null,
        yunxiaoUserId: null,
        aliyunAccountId: null,
        yunxiaoUserIdentifier: 'legacy-member-identifier',
        flowxUserId: 'flowx-user-1',
        flowxUser: { displayName: '张三', account: 'zhangsan' },
      },
    ]);
    organizationMemberFindMany.mockResolvedValue([
      { user: { id: 'flowx-user-1', displayName: '张三', account: 'zhangsan', email: null } },
    ]);

    await expect(createService().listYunxiaoProjectMembers('org-1', 'project-1'))
      .resolves.toMatchObject({
        projectId: 'project-1',
        yunxiaoOrganizationIdentifier: 'yunxiao-org-1',
        members: [{
          memberId: 'yunxiao-member-1',
          identifier: 'legacy-member-identifier',
          userId: 'yunxiao-user-1',
          aliyunAccountId: 'aliyun-account-1',
          flowxUserId: 'flowx-user-1',
          flowxUserDisplayName: '张三',
        }],
        identityScope: 'project',
      });
    expect(listProjectMembers).toHaveBeenCalledWith('yunxiao-org-1', 'project-1');
    expect(getOrganizationMember).not.toHaveBeenCalled();
    expect(mappingFindMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', yunxiaoOrganizationIdentifier: 'yunxiao-org-1' },
      select: {
        yunxiaoMemberId: true,
        yunxiaoUserId: true,
        aliyunAccountId: true,
        yunxiaoUserIdentifier: true,
        flowxUserId: true,
        flowxUser: { select: { displayName: true, account: true } },
      },
    });
  });

  it('拒绝没有项目 ID 的成员查询', async () => {
    await expect(createService().listYunxiaoProjectMembers('org-1', '')).rejects.toBeInstanceOf(BadRequestException);
    expect(listProjectMembers).not.toHaveBeenCalled();
  });

  it('管理员可以保存和解除云效成员映射', async () => {
    findUnique
      .mockResolvedValueOnce({ role: 'admin' })
      .mockResolvedValueOnce({ user: { id: 'flowx-user-1', status: 'ACTIVE' } });
    findFirst.mockResolvedValue({ yunxiaoOrganizationIdentifier: 'yunxiao-org-1' });
    mappingUpsert.mockResolvedValue({
      yunxiaoUserIdentifier: 'yunxiao-user-1',
      yunxiaoDisplayName: '云效张三',
      flowxUserId: 'flowx-user-1',
    });

    await expect(createService().setYunxiaoMemberMapping(
      'org-1',
      'admin-1',
      {
        yunxiaoMemberId: 'yunxiao-member-1',
        yunxiaoUserId: 'yunxiao-user-1',
        aliyunAccountId: 'aliyun-account-1',
        yunxiaoDisplayName: '云效张三',
        flowxUserId: 'flowx-user-1',
      },
    )).resolves.toMatchObject({ flowxUserId: 'flowx-user-1' });
    expect(mappingUpsert).toHaveBeenCalled();

    findUnique.mockResolvedValueOnce({ role: 'admin' });
    await expect(createService().setYunxiaoMemberMapping(
      'org-1',
      'admin-1',
      {
        yunxiaoMemberId: 'yunxiao-member-1',
        yunxiaoUserId: 'yunxiao-user-1',
        aliyunAccountId: 'aliyun-account-1',
        yunxiaoDisplayName: '云效张三',
        flowxUserId: null,
      },
    )).resolves.toEqual({ mapped: false });
    expect(mappingDeleteMany).toHaveBeenCalled();
  });

  it('管理员可以清空当前组织的未匹配人员记录', async () => {
    findUnique.mockResolvedValue({ role: 'admin' });

    await expect(createService().clearYunxiaoUnmatchedRecipients('org-1', 'admin-1'))
      .resolves.toEqual({ deletedCount: 2 });
    expect(recipientDeleteMany).toHaveBeenCalledWith({
      where: {
        organizationId: 'org-1',
        status: { not: 'MATCHED' },
      },
    });
  });

  it('非管理员不能清空未匹配人员记录', async () => {
    findUnique.mockResolvedValue({ role: 'member' });

    await expect(createService().clearYunxiaoUnmatchedRecipients('org-1', 'user-1'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(recipientDeleteMany).not.toHaveBeenCalled();
  });
  it('未匹配投递人员记录在DB分页并保留完整命中数量', async () => {
    recipientFindMany.mockResolvedValue([{ id: 'recipient-21' }]); recipientCount.mockResolvedValue(41);
    const result = await createService().listYunxiaoUnmatchedRecipients('org-1', { page: 2, pageSize: 20, q: '测试人' } as never);
    expect(result).toMatchObject({ items: [{ id: 'recipient-21' }], total: 41, page: 2, pageSize: 20, totalPages: 3 });
    expect(recipientFindMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 20, take: 20, where: expect.objectContaining({ organizationId: 'org-1', OR: expect.any(Array) }) }));
  });

  it('管理员导入云效 Bug 时复用工作项创建并按来源幂等跳过', async () => {
    findUnique.mockResolvedValue({ role: 'admin' });
    findFirst.mockResolvedValue({ yunxiaoOrganizationIdentifier: 'yunxiao-org-1' });
    mappingFindMany.mockResolvedValue([{ yunxiaoMemberId: 'cloud-qa', flowxUserId: 'qa-1' }]);
    listProjectBugs.mockResolvedValue([
      { identifier: 'bug-1', verifierIdentifier: 'cloud-qa', subject: '开放缺陷', document: '复现步骤', serialNumber: 'BUG-1', sourceUrl: 'https://example/bug-1' },
      { identifier: 'bug-2', verifierIdentifier: 'cloud-qa', subject: '第二个缺陷', document: null, serialNumber: null, sourceUrl: 'https://example/bug-2' },
      { identifier: 'bug-3', verifierIdentifier: 'unmapped', subject: '未匹配' },
    ]);
    workItemFindMany.mockResolvedValue([{ id: 'existing', sourceId: 'bug-2' }, { id: 'unmapped', sourceId: 'bug-3' }]);

    await expect(createService().importYunxiaoBugs('org-1', 'admin-1', {
      yunxiaoProjectId: 'space-1', projectId: 'project-1', versionId: 'version-1',
    })).resolves.toMatchObject({ fetchedCount: 3, importedCount: 1, skippedCount: 2 });
    await vi.waitFor(() => expect(updateWorkItem).toHaveBeenCalledTimes(2));
    expect(updateWorkItem).toHaveBeenCalledWith('existing', expect.objectContaining({ verifierUserId: 'qa-1' }), expect.anything());
    expect(updateWorkItem.mock.calls[1][1]).not.toHaveProperty('verifierUserId');
    expect(listProjectBugs).toHaveBeenCalledWith('yunxiao-org-1', 'space-1', '2026-10-01');
    expect(createWorkItem).toHaveBeenCalledWith(
      'project-1',
      'version-1',
      expect.objectContaining({ kind: 'BUG', verifierUserId: 'qa-1', title: '开放缺陷', sourceProvider: 'yunxiao', sourceId: 'bug-1' }),
      expect.objectContaining({ organization: { id: 'org-1' } }),
    );
  });

});

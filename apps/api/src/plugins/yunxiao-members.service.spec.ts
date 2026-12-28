import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { YunxiaoMembersService } from './yunxiao-members.service';

describe('YunxiaoMembersService', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function createService(values: Record<string, string | undefined>) {
    return new YunxiaoMembersService({
      get: (key: string) => values[key],
    } as ConfigService);
  }

  it('明确userId只读取单个组织成员与绑定，不能调用项目全员端点', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ data: { id: 'member-1', userId: 'user-1', userName: '张三' } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ binds: [{ bindType: 'aliyunAccount', bindId: 'aliyun-1' }] }) });
    const result = await createService({ YUNXIAO_PERSONAL_ACCESS_TOKEN: 'token' }).getOrganizationMember('org-1', 'user-1');
    expect(result).toMatchObject({ identifier: 'user-1', memberId: 'member-1', userId: 'user-1', displayName: '张三', aliyunAccountId: 'aliyun-1' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('members:readByUser?userId=user-1');
    expect(fetchMock.mock.calls.some(call => String(call[0]).includes('/projects/'))).toBe(false);
  });

  it('使用个人 Token 通过标准 OpenAPI 查询项目成员', async () => {
    fetchMock
      .mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        members: [
          {
            userId: 'yunxiao-user-1',
            identifier: 'legacy-member-identifier',
            userName: '张三',
            roleName: '项目成员',
            roleId: 'member',
          },
          {
            identifier: 'group-1',
            displayName: '项目组',
            stamp: 'UserGroup',
          },
        ],
      }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'yunxiao-member-1', userId: 'yunxiao-user-1' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          memberId: 'yunxiao-member-1',
          userId: 'yunxiao-user-1',
          binds: [{ bindType: 'aliyunAccount', bindId: 'aliyun-account-1' }],
        }),
      });
    const service = createService({
      YUNXIAO_PERSONAL_ACCESS_TOKEN: 'personal-token',
      YUNXIAO_REGION_ID: 'cn-hangzhou',
    });

    await expect(service.listProjectMembers('org-1', 'project-1')).resolves.toEqual([
      {
            identifier: 'legacy-member-identifier',
        memberId: 'yunxiao-member-1',
        userId: 'yunxiao-user-1',
        aliyunAccountId: 'aliyun-account-1',
        dingTalkId: null,
        displayName: '张三',
        displayRealName: null,
        stamp: null,
        roleName: '项目成员',
        roleId: 'member',
      },
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const [url, options] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe(
      'https://openapi-rdc.aliyuncs.com/oapi/v1/projex/organizations/org-1/projects/project-1/members',
    );
    expect(options).toEqual({
      headers: {
        accept: 'application/json',
        authorization: 'Bearer personal-token',
        'x-yunxiao-token': 'personal-token',
      },
    });
    expect((fetchMock.mock.calls[1] as [URL, RequestInit])[0].toString()).toBe(
      'https://openapi-rdc.aliyuncs.com/oapi/v1/platform/organizations/org-1/members:readByUser?userId=yunxiao-user-1',
    );
    expect((fetchMock.mock.calls[2] as [URL, RequestInit])[0].toString()).toBe(
      'https://openapi-rdc.aliyuncs.com/oapi/v1/platform/organizations/org-1/members/yunxiao-member-1/binds',
    );
  });

  it('个人 Token 和 AccessKey 同时配置时优先使用个人 Token', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, members: [] }),
    });
    const service = createService({
      YUNXIAO_PERSONAL_ACCESS_TOKEN: 'personal-token',
      YUNXIAO_ACCESS_KEY_ID: 'access-key-id',
      YUNXIAO_ACCESS_KEY_SECRET: 'access-key-secret',
    });

    expect(service.isConfigured()).toBe(true);
    await service.listProjectMembers('org-1', 'project-1');

    const [, options] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(options.headers).toEqual({
      accept: 'application/json',
      authorization: 'Bearer personal-token',
      'x-yunxiao-token': 'personal-token',
    });
  });

  it('个人 Token 请求失败时返回不泄露 Token 的通用错误', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ success: false, errorMsg: 'NoPermission' }),
    });
    const service = createService({
      YUNXIAO_PERSONAL_ACCESS_TOKEN: 'personal-token',
    });

    await expect(service.listProjectMembers('org-1', 'project-1')).rejects.toThrow(
      'Yunxiao project member API request failed (403).',
    );
  });

  it('查询项目 Bug 时排除已归档和已关闭记录，并保留来源链接', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        workitems: [
          { identifier: 'bug-open', categoryIdentifier: 'Bug', logicalStatus: 'NORMAL', status: '处理中', subject: '开放缺陷', document: '<p>复现步骤</p>', serialNumber: 'BUG-1', spaceIdentifier: 'space-1' },
          { identifier: 'bug-closed', categoryIdentifier: 'Bug', logicalStatus: 'NORMAL', status: '已关闭', subject: '关闭缺陷', spaceIdentifier: 'space-1' },
          { identifier: 'bug-archived', categoryIdentifier: 'Bug', logicalStatus: 'ARCHIVED', status: '处理中', subject: '归档缺陷', spaceIdentifier: 'space-1' },
        ],
      }),
    });

    await expect(createService({ YUNXIAO_PERSONAL_ACCESS_TOKEN: 'token' }).listProjectBugs('org-1', 'space-1')).resolves.toEqual([
      expect.objectContaining({
        identifier: 'bug-open',
        subject: '开放缺陷',
        document: '复现步骤',
        sourceUrl: 'https://devops.aliyun.com/projex/project/space-1/bug#openWorkitemIdentifier=bug-open',
      }),
    ]);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/oapi/v1/projex/organizations/org-1/workitems:search');
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toMatchObject({ category: 'Bug', spaceId: 'space-1' });
  });

  it('查询项目 Bug 时按创建时间起点过滤', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        workitems: [
          { identifier: 'bug-old', categoryIdentifier: 'Bug', status: '处理中', subject: '旧缺陷', gmtCreate: Date.parse('2026-09-30T12:00:00Z') },
          { identifier: 'bug-new', categoryIdentifier: 'Bug', status: '处理中', subject: '新缺陷', gmtCreate: Date.parse('2026-10-01T12:00:00Z') },
        ],
      }),
    });

    await expect(createService({ YUNXIAO_PERSONAL_ACCESS_TOKEN: 'token' }).listProjectBugs('org-1', 'space-1', '2026-10-01'))
      .resolves.toEqual([expect.objectContaining({ identifier: 'bug-new' })]);
  });

  it('兼容云效用字符串返回创建时间和工作项数组字段', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { items: [
        { identifier: 'bug-string-date', categoryIdentifier: 'Bug', status: '处理中', subject: '字符串时间', gmtCreate: '2026-10-02T00:00:00.000Z' },
      ] } }),
    });

    await expect(createService({ YUNXIAO_PERSONAL_ACCESS_TOKEN: 'token' }).listProjectBugs('org-1', 'space-1', '2026-10-01'))
      .resolves.toEqual([expect.objectContaining({ identifier: 'bug-string-date' })]);
  });

  it('兼容带 BOM 或 XSSI 前缀的 JSON 响应体', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () => `\uFEFF)]}',\n{"workitems":[{"identifier":"bug-prefixed","categoryIdentifier":"Bug","status":"处理中","subject":"前缀响应","gmtCreate":${Date.parse('2026-10-02T00:00:00.000Z')}}]}`,
    });

    await expect(createService({ YUNXIAO_PERSONAL_ACCESS_TOKEN: 'token' }).listProjectBugs('org-1', 'space-1', '2026-10-01'))
      .resolves.toEqual([expect.objectContaining({ identifier: 'bug-prefixed' })]);
  });

  it('将云效已修复状态映射为 FlowX FIXED', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ workitems: [{ identifier: 'bug-fixed', categoryIdentifier: 'Bug', status: '已修复', subject: '已修复缺陷' }] }),
    });

    await expect(createService({ YUNXIAO_PERSONAL_ACCESS_TOKEN: 'token' }).listProjectBugs('org-1', 'space-1'))
      .resolves.toEqual([expect.objectContaining({ identifier: 'bug-fixed', flowxStatus: 'FIXED' })]);
  });

  it('将云效待确认状态映射为 FlowX OPEN', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ workitems: [{ identifier: 'bug-pending-confirm', categoryIdentifier: 'Bug', status: '待确认', subject: '待确认缺陷' }] }) });
    await expect(createService({ YUNXIAO_PERSONAL_ACCESS_TOKEN: 'token' }).listProjectBugs('org-1', 'space-1'))
      .resolves.toEqual([expect.objectContaining({ identifier: 'bug-pending-confirm', flowxStatus: 'OPEN' })]);
  });

  it('将云效暂不修复状态映射为 FlowX WONT_FIX', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ workitems: [{ identifier: 'bug-wont-fix', categoryIdentifier: 'Bug', status: '暂不修复', subject: '暂不修复缺陷' }] }),
    });

    await expect(createService({ YUNXIAO_PERSONAL_ACCESS_TOKEN: 'token' }).listProjectBugs('org-1', 'space-1'))
      .resolves.toEqual([expect.objectContaining({ identifier: 'bug-wont-fix', flowxStatus: 'WONT_FIX' })]);
  });

  it('将云效复现中状态映射为 FlowX REPRODUCING', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ workitems: [{ identifier: 'bug-reproducing', categoryIdentifier: 'Bug', status: '复现中', subject: '复现中缺陷' }] }) });
    await expect(createService({ YUNXIAO_PERSONAL_ACCESS_TOKEN: 'token' }).listProjectBugs('org-1', 'space-1'))
      .resolves.toEqual([expect.objectContaining({ identifier: 'bug-reproducing', flowxStatus: 'REPRODUCING' })]);
  });

  it('从 htmlValue 读取云效富文本并转换为纯文本', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ workitems: [{ identifier: 'bug-html', categoryIdentifier: 'Bug', status: '待确认', subject: 'HTML缺陷', description: { htmlValue: '<article><p>实际结果</p><ol><li>列表项</li></ol></article>' } }] }) });
    await expect(createService({ YUNXIAO_PERSONAL_ACCESS_TOKEN: 'token' }).listProjectBugs('org-1', 'space-1'))
      .resolves.toEqual([expect.objectContaining({ identifier: 'bug-html', document: '实际结果\n• 列表项' })]);
  });

  it('云效工作项接口返回门户 HTML 时给出明确配置错误', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'text/html;charset=UTF-8' }),
      text: async () => '<!doctype html><html><body>Cloud portal</body></html>',
    });

    await expect(createService({ YUNXIAO_PERSONAL_ACCESS_TOKEN: 'token' }).listProjectBugs('org-1', 'space-1', '2026-10-01'))
      .rejects.toThrow('work item search API returned an HTML portal page');
  });
});

import { pageResult } from './test-utils/page-result';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, getFlowxApiBaseUrl, toApiUrl } from './api';

class LocalStorageMock {
  private readonly store = new Map<string, string>();

  clear() {
    this.store.clear();
  }

  getItem(key: string) {
    return this.store.get(key) ?? null;
  }

  removeItem(key: string) {
    this.store.delete(key);
  }

  setItem(key: string, value: string) {
    this.store.set(key, value);
  }
}

describe('api helpers', () => {
  it('缺陷导出透传列表筛选和排序，不携带分页参数', async () => {
    const payload = { items: [], total: 0 };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => payload });
    vi.stubGlobal('fetch', fetchMock);
    await expect(api.exportBugs({ projectId: 'p1', status: ['OPEN', 'FIXED'], labelIds: ['l1'], q: undefined, sortBy: 'title', sortOrder: 'asc' })).resolves.toEqual(payload);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toMatch(/\/bugs\/export$/);
    expect(Object.fromEntries(url.searchParams)).toEqual({ projectId: 'p1', status: 'OPEN,FIXED', labelIds: 'l1', sortBy: 'title', sortOrder: 'asc' });
  });

  it('删除项目使用项目级 DELETE 接口并编码项目 ID', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, projectId: 'project/1' }) });
    vi.stubGlobal('fetch', fetchMock);
    await api.deleteProject('project/1');
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/projects/project%2F1'), expect.objectContaining({ method: 'DELETE' }));
  });

  it('通用质量接口透传快照目标端、版本控制及报告替代关系', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => pageResult([]) });
    vi.stubGlobal('fetch', fetchMock);
    const mapping = { name: '初测', runType: 'INITIAL' as const, targets: [{ key: 'api', name: 'API', expectedRevisions: [] }], cases: [{ snapshotId: 'snapshot-1', targetKeys: ['api'] }] };
    await api.createLocalTestRun('request-1', mapping);
    await api.prepareTestRequest('request-1', { scopeRevision: 2 });
    await api.finishQualityRun('run-1', { revision: 4, reason: '保留失败结果结束' });
    const summary = { idempotencyKey: 'report-1', mode: 'FINAL' as const, runIds: ['run-1', 'run-2'], baseline: [{ workflowRepositoryId: 'repo-1', branch: 'main', headSha: 'abc' }], supersessions: [{ previousRunId: 'run-1', regressionRunId: 'run-2', testRunCaseIds: ['case-1'] }] };
    await api.createQualityRequestReport('request-1', summary);
    await api.controlQualityExecution('session-1', 'cancel', { reason: '停止' });
    await api.linkQualityCaseBug('run-1', 'case-1', 'bug-1');
    expect(fetchMock.mock.calls.map(call => [new URL(call[0]).pathname, call[1].method, JSON.parse(call[1].body)])).toEqual([
      ['/quality/test-requests/request-1/local-test-runs', 'POST', mapping],
      ['/quality/test-requests/request-1/prepare', 'POST', { scopeRevision: 2 }],
      ['/quality/test-runs/run-1/finish', 'POST', { revision: 4, reason: '保留失败结果结束' }],
      ['/quality/test-requests/request-1/reports', 'POST', summary],
      ['/execution-sessions/session-1/quality/cancel', 'POST', { reason: '停止' }],
      ['/quality/test-runs/run-1/cases/case-1/bug', 'POST', { bugId: 'bug-1' }],
    ]);
  });

  it.each([
    ['prototype', '巡逻防控_V1.3_地址与处置改造/01_巡逻防控任务.html'],
    ['Web%20端', 'pages/nested/100%2F +?#.html'],
  ])('设计页面标识通过查询参数传输，避免代理解码路径：%s %s', async (surfaceId, pageId) => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ exists: true, html: '<p>设计</p>' }) });
    vi.stubGlobal('fetch', fetchMock);
    await api.getWorkflowDesignArtifactPage('run-1', surfaceId, pageId);
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.pathname).toBe('/workflow-runs/run-1/design-artifacts/page');
    expect(Object.fromEntries(url.searchParams)).toEqual({ surfaceId, pageId });
  });

  it('需求变更查询携带当前流程，提交与重试使用需求下的正式接口', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ revision: 1, changes: [] }) });
    vi.stubGlobal('fetch', fetchMock);
    await api.getRequirementChanges('req-1', 'run-1');
    await api.createRequirementChange('req-1', { content: '导出增加 Excel 格式', mode: 'SUPPLEMENT', requestId: 'request-1', sourceWorkflowRunId: 'run-1' });
    await api.restartRequirementChange('req-1', 'change-1');
    expect(fetchMock.mock.calls[0][0]).toContain('/work-items/req-1/changes?page=1&pageSize=20&workflowRunId=run-1');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ content: '导出增加 Excel 格式', mode: 'SUPPLEMENT', requestId: 'request-1', sourceWorkflowRunId: 'run-1' });
    expect(fetchMock.mock.calls[2][0]).toContain('/work-items/req-1/changes/change-1/restart');
    expect(fetchMock.mock.calls[2][1].method).toBe('POST');
  });
  it('重新导入换包显式整体替换，正式变更通过 multipart 传递 ZIP 与 AI', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => pageResult([]) });
    vi.stubGlobal('fetch', fetchMock);
    const file = new File(['zip'], 'new.zip');
    await api.supplementPrototypeImport('import-1', 3, file, 'cursor', true);
    const retry = fetchMock.mock.calls[0][1].body as FormData;
    expect(retry.get('replace')).toBe('true'); expect(retry.get('revision')).toBe('3'); expect(retry.get('aiProvider')).toBe('cursor');
    await api.createPrototypeRequirementChange('req-1', { content: '更新原型', mode: 'RESTART', requestId: 'zip-request', sourceWorkflowRunId: 'old-run', aiProvider: 'cursor' }, file);
    expect(fetchMock.mock.calls[1][0]).toContain('/work-items/req-1/changes/prototype');
    const change = fetchMock.mock.calls[1][1].body as FormData;
    expect(change.get('file')).toBe(file); expect(change.get('mode')).toBe('RESTART'); expect(change.get('requestId')).toBe('zip-request'); expect(change.get('sourceWorkflowRunId')).toBe('old-run'); expect(change.get('aiProvider')).toBe('cursor');
  });
  it('passes the selected AI provider to review endpoints', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'run-1' }) });
    vi.stubGlobal('fetch', fetchMock);

    await api.runReview('run-1', 'codex');
    await api.reviseReview('run-1', '再检查边界情况', 'cursor');

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ aiProvider: 'codex' });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      feedback: '再检查边界情况', aiProvider: 'cursor',
    });
  });

  it('为执行列表和控制命令传递筛选、幂等键和认证信息', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => pageResult([]) });
    vi.stubGlobal('fetch', fetchMock);
    await api.listExecutionSessions({ projectId: 'p1', status: 'BLOCKED', take: 20,
      page: 2, view: 'attention', claimedByUserId: 'u1', search: '登录 改造' });
    expect(fetchMock.mock.calls[0][0]).toContain('projectId=p1');
    expect(fetchMock.mock.calls[0][0]).toContain('status=BLOCKED');
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ page: '2', take: '20',
      view: 'attention', claimedByUserId: 'u1', search: '登录 改造' });
    await api.requestExecutionCommand('s1', 'CANCEL', 'stable-key');
    expect(fetchMock.mock.calls[1][0]).toContain('/execution-sessions/s1/commands');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ commandType: 'CANCEL', idempotencyKey: 'stable-key' });
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal('localStorage', new LocalStorageMock());
  });

  it('builds localhost api urls by default in non-browser environments', () => {
    expect(toApiUrl('/work-items')).toBe('http://localhost:3000/work-items');
    expect(toApiUrl('workflow-runs')).toBe('http://localhost:3000/workflow-runs');
  });

  it('resolves relative VITE_API_BASE_URL against page origin for local daemons', () => {
    expect(getFlowxApiBaseUrl('/api', 'https://flowx.example.com')).toBe(
      'https://flowx.example.com/api',
    );
    expect(getFlowxApiBaseUrl('https://api.example.com/', 'https://ignored.example')).toBe(
      'https://api.example.com',
    );
    expect(getFlowxApiBaseUrl(undefined, 'https://flowx.example.com')).toBe(
      'https://flowx.example.com/api',
    );
    expect(getFlowxApiBaseUrl(undefined, undefined)).toBe('http://127.0.0.1:3000');
  });

  it('sends bearer token when local auth token exists', async () => {
    localStorage.setItem('flowx-auth-token', 'test-token');

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'workflow-1' }),
    });

    vi.stubGlobal('fetch', fetchMock);

    await api.getWorkflowRun('workflow-1');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:3000/workflow-runs/workflow-1');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      headers: {
        Authorization: 'Bearer test-token',
        'Content-Type': 'application/json',
      },
    });
  });

  it('surfaces parsed api error messages', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      text: async () => JSON.stringify({ message: ['first problem', 'second problem'] }),
    });

    vi.stubGlobal('fetch', fetchMock);

    await expect(api.getRequirements()).rejects.toThrow('first problem；second problem');
  });

  it('保留真实 HTTP 错误状态供页面区分访问失败原因', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ message: '没有访问权限' }), { status: 403 },
    )));
    await expect(api.getTestRequest('request-1')).rejects.toMatchObject({
      name: 'ApiError', message: '没有访问权限', status: 403,
    });
  });

  it('真实 Response 的报告 JSON null 和对象均按原契约解析', async () => {
    const report = { id: 'report-1', name: 'submission-report.html' };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('null', { headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(report))));
    await expect(api.getSubmissionReport('request-1')).resolves.toBeNull();
    await expect(api.getSubmissionReport('request-1')).resolves.toEqual(report);
  });

  it('正常 JSON 请求收到空响应时仍报解析错误，避免隐藏契约损坏', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('')));
    await expect(api.getTestRequest('request-1')).rejects.toBeInstanceOf(SyntaxError);
  });

  it('deduplicates concurrent identical get requests', async () => {
    const payload = pageResult([{ id: 'workspace-1' }]);
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({
              ok: true,
              json: async () => payload,
            });
          }, 0);
        }),
    );

    vi.stubGlobal('fetch', fetchMock);

    const [first, second, third] = await Promise.all([
      api.getWorkspaces(),
      api.getWorkspaces(),
      api.getWorkspaces(),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual(payload);
    expect(second).toEqual(payload);
    expect(third).toEqual(payload);
  });

  it('updates a workspace repository including its remote URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'repo-1' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.updateRepository('workspace-1', 'repo-1', {
      name: 'flowx-web',
      url: 'https://git.example.com/flowx-web.git',
      defaultBranch: 'main',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/workspaces/workspace-1/repositories/repo-1',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({
          name: 'flowx-web',
          url: 'https://git.example.com/flowx-web.git',
          defaultBranch: 'main',
        }),
      }),
    );
  });

  it('passes runType when listing workflow runs', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => pageResult([]),
    });

    vi.stubGlobal('fetch', fetchMock);

    await api.getWorkflowRuns({ runType: 'BUG_FIX' });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/workflow-runs?page=1&pageSize=20&runType=BUG_FIX',
      expect.any(Object),
    );
  });

  it('calls quality endpoints with scoped query parameters and payloads', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => pageResult([]),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.getTestCases({ workspaceId: 'workspace-1', projectId: 'project-1' });
    await api.createTestRequest({
      workspaceId: 'workspace-1',
      projectId: 'project-1',
      projectVersionId: 'version-1',
      title: '2.6.0 提测',
      workItemIds: ['requirement-1'],
      workflowRunIds: ['workflow-1'],
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://localhost:3000/quality/test-cases?page=1&pageSize=20&workspaceId=workspace-1&projectId=project-1',
      expect.any(Object),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://localhost:3000/quality/test-requests',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          workspaceId: 'workspace-1',
          projectId: 'project-1',
          projectVersionId: 'version-1',
          title: '2.6.0 提测',
          workItemIds: ['requirement-1'],
          workflowRunIds: ['workflow-1'],
        }),
      }),
    );
  });

  it('透传范围视图、恢复、版本和完整模块操作', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => url.includes('/modules') ? pageResult([]) : {},
    }));
    vi.stubGlobal('fetch', fetchMock);
    await api.getTestRequestScopeDraft('r', { view: 'selected', libraryId: 'l', moduleId: 'm', page: 2 });
    expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('view=selected&libraryId=l&moduleId=m');
    await api.updateTestRequestScopeDraft('r', { scopeRevision: 3, removedCandidateIds: [], restoredCandidateIds: ['c'] });
    expect(JSON.parse(fetchMock.mock.calls.at(-1)?.[1].body)).toEqual({ scopeRevision: 3, removedCandidateIds: [], restoredCandidateIds: ['c'] });
    await api.updateTestRequestScopeModule('r', { scopeRevision: 4, moduleId: 'm', included: true });
    expect(fetchMock.mock.calls.at(-1)).toEqual(['http://localhost:3000/quality/test-requests/r/scope-draft/module', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ scopeRevision: 4, moduleId: 'm', included: true }) })]);
    await api.addTestRequestScopeDraftCases('r', { scopeRevision: 5, selections: [{ caseId: 'c', reason: '补选', impactLevel: 'MEDIUM' }] });
    expect(JSON.parse(fetchMock.mock.calls.at(-1)?.[1].body).scopeRevision).toBe(5);
  });

  it('透传提测范围例外视图、模块摘要上下文和 AI 批量策略', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => url.includes('/modules') ? pageResult([]) : {},
    }));
    vi.stubGlobal('fetch', fetchMock);

    await api.getTestRequestScopeDraft('request-1', { view: 'exceptions', moduleId: 'module-1' });
    expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('view=exceptions&moduleId=module-1');

    await api.getTestCaseModules('library-1', { testRequestId: 'request-1', parentId: 'null' });
    expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('testRequestId=request-1');
    expect(fetchMock.mock.calls.at(-1)?.[0]).toContain('parentId=null');

    await api.updateTestRequestScopeModule('request-1', {
      scopeRevision: 4,
      moduleId: 'module-1',
      included: true,
      strategy: 'AI_RECOMMENDED',
    });
    expect(JSON.parse(fetchMock.mock.calls.at(-1)?.[1].body)).toEqual({
      scopeRevision: 4,
      moduleId: 'module-1',
      included: true,
      strategy: 'AI_RECOMMENDED',
    });
  });

  it('adds selected library cases to a test request scope draft', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    await api.addTestRequestScopeDraftCases('request-1', {
      selections: [
        { caseId: 'case-1', reason: '人工补充', impactLevel: 'MEDIUM' },
      ],
    });

    expect(fetchMock).toHaveBeenLastCalledWith(
      'http://localhost:3000/quality/test-requests/request-1/scope-draft/cases',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ selections: [{ caseId: 'case-1', reason: '人工补充', impactLevel: 'MEDIUM' }] }),
      }),
    );
  });

  it('paginates and deletes test cases through quality endpoints', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ items: [], total: 0, page: 2, pageSize: 20,totalPages:2 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.getTestCasesPage({
      workspaceId: 'workspace-1',
      projectId: 'project-1',
      libraryId: 'library-1',
      priority: 'P0',
      q: '登录',
      page: 2,
      pageSize: 20,
    });
    await api.deleteTestCase('case-1');

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://localhost:3000/quality/test-cases?page=2&pageSize=20&workspaceId=workspace-1&projectId=project-1&libraryId=library-1&priority=P0&q=%E7%99%BB%E5%BD%95',
      expect.any(Object),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://localhost:3000/quality/test-cases/case-1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('imports test cases into the selected library', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ imported: 1 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.importTestCases('library-1', [{
      externalId: 'CASE-1',
      title: '登录成功',
      priority: 'P0',
      steps: ['输入账号', '点击登录'],
      expected: '进入首页',
    }], true);

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/quality/case-libraries/library-1/cases/import',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          cases: [{
            externalId: 'CASE-1',
            title: '登录成功',
            priority: 'P0',
            steps: ['输入账号', '点击登录'],
            expected: '进入首页',
          }],
          autoCreateModules: true,
        }),
      }),
    );
  });

  it('manages modules and updates a test case through quality endpoints', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => pageResult([]),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.getTestCaseModules('library-1');
    await api.createTestCaseModule('library-1', { name: '登录', parentId: 'module-parent' });
    await api.updateTestCaseModule('module-1', { name: '账号登录', parentId: null });
    await api.deleteTestCaseModule('module-1');
    await api.updateTestCase('case-1', {
      libraryId: 'library-1',
      moduleId: 'module-1',
      externalId: 'LOGIN-002',
      title: '登录成功',
      priority: 'P1',
      precondition: null,
      steps: ['输入账号', '点击登录'],
      expected: '进入首页',
      tags: ['回归'],
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://localhost:3000/quality/case-libraries/library-1/modules?page=1&pageSize=20',
      expect.any(Object),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://localhost:3000/quality/case-libraries/library-1/modules',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: '登录', parentId: 'module-parent' }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      'http://localhost:3000/quality/test-case-modules/module-1',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ name: '账号登录', parentId: null }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      'http://localhost:3000/quality/test-case-modules/module-1',
      expect.objectContaining({ method: 'DELETE' }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      5,
      'http://localhost:3000/quality/test-cases/case-1',
      expect.objectContaining({ method: 'PATCH' }),
    );
  });

  it('starts an OpenDesign handoff through the generic Edge API', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ticket: 'ticket-1', loopbackPort: 3920 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.startOpenDesignHandoff('req-1', ['repo-1']);

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/edge/design-handoffs',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ workItemId: 'req-1', repositoryIds: ['repo-1'] }),
      }),
    );
  });

  it('retries an OpenDesign brainstorm handoff through the Edge API', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ticket: 'ticket-2', loopbackPort: 3920 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.retryOpenDesignBrainstormHandoff('workflow-1');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/edge/brainstorm-handoffs/workflow-1/retry',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('calls cursor credential endpoint for updates', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ provider: 'cursor', configured: true }),
    });

    vi.stubGlobal('fetch', fetchMock);

    await api.upsertCursorCredential({ apiKey: 'cursor-user-api-key' });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/auth/ai-credentials/cursor',
      expect.objectContaining({
        method: 'PUT',
      }),
    );
  });

  it('calls codex credential endpoint for updates', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ provider: 'codex', configured: true }),
    });

    vi.stubGlobal('fetch', fetchMock);

    await api.upsertCodexCredential({ apiKey: 'openai-user-api-key' });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/auth/ai-credentials/codex',
      expect.objectContaining({
        method: 'PUT',
      }),
    );
  });

  it('calls github git credential endpoint for updates', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ provider: 'github', configured: true }),
    });

    vi.stubGlobal('fetch', fetchMock);

    await api.upsertGithubCredential({ accessToken: 'ghp_test_token' });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/auth/git-credentials/github',
      expect.objectContaining({
        method: 'PUT',
      }),
    );
  });

  it('calls briefing endpoints with expected methods and payloads', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => pageResult([]),
    });

    vi.stubGlobal('fetch', fetchMock);

    await api.getBriefingSources({ workspaceId: 'workspace-1' });
    await api.resolveBriefingRepositoryBinding({
      workspaceId: 'workspace-1',
      repositoryId: 'repo-1',
    });
    await api.createBriefingSource({
      workspaceId: 'workspace-1',
      repositoryId: 'repo-1',
    });
    await api.updateBriefingSource('source-1', { isActive: false });
    await api.deleteBriefingSource('source-1');
    await api.listBriefingFeeds('project-1');
    await api.createBriefingFeed('project-1', { name: '前端' });
    await api.updateBriefingFeed('feed-1', { enabled: true, dailyHour: 9 });
    await api.getProjectBriefings('project-1');
    await api.generateBriefingFeed('feed-1', { date: '2026-06-03' });
    await api.getBriefing('briefing-1');
    await api.sendBriefing('briefing-1');
    await api.getDeliveryTargets({ workspaceId: 'workspace-1' });
    await api.createDeliveryTarget({
      projectId: 'project-1',
      type: 'EMAIL',
      name: 'Team',
      emailAddress: 'team@example.com',
    });
    await api.updateDeliveryTarget('target-1', { isActive: false });
    await api.deleteDeliveryTarget('target-1');

    expect(fetchMock.mock.calls.map((call) => [call[0], call[1]?.method ?? 'GET'])).toEqual([
      ['http://localhost:3000/briefing-sources?page=1&pageSize=20&workspaceId=workspace-1', 'GET'],
      [
        'http://localhost:3000/briefing-sources/repository-binding?workspaceId=workspace-1&repositoryId=repo-1',
        'GET',
      ],
      ['http://localhost:3000/briefing-sources', 'POST'],
      ['http://localhost:3000/briefing-sources/source-1', 'PATCH'],
      ['http://localhost:3000/briefing-sources/source-1', 'DELETE'],
      ['http://localhost:3000/projects/project-1/briefing-feeds?page=1&pageSize=20', 'GET'],
      ['http://localhost:3000/projects/project-1/briefing-feeds', 'POST'],
      ['http://localhost:3000/briefing-feeds/feed-1', 'PATCH'],
      ['http://localhost:3000/projects/project-1/briefings?page=1&pageSize=20', 'GET'],
      ['http://localhost:3000/briefing-feeds/feed-1/generate', 'POST'],
      ['http://localhost:3000/briefings/briefing-1', 'GET'],
      ['http://localhost:3000/briefings/briefing-1/send', 'POST'],
      ['http://localhost:3000/delivery-targets?page=1&pageSize=20&workspaceId=workspace-1', 'GET'],
      ['http://localhost:3000/delivery-targets', 'POST'],
      ['http://localhost:3000/delivery-targets/target-1', 'PATCH'],
      ['http://localhost:3000/delivery-targets/target-1', 'DELETE'],
    ]);
  });

  it('submits local completion to the original execution session', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 's1', status: 'COMPLETED' }) });
    vi.stubGlobal('fetch', fetchMock);
    const report = { pushed: true, repositories: [{ workflowRepositoryId: 'r1', headSha: 'abc', changedFiles: ['a.ts'] }] };
    await api.completeExecutionSession('s1', report);
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/execution-sessions/s1/complete', expect.objectContaining({ method: 'POST', body: JSON.stringify(report) }));
  });

  it('gets execution session by id', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: 'session-1',
        status: 'RUNNING',
        sourceTool: 'cursor',
        traceId: 'trace-1',
        lastHeartbeatAt: '2026-07-23T08:00:00.000Z',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.getExecutionSession('session-1');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/execution-sessions/session-1',
      expect.any(Object),
    );
  });

  it('lists session evidence', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => pageResult([]),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.listExecutionSessionEvidence('session-1');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/execution-sessions/session-1/evidence?page=1&pageSize=20',
      expect.any(Object),
    );
  });

  it('lists session events', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => pageResult([]),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.listExecutionSessionEvents('session-1', {page:2,pageSize:25});

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/execution-sessions/session-1/events?page=2&pageSize=25',
      expect.any(Object),
    );
  });

  it('读取实质进展时传递事件视图和数量', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => pageResult([]) });
    vi.stubGlobal('fetch', fetchMock);
    await api.listExecutionSessionEvents('session-1', {view:'progress',page:1,pageSize:20});
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/execution-sessions/session-1/events?page=1&pageSize=20&view=progress', expect.any(Object));
  });

  it('calls code review feed endpoints with expected methods and payloads', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => pageResult([]),
    });

    vi.stubGlobal('fetch', fetchMock);

    await api.listCodeReviewFeeds('project-1');
    await api.createCodeReviewFeed('project-1', { name: '后端' });
    await api.updateCodeReviewFeed('feed-1', { repositoryIds: ['repo-1'] });
    await api.deleteCodeReviewFeed('feed-1');
    await api.generateCodeReviewFeed('feed-1', { date: '2026-06-03' });

    expect(fetchMock.mock.calls.map((call) => [call[0], call[1]?.method ?? 'GET'])).toEqual([
      ['http://localhost:3000/projects/project-1/code-review-feeds?page=1&pageSize=20', 'GET'],
      ['http://localhost:3000/projects/project-1/code-review-feeds', 'POST'],
      ['http://localhost:3000/code-review-feeds/feed-1', 'PATCH'],
      ['http://localhost:3000/code-review-feeds/feed-1', 'DELETE'],
      ['http://localhost:3000/code-review-feeds/feed-1/generate', 'POST'],
    ]);
  });
  it('协同读取使用纯 GET，显式交接传递确认和原因', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ sessions: [] }) });
    vi.stubGlobal('fetch', fetchMock);
    await api.getWorkflowCollaboration('run-1');
    await api.releaseWorkflowLocalTask('run-1', { executionSessionId: 'session-1', confirmedStopped: true, reason: '原设备已停止' });
    expect(fetchMock.mock.calls.map(([url, options]) => [url, options.method ?? 'GET'])).toEqual([
      ['http://localhost:3000/workflow-runs/run-1/collaboration', 'GET'],
      ['http://localhost:3000/workflow-runs/run-1/local-task/release', 'POST'],
    ]);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ executionSessionId: 'session-1', confirmedStopped: true, reason: '原设备已停止' });
  });

});

describe('原型包导入 API', () => {
  it('multipart 上传保留认证并交给浏览器设置 boundary', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'import-1' }) });
    vi.stubGlobal('fetch', fetchMock);
    localStorage.setItem('flowx-auth-token', 'test-token');
    await api.createPrototypeImport({ projectId: 'project-1', title: '快捷标题', versionId: 'ver-current', goal: '管理事项', aiProvider: 'codex' }, new File(['zip'], 'prototype.zip'));
    const options = fetchMock.mock.calls[0][1];
    expect(options.body).toBeInstanceOf(FormData);
    expect(options.body.get('projectId')).toBe('project-1');
    expect(options.body.get('title')).toBe('快捷标题');
    expect(options.body.get('versionId')).toBe('ver-current');
    expect(options.body.get('file').name).toBe('prototype.zip');
    const headers = new Headers(options.headers);
    expect(headers.get('Authorization')).toBe('Bearer test-token');
    expect(headers.has('Content-Type')).toBe(false);
  });
});

describe('记录列表分页边界', () => {
  beforeEach(() => { vi.stubGlobal('localStorage', new LocalStorageMock()); });
  it('需求翻页和组合筛选完整透传，返回分页元数据并声明新契约', async () => {
    const payload = { items: [], total: 41, page: 2, pageSize: 20, totalPages: 3 };
    const send = vi.fn().mockResolvedValue({ ok: true, json: async () => payload });
    vi.stubGlobal('fetch', send);
    const result = await api.getRequirements({ page: 2, pageSize: 20, projectId: 'project-1', priority: 'HIGH' });
    expect(result).toEqual(payload);
    const [url, init] = send.mock.calls[0];
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({ page: '2', pageSize: '20', projectId: 'project-1', priority: 'HIGH', kind: 'REQUIREMENT' });
    expect(new Headers(init.headers).get('X-FlowX-List-Contract')).toBe('pagination-v1');
  });
  it('默认列表请求也显式限量，旧服务端的数组响应明确提示升级', async () => {
    const send = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
    vi.stubGlobal('fetch', send);
    await expect(api.getProjects()).rejects.toThrow('分页');
    expect(Object.fromEntries(new URL(send.mock.calls[0][0]).searchParams)).toEqual({ page: '1', pageSize: '20' });
  });
});

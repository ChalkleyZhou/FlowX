import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeActiveDesignSession } from './active-design-session.js';
import { PACKAGE_VERSION } from './config.js';
import { writeCredentials } from './credentials.js';
import { createLocalMcpServer, runLocalMcp } from './mcp.js';
import { readWorkflowBinding, writeWorkflowBinding } from './workflow-binding.js';
import { Outbox } from './outbox.js';

const homes: string[] = [];
const originalEnv = {
  FLOWX_API_TOKEN: process.env.FLOWX_API_TOKEN,
  FLOWX_API_BASE_URL: process.env.FLOWX_API_BASE_URL,
};

const output = {
  spec: {
    goal: '支持本地 Spec & Plan',
    scope: ['本地回传'],
    nonGoals: [],
    acceptanceCriteria: ['进入人工确认'],
    constraints: [],
  },
  plan: {
    approach: '复用本地 MCP',
    touchpoints: ['workflow'],
    sequence: ['上传', '提交'],
    risks: [],
    verification: ['MCP test'],
  },
};

function testPage<T>(items: T[], page = 1, pageSize = 20) { return { items, total: items.length, page, pageSize, totalPages: 1 }; }

function makeHome() {
  const home = mkdtempSync(join(tmpdir(), 'flowx-local-mcp-'));
  homes.push(home);
  return home;
}

async function connectClient(homeDir: string) {
  const server = createLocalMcpServer({ homeDir });
  const client = new Client({ name: 'flowx-local-test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server };
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
  if (originalEnv.FLOWX_API_TOKEN === undefined) {
    delete process.env.FLOWX_API_TOKEN;
  } else {
    process.env.FLOWX_API_TOKEN = originalEnv.FLOWX_API_TOKEN;
  }
  if (originalEnv.FLOWX_API_BASE_URL === undefined) {
    delete process.env.FLOWX_API_BASE_URL;
  } else {
    process.env.FLOWX_API_BASE_URL = originalEnv.FLOWX_API_BASE_URL;
  }
});

describe('flowx-local MCP server', () => {
  it('目标已删除时返回不可重试错误，且不把产物放入 Outbox', async () => {
    const homeDir = makeHome();
    const specPath = join(homeDir, 'spec.md');
    writeFileSync(specPath, '# Spec\n');
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    await writeWorkflowBinding({ workflowRunId: 'gone', stage: 'spec-plan', executionSessionId: 'gone-session' }, homeDir);
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => new Response(JSON.stringify({
      code: String(input).includes('/workflow-runs/') ? 'WORKFLOW_RUN_NOT_FOUND' : 'EXECUTION_SESSION_NOT_FOUND',
      message: 'missing',
    }), { status: 404 })));
    const { client, server } = await connectClient(homeDir);
    try {
      for (const call of [
        { name: 'flowx_get_spec_plan_handoff', arguments: {} },
        { name: 'flowx_upload_artifact', arguments: { executionSessionId: 'gone-session', filePath: specPath, artifactType: 'SPEC_MARKDOWN' } },
      ]) {
        const result = await client.callTool(call);
        expect(result.isError).toBe(true);
        expect((result.content as Array<{ text: string }>)[0].text).toContain('不要重试');
      }
      expect(await new Outbox({ homeDir }).pendingCount()).toBe(0);
    } finally { await client.close(); await server.close(); }
  });

  it('真实 MCP 连接与工具调用触发检查，检查异常不破坏工具结果', async () => {
    const onActivity = vi.fn(() => { throw Error('update unavailable'); });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = await runLocalMcp({ homeDir: makeHome(), transport: serverTransport, onActivity });
    const client = new Client({ name: 'activity-test', version: '1.0.0' });
    try {
      await client.connect(clientTransport);
      await client.listTools();
      expect(onActivity).toHaveBeenCalledOnce();
      const result = await client.callTool({ name: 'flowx_get_active_design_session', arguments: {} });
      expect(result.isError).not.toBe(true);
      expect(onActivity).toHaveBeenCalledTimes(2);
    } finally { await client.close(); await server.close(); }
  });

  it('identifies as flowx-local and registers the user-facing tools', async () => {
    const { client, server } = await connectClient(makeHome());

    expect(client.getServerVersion()).toMatchObject({ name: 'flowx-local', version: PACKAGE_VERSION });
    const result = await client.listTools();
    expect(result.tools.map((tool) => tool.name)).toEqual([
      'flowx_list_organization_members',
      'flowx_list_project_labels',
      'flowx_list_version_work_items',
      'flowx_claim_execution_item',
      'flowx_complete_execution_item',
      'flowx_block_execution_item',
      'flowx_cancel_execution_item',
      'flowx_get_active_design_session',
      'flowx_bind_workflow',
      'flowx_get_design_handoff',
      'flowx_get_brainstorm_handoff',
      'flowx_get_spec_plan_handoff',
      'flowx_upload_artifact',
      'flowx_submit_spec_plan',
      'flowx_create_smoke_run',
      'flowx_list_smoke_tasks',
      'flowx_claim_smoke_task',
      'flowx_submit_smoke_report',
      'flowx_list_case_libraries',
      'flowx_list_case_modules',
      'flowx_list_test_cases',
      'flowx_create_test_case',
      'flowx_generate_test_design',
      'flowx_update_test_candidate',
      'flowx_update_test_smoke',
      'flowx_confirm_test_design',
      'flowx_finish_test_run',
      'flowx_link_test_bug',
      'flowx_test_requests',
      'flowx_create_test_run',
      'flowx_list_test_tasks',
      'flowx_claim_test_task',
      'flowx_report_test_progress',
      'flowx_submit_test_report',
      'flowx_control_test_execution',
      'flowx_create_test_design',
      'flowx_get_test_design',
      'flowx_update_test_selection',
      'flowx_add_test_candidates',
      'flowx_test_reports',
      'flowx_submit_design',
      'flowx_submit_brainstorm',
      'flowx_list_projects',
      'flowx_create_project_version',
      'flowx_create_work_item',
      'flowx_update_work_item',
      'flowx_delete_work_item',
      'flowx_submit_work_item_change',
      'flowx_retry_work_item_change',
      'flowx_submit_work_item_prototype_change',
      'flowx_start_workflow',
      'flowx_get_workflow_position',
      'flowx_list_tasks',
      'flowx_get_task_context',
      'flowx_collect_git_report',
      'flowx_execution_checkpoint',
      'flowx_ack_execution_command',
      'flowx_report_completion',
    ]);
    expect(result.tools.find((tool) => tool.name === 'flowx_list_projects')?.description).toContain(
      'only after the user explicitly asked',
    );
    expect(
      result.tools.find((tool) => tool.name === 'flowx_create_work_item')?.description,
    ).toContain('Never interpret ordinary code changes');

    await client.close();
    await server.close();
  });

  it('透传执行项完成证据、阻塞和取消请求', async () => {
    process.env.FLOWX_API_TOKEN = 'test-token';
    process.env.FLOWX_API_BASE_URL = 'https://flowx.example/api';
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : {} });
      return Response.json({ id: 'execution-item-1', status: 'COMPLETED' });
    });
    const { client, server } = await connectClient(makeHome());
    try {
      await client.callTool({ name: 'flowx_complete_execution_item', arguments: {
        executionItemId: 'execution-item-1', claimKey: 'claim-1',
        summary: '完成', evidence: { command: 'pnpm test', passed: true },
      } });
      await client.callTool({ name: 'flowx_block_execution_item', arguments: {
        executionItemId: 'execution-item-1', claimKey: 'claim-1', reason: '等待依赖',
      } });
      await client.callTool({ name: 'flowx_cancel_execution_item', arguments: {
        executionItemId: 'execution-item-1', reason: '取消',
      } });
      expect(calls).toEqual([
        expect.objectContaining({ url: 'https://flowx.example/api/execution-items/execution-item-1/complete', body: expect.objectContaining({ evidence: { command: 'pnpm test', passed: true } }) }),
        expect.objectContaining({ url: 'https://flowx.example/api/execution-items/execution-item-1/block', body: expect.objectContaining({ reason: '等待依赖' }) }),
        expect.objectContaining({ url: 'https://flowx.example/api/execution-items/execution-item-1/cancel', body: expect.objectContaining({ reason: '取消' }) }),
      ]);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('returns credentials + binding status when no short-lived session is active', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    delete process.env.FLOWX_API_BASE_URL;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    await writeWorkflowBinding(
      { workflowRunId: 'wr_bound', stage: 'design', requirementTitle: 'Bound req' },
      homeDir,
    );
    const { client, server } = await connectClient(homeDir);

    const result = await client.callTool({
      name: 'flowx_get_active_design_session',
      arguments: {},
    });

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(String((result.content as Array<{ text: string }>)[0].text))).toEqual({
      authKind: 'personal_api_token',
      hasCredentials: true,
      apiBaseUrl: 'https://flowx.example/api',
      binding: {
        workflowRunId: 'wr_bound',
        stage: 'design',
        requirementTitle: 'Bound req',
      },
      expiredActiveDesignIgnored: false,
      message: 'No short-lived active-design session; using credentials + binding.',
    });
    await client.close();
    await server.close();
  });

  it('ignores expired active-design and reports credentials status instead', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    delete process.env.FLOWX_API_BASE_URL;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    await writeActiveDesignSession(
      {
        workflowRunId: 'wr_old',
        executionSessionId: 'es_old',
        apiBaseUrl: 'https://flowx.example/api',
        accessToken: 'expired-token',
        accessTokenExpiresAt: '2020-01-01T00:00:00.000Z',
        stage: 'brainstorm',
      },
      homeDir,
    );
    const { client, server } = await connectClient(homeDir);

    const result = await client.callTool({
      name: 'flowx_get_active_design_session',
      arguments: {},
    });

    expect(result.isError).toBeUndefined();
    expect(JSON.parse(String((result.content as Array<{ text: string }>)[0].text))).toMatchObject({
      authKind: 'personal_api_token',
      hasCredentials: true,
      apiBaseUrl: 'https://flowx.example/api',
      expiredActiveDesignIgnored: true,
      message: expect.stringContaining('expired'),
    });

    await client.close();
    await server.close();
  });

  it('binds a workflow via flowx_bind_workflow', async () => {
    const homeDir = makeHome();
    const { client, server } = await connectClient(homeDir);

    const result = await client.callTool({
      name: 'flowx_bind_workflow',
      arguments: {
        workflowRunId: 'wr_2',
        stage: 'brainstorm',
        requirementTitle: 'Idea',
      },
    });

    expect(result.isError).toBeUndefined();
    const body = JSON.parse(String((result.content as Array<{ text: string }>)[0].text));
    expect(body.ok).toBe(true);
    expect(body.binding).toMatchObject({
      workflowRunId: 'wr_2',
      stage: 'brainstorm',
      requirementTitle: 'Idea',
    });
    expect(await readWorkflowBinding(homeDir)).toMatchObject({
      workflowRunId: 'wr_2',
      stage: 'brainstorm',
    });

    await client.close();
    await server.close();
  });

  it('uses workflow binding for handoff when no active-design session exists', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    await writeWorkflowBinding({ workflowRunId: 'workflow-bound', stage: 'design' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      expect(String(input)).toBe('https://flowx.example/api/workflow-runs/workflow-bound/design/local-handoff');
      return new Response(JSON.stringify({ workflowRunId: 'workflow-bound' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const handoff = await client.callTool({
      name: 'flowx_get_design_handoff',
      arguments: {},
    });
    expect(handoff.content).toEqual([{ type: 'text', text: '{\n  "workflowRunId": "workflow-bound"\n}' }]);

    await client.close();
    await server.close();
  });

  it('errors clearly when handoff has neither param nor binding', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const { client, server } = await connectClient(homeDir);

    const result = await client.callTool({
      name: 'flowx_get_brainstorm_handoff',
      arguments: {},
    });
    expect(result.isError).toBe(true);
    expect(String((result.content as Array<{ text: string }>)[0].text)).toMatch(
      /flowx_list_tasks.*flowx_bind_workflow/,
    );

    await client.close();
    await server.close();
  });

  it('uploads Spec Markdown and submits a local Spec & Plan report', async () => {
    const homeDir = makeHome();
    const specPath = join(homeDir, 'spec.md');
    writeFileSync(specPath, '# Spec\n');
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    await writeWorkflowBinding({ workflowRunId: 'workflow-spec', stage: 'spec-plan' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/workflow-runs/workflow-spec/spec-plan/local-handoff')) {
        return new Response(
          JSON.stringify({
            workflowRunId: 'workflow-spec',
            executionSessionId: 'session-spec',
            contextPackage: { sourceFingerprint: 'fingerprint-1' },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/execution-sessions/session-spec/artifact-uploads')) {
        expect(init?.method).toBe('POST');
        const body = JSON.parse(String(init?.body));
        expect(body).toMatchObject({
          artifactType: 'SPEC_MARKDOWN',
          name: 'spec.md',
          byteSize: 7,
        });
        expect(body.sha256).toMatch(/^[a-f0-9]{64}$/);
        return new Response(
          JSON.stringify({ artifact: { id: 'artifact-spec' }, upload: { path: '/artifacts/artifact-spec/content' } }),
          { status: 201 },
        );
      }
      if (url.endsWith('/artifacts/artifact-spec/content')) {
        expect(init?.method).toBe('PUT');
        expect(Buffer.from(init?.body as Uint8Array)).toEqual(Buffer.from('# Spec\n'));
        return new Response(JSON.stringify({ id: 'artifact-spec', status: 'AVAILABLE' }), {
          status: 200,
        });
      }
      if (url.endsWith('/execution-sessions/session-spec/spec-plan/complete')) {
        expect(init?.method).toBe('POST');
        const body = JSON.parse(String(init?.body));
        expect(body).toMatchObject({
          idempotencyKey: 'spec-plan-1',
          sourceFingerprint: 'fingerprint-1',
          artifactIds: ['artifact-spec', 'artifact-plan'],
        });
        return new Response(
          JSON.stringify({ workflowStatus: 'SPEC_PLAN_WAITING_CONFIRMATION' }),
          { status: 200 },
        );
      }
      throw new Error(`unexpected url: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const handoff = await client.callTool({ name: 'flowx_get_spec_plan_handoff', arguments: {} });
    expect(handoff.isError).toBeUndefined();
    expect(await readWorkflowBinding(homeDir)).toMatchObject({
      workflowRunId: 'workflow-spec',
      stage: 'spec-plan',
      executionSessionId: 'session-spec',
    });

    const uploaded = await client.callTool({
      name: 'flowx_upload_artifact',
      arguments: { filePath: specPath, artifactType: 'SPEC_MARKDOWN', mimeType: 'text/markdown' },
    });
    expect(uploaded.isError).toBeUndefined();
    expect(JSON.parse(String((uploaded.content as Array<{ text: string }>)[0].text))).toMatchObject({
      artifactId: 'artifact-spec',
      status: 'AVAILABLE',
    });

    const submitted = await client.callTool({
      name: 'flowx_submit_spec_plan',
      arguments: {
        report: {
          idempotencyKey: 'spec-plan-1',
          sourceFingerprint: 'fingerprint-1',
          artifactIds: ['artifact-spec', 'artifact-plan'],
          output,
        },
      },
    });
    expect(submitted.isError).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(4);

    await client.close();
    await server.close();
  });

  it('creates, lists, claims, and submits a local smoke task', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/quality/test-requests/request-1/local-smoke-runs')) {
        expect(init?.method).toBe('POST');
        return new Response(JSON.stringify({ id: 'run-1', sourceFingerprint: 'fp-1' }), { status: 201 });
      }
      if (url.endsWith('/quality/local-smoke-runs/run-1/tasks')) {
        return Response.json(testPage([{ id: 'case-1', target: { id: 'target-web' } }]));
      }
      if (url.endsWith('/quality/local-smoke-runs/run-1/claim')) {
        expect(init?.method).toBe('POST');
        return new Response(
          JSON.stringify({ executionSessionId: 'session-smoke', sourceFingerprint: 'fp-1' }),
          { status: 201 },
        );
      }
      if (url.endsWith('/execution-sessions/session-smoke/local-smoke/complete')) {
        expect(init?.method).toBe('POST');
        return new Response(JSON.stringify({ id: 'run-1', status: 'ACTIVE' }), { status: 200 });
      }
      throw new Error(`unexpected url: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const created = await client.callTool({
      name: 'flowx_create_smoke_run',
      arguments: {
        testRequestId: 'request-1',
        name: '本地冒烟',
        targets: [{ key: 'web', name: 'Web', expectedRevisions: [] }],
      },
    });
    expect(created.isError).toBeUndefined();
    const listed = await client.callTool({
      name: 'flowx_list_smoke_tasks',
      arguments: { testRunId: 'run-1' },
    });
    expect(listed.isError).toBeUndefined();
    const claimed = await client.callTool({
      name: 'flowx_claim_smoke_task',
      arguments: { testRunId: 'run-1', targetId: 'target-web', deviceId: 'mac-1' },
    });
    expect(claimed.isError).toBeUndefined();
    const submitted = await client.callTool({
      name: 'flowx_submit_smoke_report',
      arguments: {
        executionSessionId: 'session-smoke',
        report: {
          idempotencyKey: 'smoke-1',
          sourceFingerprint: 'fp-1',
          testedRevisions: [],
          caseResults: [{ testRunCaseId: 'case-1', result: 'PASSED' }],
        },
      },
    });
    expect(submitted.isError).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(4);

    await client.close();
    await server.close();
  });

  it('lists projects via GET /projects and creates WorkItems via the version workbench', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/projects') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify(testPage([
            {
              id: 'proj_1',
              name: 'Demo',
              workspaceId: 'ws_1',
              currentVersion: { id: 'ver-1', name: '2.6.0' },
              versions: [{ id: 'ver-1', name: '2.6.0' }],
              workspace: {
                id: 'ws_1',
                name: 'WS',
                repositories: [{ id: 'repo_1', name: 'app', url: 'https://git.example/app.git' }],
              },
            },
          ])),
          { status: 200 },
        );
      }
      if (url.endsWith('/projects/proj_1/versions/ver-1/work-items') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body).toMatchObject({
          kind: 'REQUIREMENT',
          title: '本地发起',
          description: '描述',
          acceptanceCriteria: '可在列表看到该需求',
        });
        return new Response(
          JSON.stringify({ id: 'req_1', title: body.title, projectId: body.projectId }),
          { status: 201 },
        );
      }
      throw new Error(`unexpected url: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const listed = await client.callTool({ name: 'flowx_list_projects', arguments: {} });
    expect(listed.isError).toBeUndefined();
    const listedPayload = JSON.parse(String((listed.content as Array<{ text: string }>)[0].text));
    expect(listedPayload.items[0]).toMatchObject({
      id: 'proj_1',
      name: 'Demo',
      workspaceId: 'ws_1',
      workspaceName: 'WS',
      currentVersion: { id: 'ver-1', name: '2.6.0' },
    });

    const created = await client.callTool({
      name: 'flowx_create_work_item',
      arguments: {
        projectId: 'proj_1',
        kind: 'REQUIREMENT',
        title: '本地发起',
        description: '描述',
        acceptanceCriteria: '可在列表看到该需求',
        versionId: 'ver-1',
      },
    });
    expect(created.isError).toBeUndefined();
    expect(JSON.parse(String((created.content as Array<{ text: string }>)[0].text))).toMatchObject({
      id: 'req_1',
      title: '本地发起',
    });

    expect(fetchMock).toHaveBeenCalled();
    await client.close();
    await server.close();
  });

  it('creates a project version and can set it current', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/projects/proj_1/versions') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body).toEqual({ name: '2.7.0' });
        return new Response(
          JSON.stringify({ id: 'ver-2', name: '2.7.0', projectId: 'proj_1' }),
          { status: 201 },
        );
      }
      if (url.endsWith('/projects/proj_1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        expect(body).toEqual({ currentVersionId: 'ver-2' });
        return new Response(JSON.stringify({ id: 'proj_1', currentVersionId: 'ver-2' }), { status: 200 });
      }
      throw new Error(`unexpected url: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const created = await client.callTool({
      name: 'flowx_create_project_version',
      arguments: { projectId: 'proj_1', name: '2.7.0', setAsCurrent: true },
    });
    expect(created.isError).toBeUndefined();
    expect(JSON.parse(String((created.content as Array<{ text: string }>)[0].text))).toMatchObject({
      id: 'ver-2',
      name: '2.7.0',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await client.close();
    await server.close();
  });

  it('creates a requirement with only title and version, rejecting explicit null', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/projects/proj_1/versions/ver-1/work-items') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body).toEqual({ kind: 'REQUIREMENT', title: '本地发起' });
        return new Response(JSON.stringify({ id: 'req_1', title: body.title, versionId: body.versionId }), { status: 201 });
      }
      throw new Error(`unexpected url: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const created = await client.callTool({
      name: 'flowx_create_work_item',
      arguments: {
        projectId: 'proj_1',
        kind: 'REQUIREMENT',
        title: '本地发起',
        versionId: 'ver-1',
      },
    });
    expect(created.isError).toBeUndefined();
    const invalid = await client.callTool({ name: 'flowx_create_work_item', arguments: { projectId: 'proj_1', title: '无版本', versionId: null } });
    expect(invalid.isError).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await client.close();
    await server.close();
  });

  it('clears a work item version without deleting it', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/work-items/req_1') && init?.method === 'DELETE') {
        throw new Error('deleted work item');
      }
      if (url.endsWith('/work-items/req_1') && init?.method === 'PATCH') {
        expect(JSON.parse(String(init.body))).toEqual({ versionId: null });
        return new Response(JSON.stringify({ id: 'req_1', versionId: null }), { status: 200 });
      }
      throw new Error(`unexpected url: ${url} ${init?.method}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const updated = await client.callTool({
      name: 'flowx_update_work_item',
      arguments: { workItemId: 'req_1', versionId: null },
    });

    expect(updated.isError).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await client.close();
    await server.close();
  });

  it('分页发现组织成员并使用真实 ID 指派和清空缺陷验证者', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes('/auth/organization/members')) {
        expect(new URL(url).searchParams.get('q')).toBe('测试甲');
        expect(new Headers(init.headers).get('X-FlowX-List-Contract')).toBe('pagination-v1');
        return Response.json(testPage([{ id: 'qa-1', displayName: '测试甲', status: 'ACTIVE', email: 'private' }]));
      }
      expect(url.endsWith('/work-items/bug-1')).toBe(true);
      return Response.json({ id: 'bug-1', members: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);
    try {
      const result = await client.callTool({ name: 'flowx_list_organization_members', arguments: { q: '测试甲', page: 1 } });
      expect(JSON.stringify(result)).toContain('qa-1');
      expect(JSON.stringify(result)).not.toContain('private');
      for (const verifierUserId of ['qa-1', null]) {
        const update = await client.callTool({ name: 'flowx_update_work_item', arguments: { workItemId: 'bug-1', verifierUserId } });
        expect(update.isError).toBeUndefined();
        expect(JSON.parse(String(fetchMock.mock.calls.at(-1)![1].body))).toEqual({ verifierUserId });
      }
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('透传 BUG 字段和云效来源元数据', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/projects/proj_1/versions/ver-1/work-items') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body).toMatchObject({
          kind: 'BUG',
          status: 'WONT_FIX',
          severity: 'P1',
          expectedBehavior: '应该正常显示',
          actualBehavior: '页面空白',
          reproductionSteps: ['打开页面', '点击按钮'],
          resolution: '暂不修复',
          ownerUserId: 'owner-1',
          sourceProvider: 'yunxiao',
          sourceId: 'bug-1',
          sourceUrl: 'https://devops.aliyun.com/projex/bug/bug-1',
          affectedVersion: '2.6.6',
          participantUserIds: ['participant-1'],
          verifierUserId: 'verifier-1',
        });
        expect(body).not.toHaveProperty('organizeWithAi');
        return new Response(JSON.stringify({ id: 'bug_1' }), { status: 201 });
      }
      if (url.endsWith('/work-items/bug_1') && init?.method === 'PATCH') {
        expect(JSON.parse(String(init.body))).toMatchObject({ status: 'FIXING', reproductionSteps: ['复现'] });
        return new Response(JSON.stringify({ id: 'bug_1', status: 'FIXING' }), { status: 200 });
      }
      throw new Error(`unexpected url: ${url} ${init?.method}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const created = await client.callTool({
      name: 'flowx_create_work_item',
      arguments: {
        projectId: 'proj_1',
        versionId: 'ver-1',
        kind: 'BUG',
        title: '云效缺陷',
        status: 'WONT_FIX',
        severity: 'P1',
        expectedBehavior: '应该正常显示',
        actualBehavior: '页面空白',
        reproductionSteps: ['打开页面', '点击按钮'],
        resolution: '暂不修复',
        ownerUserId: 'owner-1',
        sourceProvider: 'yunxiao',
        sourceId: 'bug-1',
        sourceUrl: 'https://devops.aliyun.com/projex/bug/bug-1',
        affectedVersion: '2.6.6',
        participantUserIds: ['participant-1'],
        verifierUserId: 'verifier-1',
      },
    });
    expect(created.isError).toBeUndefined();

    const updated = await client.callTool({
      name: 'flowx_update_work_item',
      arguments: { workItemId: 'bug_1', status: 'FIXING', reproductionSteps: ['复现'] },
    });
    expect(updated.isError).toBeUndefined();
    await client.close();
    await server.close();
  });

  it('将缺陷 AI 整理选项透传给平台，并返回整理失败的已创建缺陷', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const description = '导出失败\n系统：OS_2.6';
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('https://flowx.example/api/projects/proj_1/versions/ver-1/work-items');
      expect(init.method).toBe('POST');
      expect(JSON.parse(String(init.body))).toEqual({ kind: 'BUG', title: '导出失败', description, organizeWithAi: true });
      return new Response(JSON.stringify({ id: 'bug_1', description, aiAssistStatus: 'FAILED' }), { status: 201 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);
    try {
      const tools = await client.listTools();
      expect(tools.tools.find(tool => tool.name === 'flowx_create_work_item')?.inputSchema.properties?.organizeWithAi)
        .toMatchObject({ type: 'boolean' });
      const result = await client.callTool({ name: 'flowx_create_work_item', arguments: {
        projectId: 'proj_1', versionId: 'ver-1', kind: 'BUG', title: '导出失败', description, organizeWithAi: true,
      } });
      expect(result.isError).toBeUndefined();
      expect(JSON.parse((result.content as Array<{ text: string }>)[0].text)).toMatchObject({
        id: 'bug_1', description, aiAssistStatus: 'FAILED',
      });
      expect(fetchMock).toHaveBeenCalledOnce();
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('exposes delete permission and surfaces a forbidden deletion', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    vi.stubGlobal('fetch', vi.fn(async (_input: string | URL | Request, init?: RequestInit) => init?.method === 'DELETE'
      ? new Response(JSON.stringify({ message: '只有创建者或组织管理员可以删除工作项。' }), { status: 403 })
      : new Response(JSON.stringify({ items: [{ id: 'req_1', canDelete: false }], nextCursor: null }), { status: 200 })));
    const { client, server } = await connectClient(homeDir);
    try {
      const listed = await client.callTool({ name: 'flowx_list_version_work_items', arguments: { projectId: 'proj_1', versionId: 'ver-1' } });
      expect(JSON.stringify(listed.content)).toMatch(/canDelete[^,}]*false/);
      const forbidden = await client.callTool({ name: 'flowx_delete_work_item', arguments: { workItemId: 'req_1', userConfirmedDelete: true } });
      expect(forbidden.isError).toBe(true);
      expect(JSON.stringify(forbidden.content)).toContain('只有创建者或组织管理员可以删除工作项。');
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('forwards requirement profile fields, edits, deletion and formal changes', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (url.endsWith('/projects/proj_1/versions/ver-1/work-items') && init?.method === 'POST') {
        expect(body).toMatchObject({
          kind: 'REQUIREMENT',
          title: '本地发起',
          priority: 'HIGH',
          functionalModule: '导出',
          remark: '先做 CSV',
        });
        return new Response(JSON.stringify({ id: 'req_1' }), { status: 201 });
      }
      if (url.endsWith('/work-items/req_1') && init?.method === 'PATCH') {
        expect(body).toEqual({ priority: 'LOW', remark: '' });
        return new Response(JSON.stringify({ id: 'req_1', priority: 'LOW' }), { status: 200 });
      }
      if (url.endsWith('/work-items/req_1') && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      if (url.endsWith('/work-items/req_1/changes') && init?.method === 'POST') {
        expect(body).toEqual({ content: '增加 Excel', mode: 'SUPPLEMENT', requestId: 'change-1' });
        return new Response(JSON.stringify({ id: 'change_1', mode: 'SUPPLEMENT' }), { status: 201 });
      }
      if (url.endsWith('/work-items/req_1/changes/change_1/restart') && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'change_1', restartStatus: 'STARTED' }), { status: 200 });
      }
      throw new Error(`unexpected url: ${url} ${init?.method}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const created = await client.callTool({
      name: 'flowx_create_work_item',
      arguments: {
        projectId: 'proj_1',
        kind: 'REQUIREMENT',
        title: '本地发起',
        priority: 'HIGH',
        functionalModule: '导出',
        remark: '先做 CSV',
        versionId: 'ver-1',
      },
    });
    expect(created.isError).toBeUndefined();

    const updated = await client.callTool({
      name: 'flowx_update_work_item',
      arguments: { workItemId: 'req_1', priority: 'LOW', remark: '' },
    });
    expect(updated.isError).toBeUndefined();

    const denied = await client.callTool({
      name: 'flowx_delete_work_item',
      arguments: { workItemId: 'req_1', userConfirmedDelete: false },
    });
    expect(denied.isError).toBe(true);

    const deleted = await client.callTool({
      name: 'flowx_delete_work_item',
      arguments: { workItemId: 'req_1', userConfirmedDelete: true },
    });
    expect(deleted.isError).toBeUndefined();

    const unconfirmed = await client.callTool({
      name: 'flowx_submit_work_item_change',
      arguments: { workItemId: 'req_1', content: '增加 Excel', mode: 'SUPPLEMENT', requestId: 'change-1', userConfirmedChange: false },
    });
    expect(unconfirmed.isError).toBe(true);

    const changed = await client.callTool({
      name: 'flowx_submit_work_item_change',
      arguments: { workItemId: 'req_1', content: '增加 Excel', mode: 'SUPPLEMENT', requestId: 'change-1', userConfirmedChange: true },
    });
    expect(changed.isError).toBeUndefined();

    const retried = await client.callTool({
      name: 'flowx_retry_work_item_change',
      arguments: { workItemId: 'req_1', changeId: 'change_1', userConfirmedRetry: true },
    });
    expect(retried.isError).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(5);

    await client.close();
    await server.close();
  });

  it('uploads a local prototype zip when the user confirmed the change', async () => {
    const homeDir = makeHome();
    const zipPath = join(homeDir, 'prototype.zip');
    writeFileSync(zipPath, 'PK');
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      expect(url).toContain('/work-items/req_1/changes/prototype');
      expect(init?.method).toBe('POST');
      expect(init?.body).toBeInstanceOf(FormData);
      const form = init?.body as FormData;
      expect(form.get('mode')).toBe('RESTART');
      expect(form.get('requestId')).toBe('zip-1');
      expect(form.get('aiProvider')).toBe('cursor');
      expect(form.get('file')).toBeInstanceOf(Blob);
      const headers = new Headers(init?.headers);
      expect(headers.get('content-type')).toBeNull();
      return new Response(JSON.stringify({ id: 'change_zip', restartStatus: 'STARTING' }), { status: 201 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const denied = await client.callTool({
      name: 'flowx_submit_work_item_prototype_change',
      arguments: { workItemId: 'req_1', zipPath, requestId: 'zip-1', userConfirmedChange: false },
    });
    expect(denied.isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    const submitted = await client.callTool({
      name: 'flowx_submit_work_item_prototype_change',
      arguments: { workItemId: 'req_1', zipPath, requestId: 'zip-1', aiProvider: 'cursor', userConfirmedChange: true },
    });
    expect(submitted.isError).toBeUndefined();

    await client.close();
    await server.close();
  });

  it('rejects start_workflow without userConfirmedStart and starts when confirmed', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/workflow-runs') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body).toMatchObject({ workItemId: 'req_1', aiProvider: 'cursor' });
        expect(body.userConfirmedStart).toBeUndefined();
        return new Response(JSON.stringify({ id: 'wr_1', workItemId: 'req_1' }), { status: 201 });
      }
      throw new Error(`unexpected url: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const denied = await client.callTool({
      name: 'flowx_start_workflow',
      arguments: { workItemId: 'req_1', userConfirmedStart: false },
    });
    expect(denied.isError).toBe(true);
    expect(String((denied.content as Array<{ text: string }>)[0].text)).toMatch(/userConfirmedStart/);
    expect(fetchMock).not.toHaveBeenCalled();

    const started = await client.callTool({
      name: 'flowx_start_workflow',
      arguments: {
        workItemId: 'req_1',
        userConfirmedStart: true,
        aiProvider: 'cursor',
      },
    });
    expect(started.isError).toBeUndefined();
    expect(JSON.parse(String((started.content as Array<{ text: string }>)[0].text))).toMatchObject({
      id: 'wr_1',
      workItemId: 'req_1',
    });

    await client.close();
    await server.close();
  });

  it('discovers a bug, starts its workflow and returns the local execution handoff', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const handoff = { workflowRunId: 'wr_bug', executionSessionId: 'session-1', repositories: [{ workflowRepositoryId: 'repo-run-1', workingBranch: 'flowx/bug' }] };
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      urls.push(`${url.pathname}${url.search}`);
      if (url.pathname === '/api/work-items') return Response.json(testPage([{ id: 'bug_1', kind: 'BUG', status: 'OPEN' }]));
      if (url.pathname === '/api/workflow-runs') return Response.json({ id: 'wr_bug', runType: 'BUG_FIX', status: 'REPOSITORY_GROUNDING_PENDING' });
      if (url.pathname === '/api/cursor-local/workflow-position') return Response.json(testPage([{ workflowRunId: 'wr_bug', kind: 'BUG', status: 'EXECUTION_PENDING', executionItems: [{ id: 'item-1', status: 'READY' }] }]));
      if (url.pathname === '/api/execution-items/item-1/claim') return Response.json({ id: 'item-1', executionSessionId: 'session-1', handoff });
      if (url.pathname === '/api/cursor-local/execution-items/item-1/context') return Response.json({ id: 'item-1', handoff });
      throw new Error(`unexpected url: ${url}`);
    }));
    const { client, server } = await connectClient(homeDir);
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).toBeUndefined();
      return JSON.parse(String((result.content as Array<{ text: string }>)[0].text));
    };

    const tools = (await client.listTools()).tools;
    expect(tools.find((tool) => tool.name === 'flowx_start_workflow')?.description).toContain('BUG');
    const bugs = await call('flowx_list_version_work_items', { projectId: 'project-1', kind: 'BUG', status: 'OPEN', page: 1 });
    expect(urls[0]).toBe('/api/work-items?projectId=project-1&page=1&kind=BUG&status=OPEN');
    const run = await call('flowx_start_workflow', { workItemId: bugs.items[0].id, userConfirmedStart: true });
    const position = await call('flowx_get_workflow_position', { workflowRunId: run.id });
    const executionItemId = position.items[0].executionItems[0].id;
    expect((await call('flowx_claim_execution_item', { executionItemId, claimKey: 'claim-1' })).handoff).toEqual(handoff);
    expect((await call('flowx_get_task_context', { executionItemId })).handoff).toEqual(handoff);

    const mixed = await client.callTool({ name: 'flowx_list_version_work_items', arguments: { projectId: 'project-1', cursor: 'c' } });
    expect(mixed.isError).toBe(true);
    await client.close();
    await server.close();
  });

  it('forwards workflow position lookup without deciding the stage locally', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/cursor-local/workflow-position?workflowRunId=workflow-spec')) {
        return new Response(
          JSON.stringify(testPage([
            {
              workflowRunId: 'workflow-spec',
              status: 'SPEC_PLAN_PENDING',
              localAction: 'generate',
              stage: 'spec-plan',
            },
          ])),
          { status: 200 },
        );
      }
      throw new Error(`unexpected url: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const result = await client.callTool({
      name: 'flowx_get_workflow_position',
      arguments: { workflowRunId: 'workflow-spec' },
    });
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(String((result.content as Array<{ text: string }>)[0].text))).toEqual(testPage([
      {
        workflowRunId: 'workflow-spec',
        status: 'SPEC_PLAN_PENDING',
        localAction: 'generate',
        stage: 'spec-plan',
      },
    ]));

    await client.close();
    await server.close();
  });

  it('merges cursor-local tasks and opendesign-tasks in flowx_list_tasks', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/cursor-local/tasks?') && url.includes('workspaceId=ws-1') && url.includes('projectId=proj-1') && url.includes('priority=HIGH')) {
        return new Response(JSON.stringify(testPage([{ id: 'req-1', type: 'requirement' }])), { status: 200 });
      }
      if (url.endsWith('/cursor-local/opendesign-tasks?workspaceId=ws-1')) {
        return new Response(
          JSON.stringify(testPage([
            {
              kind: 'opendesign-workflow',
              workflowRunId: 'wf-1',
              workItemId: 'req-1',
              title: 'Idea',
              status: 'BRAINSTORM_PENDING',
              suggestedAction: 'brainstorm',
            },
          ])),
          { status: 200 },
        );
      }
      throw new Error(`unexpected url: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const result = await client.callTool({
      name: 'flowx_list_tasks',
      arguments: { workspaceId: 'ws-1', projectId: 'proj-1', priority: 'HIGH' },
    });
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(String((result.content as Array<{ text: string }>)[0].text))).toEqual({
      tasks: testPage([{ id: 'req-1', type: 'requirement' }]),
      openDesignWorkflows: testPage([
        {
          kind: 'opendesign-workflow',
          workflowRunId: 'wf-1',
          workItemId: 'req-1',
          title: 'Idea',
          status: 'BRAINSTORM_PENDING',
          suggestedAction: 'brainstorm',
        },
      ]),
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await client.close();
    await server.close();
  });

  it('runs PAT brainstorm-to-design path without active-design via binding session id', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    await writeWorkflowBinding(
      { workflowRunId: 'workflow-pat', stage: 'brainstorm', requirementTitle: 'Seamless' },
      homeDir,
    );

    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      expect(auth).toBe('Bearer fxpat_x');

      if (url.endsWith('/workflow-runs/workflow-pat/brainstorm/local-handoff')) {
        return new Response(
          JSON.stringify({
            workflowRunId: 'workflow-pat',
            executionSessionId: 'session-brainstorm',
            stage: 'brainstorm',
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/execution-sessions/session-brainstorm/brainstorm/complete')) {
        expect(init?.method).toBe('POST');
        return new Response(
          JSON.stringify({
            workflowRunId: 'workflow-pat',
            workflowStatus: 'DESIGN_PENDING',
            next: { stage: 'design', hint: 'call flowx_get_design_handoff' },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/workflow-runs/workflow-pat/design/local-handoff')) {
        return new Response(
          JSON.stringify({
            workflowRunId: 'workflow-pat',
            executionSessionId: 'session-design',
            stage: 'design',
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/execution-sessions/session-design/design/complete')) {
        expect(init?.method).toBe('POST');
        return new Response(JSON.stringify({ ok: true, workflowStatus: 'DESIGN_WAITING_CONFIRMATION' }), {
          status: 200,
        });
      }
      throw new Error(`unexpected url: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const brainstormHandoff = await client.callTool({
      name: 'flowx_get_brainstorm_handoff',
      arguments: {},
    });
    expect(brainstormHandoff.isError).toBeUndefined();
    expect(await readWorkflowBinding(homeDir)).toMatchObject({
      workflowRunId: 'workflow-pat',
      stage: 'brainstorm',
      executionSessionId: 'session-brainstorm',
    });

    const brainstormSubmit = await client.callTool({
      name: 'flowx_submit_brainstorm',
      arguments: {
        report: { idempotencyKey: 'brainstorm-pat', markdown: '# Spec' },
      },
    });
    expect(brainstormSubmit.isError).toBeUndefined();
    const submitBody = JSON.parse(String((brainstormSubmit.content as Array<{ text: string }>)[0].text));
    expect(submitBody.next).toEqual({ stage: 'design', hint: 'call flowx_get_design_handoff' });
    expect(await readWorkflowBinding(homeDir)).toMatchObject({
      workflowRunId: 'workflow-pat',
      stage: 'design',
      requirementTitle: 'Seamless',
    });
    expect((await readWorkflowBinding(homeDir))?.executionSessionId).toBeUndefined();

    const designHandoff = await client.callTool({
      name: 'flowx_get_design_handoff',
      arguments: {},
    });
    expect(designHandoff.isError).toBeUndefined();
    expect(await readWorkflowBinding(homeDir)).toMatchObject({
      workflowRunId: 'workflow-pat',
      stage: 'design',
      executionSessionId: 'session-design',
    });

    const designSubmit = await client.callTool({
      name: 'flowx_submit_design',
      arguments: {
        report: {
          idempotencyKey: 'design-pat',
          markdown: '# 设计文档\n\nPAT 设计',
          output: {
            design: {},
            demo: {},
            surfaces: [{ id: 'Web端', pages: [{ id: 'index', html: '<main />' }] }],
          },
        },
      },
    });
    expect(designSubmit.isError).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(4);

    await client.close();
    await server.close();
  });

  it('advances binding stage to design after successful brainstorm submit', async () => {
    const homeDir = makeHome();
    delete process.env.FLOWX_API_TOKEN;
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    await writeActiveDesignSession(
      {
        workflowRunId: 'workflow-1',
        executionSessionId: 'session-1',
        apiBaseUrl: 'https://flowx.example/api',
        accessToken: 'session-token',
        accessTokenExpiresAt: '2099-01-01T00:00:00.000Z',
        stage: 'brainstorm',
      },
      homeDir,
    );
    await writeWorkflowBinding(
      { workflowRunId: 'workflow-1', stage: 'brainstorm', requirementTitle: 'Idea' },
      homeDir,
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            workflowRunId: 'workflow-1',
            workflowStatus: 'DESIGN_PENDING',
            next: { stage: 'design', hint: 'call flowx_get_design_handoff' },
          }),
          { status: 200 },
        ),
      ),
    );
    const { client, server } = await connectClient(homeDir);

    const submission = await client.callTool({
      name: 'flowx_submit_brainstorm',
      arguments: {
        report: {
          idempotencyKey: 'brainstorm-1',
          markdown: '# Spec',
        },
      },
    });
    expect(submission.isError).toBeUndefined();
    expect(await readWorkflowBinding(homeDir)).toMatchObject({
      workflowRunId: 'workflow-1',
      stage: 'design',
      requirementTitle: 'Idea',
    });

    await client.close();
    await server.close();
  });

  it('rejects design submission without markdown', async () => {
    const homeDir = makeHome();
    await writeActiveDesignSession(
      {
        workflowRunId: 'workflow-1',
        executionSessionId: 'session-1',
        apiBaseUrl: 'https://flowx.example/api',
        accessToken: 'session-token',
        accessTokenExpiresAt: '2099-01-01T00:00:00.000Z',
        stage: 'design',
      },
      homeDir,
    );
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const submission = await client.callTool({
      name: 'flowx_submit_design',
      arguments: {
        report: {
          idempotencyKey: 'design-without-markdown',
          output: {
            design: {},
            demo: {},
            surfaces: [{ id: 'Web端', pages: [{ id: 'index', html: '<main />' }] }],
          },
        },
      },
    });

    expect(submission.isError).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    await client.close();
    await server.close();
  });

  it('uses the active session for handoff and design submission', async () => {
    const homeDir = makeHome();
    await writeActiveDesignSession(
      {
        workflowRunId: 'workflow-1',
        executionSessionId: 'session-1',
        apiBaseUrl: 'https://flowx.example/api',
        accessToken: 'session-token',
        accessTokenExpiresAt: '2099-01-01T00:00:00.000Z',
        stage: 'design',
      },
      homeDir,
    );
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith('/design/local-handoff')) {
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer session-token');
        return new Response(JSON.stringify({ workflowRunId: 'workflow-1' }), { status: 200 });
      }
      expect(String(input)).toBe('https://flowx.example/api/execution-sessions/session-1/design/complete');
      expect(init).toMatchObject({ method: 'POST' });
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer session-token');
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);

    const handoff = await client.callTool({
      name: 'flowx_get_design_handoff',
      arguments: {},
    });
    expect(handoff.content).toEqual([{ type: 'text', text: '{\n  "workflowRunId": "workflow-1"\n}' }]);

    const submission = await client.callTool({
      name: 'flowx_submit_design',
      arguments: {
        report: {
          idempotencyKey: 'design-1',
          markdown: '# 设计文档\n\n设计正文',
          output: {
            design: {},
            demo: {},
            surfaces: [{ id: 'Web端', pages: [{ id: 'index', html: '<main />' }] }],
          },
        },
      },
    });
    expect(submission.content).toEqual([{ type: 'text', text: '{\n  "ok": true\n}' }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await client.close();
    await server.close();
  });
});


describe('执行控制 MCP', () => {
  it('检查点返回取消指令且不自动确认停止', async () => {
    const homeDir = makeHome();
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_test' }, homeDir);
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      session: { id: 's1', status: 'RUNNING', cancelRequestedAt: '2026-09-30T08:00:00Z' },
      commands: [{ id: 'c1', commandType: 'CANCEL', status: 'DELIVERED' }], heartbeatIntervalMs: 30000,
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);
    try {
      const result = await client.callTool({ name: 'flowx_execution_checkpoint', arguments: {
        executionSessionId: 's1', progressSummary: '已完成接口调整，正在执行回归测试',
      } });
      expect(result.isError).toBeUndefined();
      expect(JSON.stringify(result.content)).toContain('CANCEL');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe('https://flowx.example/api/execution-sessions/s1/checkpoint');
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ deviceId: expect.any(String),
        progressSummary: '已完成接口调整，正在执行回归测试' });
    } finally { await client.close(); await server.close(); }
  });

  it('明确回执使用本机设备和会话 ID', async () => {
    const homeDir = makeHome();
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_test' }, homeDir);
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'ACKED' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { client, server } = await connectClient(homeDir);
    try {
      const result = await client.callTool({ name: 'flowx_ack_execution_command', arguments: { executionSessionId: 's1', commandId: 'c1', outcome: 'ACKED' } });
      expect(result.isError).toBeUndefined();
      expect(fetchMock.mock.calls[0][0]).toBe('https://flowx.example/api/execution-sessions/s1/commands/c1/ack');
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ outcome: 'ACKED', deviceId: expect.any(String) });
    } finally { await client.close(); await server.close(); }
  });

  it('平台拒绝回执时向 Agent 返回错误，不声称命令已执行', async () => {
    const homeDir = makeHome();
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_test' }, homeDir);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('会话已被替换', { status: 409 })));
    const { client, server } = await connectClient(homeDir);
    try {
      const result = await client.callTool({ name: 'flowx_ack_execution_command', arguments: { executionSessionId: 's1', commandId: 'c1', outcome: 'ACKED' } });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain('409');
    } finally { await client.close(); await server.close(); }
  });
});

it('完成报告包含已提交变更，使用原会话并在取消后拒绝再次提交', async () => {
  const homeDir = makeHome();
  const git = (...args: string[]) => execFileSync('git', args, { cwd: homeDir, stdio: 'pipe' });
  git('init', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid');
  writeFileSync(join(homeDir, 'file.txt'), 'base'); git('add', '.'); git('-c', 'core.hooksPath=/dev/null', 'commit', '-m', 'base');
  git('checkout', '-b', 'feature'); writeFileSync(join(homeDir, 'file.txt'), 'changed'); git('add', '.'); git('-c', 'core.hooksPath=/dev/null', 'commit', '-m', 'change');
  process.env.FLOWX_API_TOKEN = 'test-token'; process.env.FLOWX_API_BASE_URL = 'https://flowx.example/api';
  let cancelled = false;
  const posted: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith('/checkpoint')) return Response.json({ session: { id: 's1', workflowRunId: 'w1', status: 'RUNNING', cancelRequestedAt: cancelled ? 'now' : null }, commands: cancelled ? [{ commandType: 'CANCEL' }] : [] });
    if (url.endsWith('/workflow-runs/w1')) return Response.json({ workflowRepositories: [{ id: 'r1', baseBranch: 'main', workingBranch: 'feature' }] });
    if (url.endsWith('/execution-sessions/s1/complete')) { posted.push(JSON.parse(String(init?.body))); return Response.json({ status: 'COMPLETED' }); }
    throw new Error(`Unexpected URL: ${url}`);
  });
  const { client, server } = await connectClient(homeDir);
  const args = { workflowRunId: 'w1', workflowRepositoryId: 'r1', executionSessionId: 's1', implementationSummary: '完成修改', testResult: '通过', pushed: true, cwd: homeDir };
  const result = await client.callTool({ name: 'flowx_report_completion', arguments: args });
  expect(result.isError).toBeUndefined();
  expect(posted[0]).toMatchObject({ repositories: [{ workflowRepositoryId: 'r1', changedFiles: ['file.txt'] }] });
  cancelled = true;
  expect((await client.callTool({ name: 'flowx_report_completion', arguments: args })).isError).toBe(true);
  expect(posted).toHaveLength(1);
  await client.close(); await server.close();
});

it('通过真实 MCP discovery 和调用透传通用测试范围、进度与报告参数', async () => {
  process.env.FLOWX_API_BASE_URL = 'https://flowx.example/api';
  process.env.FLOWX_API_TOKEN = 'test-token';
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : {} });
    return new Response(JSON.stringify(String(url).endsWith('/quality/capabilities') ? { capabilities: ['local-test-runs', 'quality-progress', 'test-reports', 'case-selection'] } : { ok: true }), { status: 200 });
  });
  const { client, server } = await connectClient(makeHome());
  try {
    expect((await client.listTools()).tools.map(item => item.name)).toContain('flowx_create_test_run');
    const created = await client.callTool({ name: 'flowx_create_test_run', arguments: { testRequestId: 'request-1', name: '功能初测', runType: 'INITIAL', targets: [{ key: 'web', name: 'Web' }], cases: [{ snapshotId: 'snapshot-1', targetKeys: ['web'] }] } });
    expect(created.isError).not.toBe(true);
    const report = { idempotencyKey: 'batch-1', sourceFingerprint: 'fp', testRunRevision: 2, testedRevisions: [{ workflowRepositoryId: 'repo', branch: 'main', headSha: 'abc' }], caseResults: [{ testRunCaseId: 'case-1', result: 'FAILED', artifactIds: ['log-1'] }] };
    expect((await client.callTool({ name: 'flowx_report_test_progress', arguments: { executionSessionId: 's1', report } })).isError).not.toBe(true);
    expect(calls).toContainEqual({ url: 'https://flowx.example/api/execution-sessions/s1/quality/progress', body: report });
    expect(calls.find(item => item.url.endsWith('/local-test-runs'))?.body).toMatchObject({ runType: 'INITIAL', cases: [{ snapshotId: 'snapshot-1', targetKeys: ['web'] }] });
    expect((await client.callTool({ name: 'flowx_control_test_execution', arguments: { executionSessionId: 's1', action: 'release', reason: '停止执行' } })).isError).not.toBe(true);
    expect(calls.find(item => item.url.endsWith('/quality/release'))?.body).toEqual({ reason: '停止执行' });
  } finally { await client.close(); await server.close(); }
});

it('质量工具发现用例库与模块、过滤用例、生成确认设计、结束轮次、生成汇总报告和关联缺陷', async () => {
  process.env.FLOWX_API_BASE_URL = 'https://flowx.example/api';
  process.env.FLOWX_API_TOKEN = 'test-token';
  const calls: Array<{ url: string; method?: string; body: unknown }> = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : {} });
    if (!init?.method && !String(url).endsWith('/quality/capabilities') && (/case-libraries|test-cases|test-requests\?/.test(String(url)))) return Response.json(testPage([{ id: 'saved' }]));
    return new Response(JSON.stringify(String(url).endsWith('/quality/capabilities') ? { capabilities: ['local-test-runs'] } : { id: 'saved' }), { status: 200 });
  });
  const { client, server } = await connectClient(makeHome());
  try {
    const names = (await client.listTools()).tools.map(item => item.name);
    expect(names).toEqual(expect.arrayContaining(['flowx_list_case_libraries', 'flowx_list_case_modules', 'flowx_list_test_cases', 'flowx_generate_test_design', 'flowx_confirm_test_design', 'flowx_finish_test_run', 'flowx_link_test_bug']));
    const inputs = [
      { name: 'flowx_list_case_libraries', arguments: { workspaceId: 'ws', projectId: 'p' } },
      { name: 'flowx_list_case_modules', arguments: { libraryId: 'lib/1' } },
      { name: 'flowx_list_test_cases', arguments: { workspaceId: 'ws', libraryId: 'lib', moduleId: 'module', priority: 'P1', q: '登录', page: 2, pageSize: 50 } },
      { name: 'flowx_generate_test_design', arguments: { testDesignId: 'design' } },
      { name: 'flowx_confirm_test_design', arguments: { testDesignId: 'design', revision: 3, coverageChecks: [{ key: 'AC-1', passed: true, detail: '覆盖' }], uncoveredItems: [], noSmokeReason: '不需要' } },
      { name: 'flowx_finish_test_run', arguments: { testRunId: 'run', revision: 4, reason: '全部执行完毕' } },
      { name: 'flowx_test_reports', arguments: { action: 'request', testRequestId: 'req', idempotencyKey: 'report-1', mode: 'FINAL', runIds: ['initial', 'regression'], baseline: [{ workflowRepositoryId: 'wr', branch: 'fix', headSha: 'abc' }], supersessions: [{ previousRunId: 'initial', regressionRunId: 'regression', testRunCaseIds: ['case-1'] }] } },
      { name: 'flowx_link_test_bug', arguments: { testRunId: 'run', testRunCaseId: 'case', bugId: 'bug' } },
    ];
    for (const input of inputs) expect((await client.callTool(input)).isError).not.toBe(true);
    expect(calls).toContainEqual(expect.objectContaining({ url: 'https://flowx.example/api/quality/case-libraries?workspaceId=ws&projectId=p' }));
    expect(calls).toContainEqual(expect.objectContaining({ url: 'https://flowx.example/api/quality/case-libraries/lib%2F1/modules' }));
    expect(calls).toContainEqual(expect.objectContaining({ url: 'https://flowx.example/api/quality/test-cases?workspaceId=ws&libraryId=lib&moduleId=module&priority=P1&q=%E7%99%BB%E5%BD%95&page=2&pageSize=50' }));
    expect(calls).toContainEqual(expect.objectContaining({ url: 'https://flowx.example/api/quality/test-designs/design/confirm', body: { revision: 3, coverageChecks: [{ key: 'AC-1', passed: true, detail: '覆盖' }], uncoveredItems: [], noSmokeReason: '不需要' } }));
    expect(calls).toContainEqual(expect.objectContaining({ url: 'https://flowx.example/api/quality/test-runs/run/finish', body: { revision: 4, reason: '全部执行完毕' } }));
    const { action, testRequestId, ...requestReport } = inputs[6]!.arguments;
    expect(calls).toContainEqual(expect.objectContaining({ url: 'https://flowx.example/api/quality/test-requests/req/reports', body: requestReport }));
    expect(calls).toContainEqual(expect.objectContaining({ url: 'https://flowx.example/api/quality/test-runs/run/cases/case/bug', body: { bugId: 'bug' } }));
    expect((await client.callTool({ name: 'flowx_finish_test_run', arguments: { testRunId: 'run', revision: -1 } })).isError).toBe(true);
    expect((await client.callTool({ name: 'flowx_list_test_cases', arguments: { workspaceId: 'ws', priority: 'unknown' } })).isError).toBe(true);
  } finally { await client.close(); await server.close(); }
});
it('新建正式用例时透传画像字段，并按模块名复用或创建模块', async () => {
  process.env.FLOWX_API_BASE_URL = 'https://flowx.example/api';
  process.env.FLOWX_API_TOKEN = 'test-token';
  const calls: Array<{ url: string; method?: string; body: unknown }> = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const target = String(url);
    calls.push({ url: target, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : {} });
    if (target.endsWith('/quality/capabilities')) return Response.json({ capabilities: ['local-test-runs'] });
    if (target.endsWith('/projects/project-1')) return Response.json({ id: 'project-1', name: '接处警项目', workspaceId: 'ws', workspace: { id: 'ws', name: '接处警' } });
    if (target.includes('/quality/case-libraries?')) return Response.json(testPage([{ id: 'lib/1', name: '项目库', projectId: 'project-1' }]));
    if (target.endsWith('/quality/case-libraries') && init?.method === 'POST') return Response.json({ id: 'lib-new', name: '现场回归', projectId: 'project-1' });
    if (target.includes('/modules?') && !init?.method) {
      const parent = new URL(target).searchParams.get('parentId') === 'null';
      return Response.json(testPage(parent ? [] : [{ id: 'child-1', name: '登录', parentId: 'parent-1' }]));
    }
    if (target.endsWith('/modules')) return Response.json({ id: 'parent-1', name: '账号', parentId: null });
    return Response.json({ id: 'case-1', applicableEnds: ['phone', 'glasses'], deviceModels: ['RG301', 'RG303'] });
  });
  const { client, server } = await connectClient(makeHome());
  try {
    const result = await client.callTool({ name: 'flowx_create_test_case', arguments: { projectId: 'project-1', libraryId: 'lib/1', parentModuleName: '账号', moduleName: '登录', externalId: 'CASE-DUAL-01', title: '双端登录跳转', priority: 'P1', steps: ['打开登录页'], expected: '进入首页', applicableEnds: ['双端'], deviceModels: ['RG301/RG303'], scenarioType: '正向', caseType: '功能' } });
    expect(result.isError).not.toBe(true);
    expect(calls).toContainEqual(expect.objectContaining({ url: 'https://flowx.example/api/projects/project-1' }));
    expect(calls).toContainEqual(expect.objectContaining({ url: 'https://flowx.example/api/quality/case-libraries/lib%2F1/modules', method: 'POST', body: { name: '账号' } }));
    expect(calls).toContainEqual({ url: 'https://flowx.example/api/quality/case-libraries/lib%2F1/cases', method: 'POST', body: { externalId: 'CASE-DUAL-01', title: '双端登录跳转', priority: 'P1', steps: ['打开登录页'], expected: '进入首页', applicableEnds: ['双端'], deviceModels: ['RG301/RG303'], scenarioType: '正向', caseType: '功能', moduleId: 'child-1' } });
    expect((await client.callTool({ name: 'flowx_create_test_case', arguments: { projectId: 'project-1', newLibraryName: '现场回归', title: '新建库中的用例', steps: ['打开页面'], expected: '页面可见' } })).isError).not.toBe(true);
    expect(calls).toContainEqual({ url: 'https://flowx.example/api/quality/case-libraries', method: 'POST', body: { workspaceId: 'ws', projectId: 'project-1', name: '现场回归' } });
    expect(calls).toContainEqual({ url: 'https://flowx.example/api/quality/case-libraries/lib-new/cases', method: 'POST', body: { title: '新建库中的用例', steps: ['打开页面'], expected: '页面可见' } });
    const beforeInvalid = calls.length;
    expect((await client.callTool({ name: 'flowx_create_test_case', arguments: { libraryId: 'lib/1', title: '未指定项目', steps: ['一步'], expected: '结果' } })).isError).toBe(true);
    expect((await client.callTool({ name: 'flowx_create_test_case', arguments: { projectId: 'project-1', title: '未指定用例库', steps: ['一步'], expected: '结果' } })).isError).toBe(true);
    expect((await client.callTool({ name: 'flowx_create_test_case', arguments: { projectId: 'project-1', libraryId: 'lib/1', newLibraryName: '新库', title: '两种去向', steps: ['一步'], expected: '结果' } })).isError).toBe(true);
    expect(calls).toHaveLength(beforeInvalid);
  } finally { await client.close(); await server.close(); }
});
it('质量工具拒绝不支持服务端和上游权限失败，不降级到旧冒烟入口', async () => {
  process.env.FLOWX_API_BASE_URL = 'https://flowx.example/api';
  process.env.FLOWX_API_TOKEN = 'test-token';
  let supported = false;
  const paths: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const path = String(url); paths.push(path);
    if (path.endsWith('/quality/capabilities')) return new Response(JSON.stringify({ capabilities: supported ? ['local-test-runs'] : [] }), { status: 200 });
    return new Response(JSON.stringify({ message: 'Forbidden' }), { status: 403 });
  });
  const { client, server } = await connectClient(makeHome());
  try {
    const args = { name: 'flowx_list_case_libraries', arguments: { workspaceId: 'ws' } };
    const unsupported = await client.callTool(args);
    expect(unsupported.isError).toBe(true);
    expect(JSON.stringify(unsupported.content)).toContain('QUALITY_NOT_SUPPORTED');
    expect(paths).toHaveLength(1);
    supported = true;
    expect((await client.callTool(args)).isError).toBe(true);
    expect(paths.some(path => path.includes('/local-smoke'))).toBe(false);
  } finally { await client.close(); await server.close(); }
});
it('通过真实 MCP 编辑测试候选和冒烟范围，仅透传 DTO 可写字段并保留 null 前置条件', async () => {
  process.env.FLOWX_API_BASE_URL = 'https://flowx.example/api';
  process.env.FLOWX_API_TOKEN = 'test-token';
  const calls: Array<{ url: string; method?: string; body: unknown }> = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : {} });
    return new Response(JSON.stringify(String(url).endsWith('/quality/capabilities') ? { capabilities: ['local-test-runs'] } : { revision: 4 }), { status: 200 });
  });
  const { client, server } = await connectClient(makeHome());
  try {
    const tools = (await client.listTools()).tools;
    expect(tools.map(tool => tool.name)).toEqual(expect.arrayContaining(['flowx_update_test_candidate', 'flowx_update_test_smoke']));
    const proposedCase = { title: '调整登录用例', priority: 'P1', precondition: null, steps: ['输入账号'], expected: '登录成功', tags: ['登录'] };
    const candidate = { testDesignId: 'design/1', candidateId: 'candidate/1', revision: 3, action: 'OPTIMIZE', resolution: 'ACCEPTED', matchScore: 0.9, decisionNote: '用户已确认调整', proposedCase };
    expect((await client.callTool({ name: 'flowx_update_test_candidate', arguments: candidate })).isError).not.toBe(true);
    expect(calls).toContainEqual({ url: 'https://flowx.example/api/quality/test-designs/design%2F1/candidates/candidate%2F1', method: 'PATCH', body: { revision: 3, action: 'OPTIMIZE', resolution: 'ACCEPTED', matchScore: 0.9, decisionNote: '用户已确认调整', proposedCase } });
    const smoke = { id: 'smoke-1', title: '登录冒烟', priority: 'P0', precondition: null, steps: ['打开登录'], expected: '可访问', blocking: true, coverageKeys: ['AC-1'], resolution: 'ACCEPTED' };
    expect((await client.callTool({ name: 'flowx_update_test_smoke', arguments: { testDesignId: 'design/1', revision: 4, cases: [{ ...smoke, testDesignId: 'readonly-design', sortOrder: 7, createdAt: 'readonly', updatedAt: 'readonly', testData: '非冒烟 DTO 字段', targetKeys: ['web'] }], noSmokeReason: '' } })).isError).not.toBe(true);
    expect(calls).toContainEqual({ url: 'https://flowx.example/api/quality/test-designs/design%2F1/smoke', method: 'PATCH', body: { revision: 4, cases: [smoke], noSmokeReason: '' } });
    expect((await client.callTool({ name: 'flowx_update_test_smoke', arguments: { testDesignId: 'design/1', revision: 5, cases: [], noSmokeReason: '用户确认无需冒烟' } })).isError).not.toBe(true);
    const beforeInvalid = calls.length;
    expect((await client.callTool({ name: 'flowx_update_test_candidate', arguments: { testDesignId: 'design', candidateId: 'candidate', revision: 0, resolution: 'AUTO_APPROVED' } })).isError).toBe(true);
    expect((await client.callTool({ name: 'flowx_update_test_smoke', arguments: { testDesignId: 'design', revision: 1, cases: [{ ...smoke, blocking: 'true' }] } })).isError).toBe(true);
    expect(calls).toHaveLength(beforeInvalid);
    expect(calls.some(call => call.url.endsWith('/confirm'))).toBe(false);
  } finally { await client.close(); await server.close(); }
});
it('提测单工具按动作透传发现、创建与显式准备，候选保留测试数据和适用端', async () => {
  process.env.FLOWX_API_BASE_URL = 'https://flowx.example/api';
  process.env.FLOWX_API_TOKEN = 'test-token';
  const calls: Array<{ url: string; method?: string; body: unknown }> = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : {} });
    if (!init?.method && !String(url).endsWith('/quality/capabilities') && (/case-libraries|test-cases|test-requests\?/.test(String(url)))) return Response.json(testPage([{ id: 'saved' }]));
    return new Response(JSON.stringify(String(url).endsWith('/quality/capabilities') ? { capabilities: ['local-test-runs'] } : { id: 'request-1' }), { status: 200 });
  });
  const { client, server } = await connectClient(makeHome());
  try {
    expect((await client.listTools()).tools.map(tool => tool.name)).toContain('flowx_test_requests');
    expect((await client.callTool({ name: 'flowx_test_requests', arguments: { action: 'list', projectId: 'p/1', projectVersionId: 'v1', status: 'DRAFT' } })).isError).not.toBe(true);
    expect((await client.callTool({ name: 'flowx_test_requests', arguments: { action: 'get', testRequestId: 'request/1' } })).isError).not.toBe(true);
    const request = { workspaceId: 'ws', projectId: 'p', projectVersionId: 'v', title: '功能提测', description: '已确认范围', workItemIds: ['req'], workflowRunIds: ['workflow'], artifactIds: ['artifact'], testDesignId: 'design' };
    expect((await client.callTool({ name: 'flowx_test_requests', arguments: { action: 'create', request } })).isError).not.toBe(true);
    expect(calls.some(call => call.url.endsWith('/prepare'))).toBe(false);
    expect((await client.callTool({ name: 'flowx_test_requests', arguments: { action: 'prepare', testRequestId: 'request/1', scopeRevision: 2 } })).isError).not.toBe(true);
    expect(calls).toContainEqual(expect.objectContaining({ url: 'https://flowx.example/api/quality/test-requests?projectId=p%2F1&projectVersionId=v1&status=DRAFT' }));
    expect(calls).toContainEqual(expect.objectContaining({ url: 'https://flowx.example/api/quality/test-requests/request%2F1', body: {} }));
    expect(calls).toContainEqual({ url: 'https://flowx.example/api/quality/test-requests', method: 'POST', body: request });
    expect(calls).toContainEqual({ url: 'https://flowx.example/api/quality/test-requests/request%2F1/prepare', method: 'POST', body: { scopeRevision: 2 } });
    const proposedCase = { title: '原始用例', priority: 'P1', steps: ['执行'], expected: '成功', testData: '账号：用户甲', targetKeys: ['web', 'android'], scenarioType: '正向', caseType: '功能', deviceModels: ['RG301', 'RG303'], applicableEnds: ['phone', 'glasses'], traceId: 'TRY-DUAL-01', purpose: '验证双端登录', passCriteria: '进入首页', failCriteria: '停留登录页', automationStatus: '待评估', remark: '试导入' };
    expect((await client.callTool({ name: 'flowx_update_test_candidate', arguments: { testDesignId: 'design', candidateId: 'candidate', revision: 3, proposedCase } })).isError).not.toBe(true);
    expect(calls).toContainEqual({ url: 'https://flowx.example/api/quality/test-designs/design/candidates/candidate', method: 'PATCH', body: { revision: 3, proposedCase } });
    expect((await client.callTool({ name: 'flowx_update_test_candidate', arguments: { testDesignId: 'design', candidateId: 'candidate', revision: 4, proposedCase: { ...proposedCase, testData: null } } })).isError).not.toBe(true);
    const beforeInvalid = calls.length;
    for (const args of [{ action: 'prepare', testRequestId: 'request/1' }, { action: 'get' }, { action: 'create', request: { ...request, workItemIds: [] } }, { action: 'list', scopeRevision: 1 }, { action: 'create', request: { ...request, status: 'READY' } }]) {
      expect((await client.callTool({ name: 'flowx_test_requests', arguments: args })).isError).toBe(true);
    }
    expect(calls).toHaveLength(beforeInvalid);
  } finally { await client.close(); await server.close(); }
});


describe('MCP分页浏览契约', () => {
  it('列表工具暴露分页schema、透传每种独立页码并保留metadata', async () => {
    const homeDir = makeHome();
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input)); requests.push(url.pathname + url.search);
      expect(new Headers(init?.headers).get('X-FlowX-List-Contract')).toBe('pagination-v1');
      if (url.pathname.endsWith('/quality/capabilities')) return Response.json({ capabilities: ['local-test-runs', 'pagination-v1'] });
      return Response.json({ items: [], total: 21, page: Number(url.searchParams.get('page') || '1'), pageSize: Number(url.searchParams.get('pageSize') || '20'), totalPages: 3 });
    }));
    const { client, server } = await connectClient(homeDir);
    const tools = await client.listTools();
    for (const name of ['flowx_list_projects', 'flowx_list_tasks', 'flowx_list_case_libraries', 'flowx_list_case_modules', 'flowx_list_test_tasks', 'flowx_list_smoke_tasks']) {
      expect(tools.tools.find(tool => tool.name === name)?.inputSchema.properties).toHaveProperty('page');
    }
    const result = await client.callTool({ name: 'flowx_list_tasks', arguments: { page: 2, pageSize: 10, q: 'login', openDesignPage: 3, openDesignPageSize: 10 } });
    expect(result.isError).toBeUndefined();
    const value = JSON.parse(String((result.content as Array<{ text: string }>)[0].text));
    expect(value.tasks).toMatchObject({ page: 2, pageSize: 10, total: 21 });
    expect(value.openDesignWorkflows).toMatchObject({ page: 3, pageSize: 10, total: 21 });
    expect(requests.some(path => path.includes('/cursor-local/tasks?') && path.includes('q=login') && path.includes('page=2'))).toBe(true);
    const projects = await client.callTool({ name: 'flowx_list_projects', arguments: { page: 2, pageSize: 10, q: '项目' } });
    expect(projects.isError).toBeUndefined();
    expect(JSON.parse(String((projects.content as Array<{ text: string }>)[0].text))).toMatchObject({ items: [], page: 2, pageSize: 10, total: 21 });
    const cases = await client.callTool({ name: 'flowx_list_test_cases', arguments: { workspaceId: 'ws', libraryIds: ['lib-a', 'lib-b'], moduleIds: ['root', 'child'], priorities: ['P0', 'P1'], page: 2 } });
    expect(cases.isError).toBeUndefined();
    const caseUrl = new URL(requests.find(path => path.includes('/quality/test-cases?'))!, 'https://flowx.test');
    expect(caseUrl.searchParams.get('libraryIds')).toBe('lib-a,lib-b');
    expect(caseUrl.searchParams.get('moduleIds')).toBe('root,child');
    expect(caseUrl.searchParams.get('priorities')).toBe('P0,P1');
    await client.close(); await server.close();
  });
  it('旧服务端全量数组返回明确升级错误，不伪装为空列表', async () => {
    const homeDir = makeHome();
    await writeCredentials({ apiBaseUrl: 'https://flowx.example/api', apiToken: 'fxpat_x' }, homeDir);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ id: 'project-old' }])));
    const { client, server } = await connectClient(homeDir);
    const result = await client.callTool({ name: 'flowx_list_projects', arguments: {} });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('PAGINATION_UPGRADE_REQUIRED');
    await client.close(); await server.close();
  });
});

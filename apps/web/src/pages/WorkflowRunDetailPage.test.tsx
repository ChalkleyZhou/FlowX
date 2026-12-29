// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkflowRunDetailPage } from './WorkflowRunDetailPage';
import { api } from '../api';
import { ConfirmProvider } from '../components/ConfirmDialog';
import type { SpecPlanOutput, WorkflowRun } from '../types';

vi.mock('../components/RequirementChangesPanel', () => ({ RequirementChangesPanel: ({ requirementId, workflowRunId }: { requirementId: string; workflowRunId: string }) => <section data-changes-requirement={requirementId} data-changes-workflow={workflowRunId}>需求变更入口</section> }));

vi.mock('../api', () => ({
  api: {
    getWorkflowRun: vi.fn(),
    getWorkflowDeletionPreview: vi.fn(),
    getCodeDeliveryHistory: vi.fn(async () => ({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 })),
    getReviewFindings: vi.fn(), getWorkflowRepositories: vi.fn(), getWorkflowHistory: vi.fn(),
    getWorkflowCollaboration: vi.fn(),
    getCodeDelivery: vi.fn(async () => ({ workflowRunId: 'workflow-1', canSubmit: true, reason: null, stageExecutionId: null, repositories: [{ id: 'repo-web', name: 'Web', baseBranch: 'main' }], submissions: [], confirmedDelivery: null })),
    submitCodeBranch: vi.fn(),
    confirmCodeDelivery: vi.fn(),
    releaseWorkflowLocalTask: vi.fn(),
    runSpecPlan: vi.fn(),
    reviseSpecPlan: vi.fn(),
    confirmSpecPlan: vi.fn(),
    rejectSpecPlan: vi.fn(),
    manualEditSpecPlan: vi.fn(),
    runBrainstorm: vi.fn(),
    runDesign: vi.fn(),
    reviseWorkflowDesign: vi.fn(),
    confirmWorkflowDesign: vi.fn(),
    rejectWorkflowDesign: vi.fn(),
    skipBrainstorm: vi.fn(),
    skipDesign: vi.fn(),
    detectLocalDev: vi.fn(),
    getLocalDevStatus: vi.fn(),
    startLocalDevPreview: vi.fn(),
    stopLocalDevPreview: vi.fn(),
    runExecution: vi.fn(),
    reviseExecution: vi.fn(),
    runReview: vi.fn(),
    skipReview: vi.fn(),
    reviseReview: vi.fn(),
    manualEditReview: vi.fn(),
    decideHumanReview: vi.fn(),
    syncReviewFindings: vi.fn(),
    fixReviewFinding: vi.fn(),
    convertReviewFindingToIssue: vi.fn(),
    convertReviewFindingToBug: vi.fn(),
    claimLocalExecution: vi.fn(),
    issueLocalLaunchTicket: vi.fn(),
    issueSpecPlanLocalLaunchTicket: vi.fn(),
    claimLocalSpecPlan: vi.fn(),
    getLocalHandoff: vi.fn(),
    getExecutionSession: vi.fn(),
    listExecutionSessionEvidence: vi.fn(),
    listExecutionSessionEvents: vi.fn(),
    retryOpenDesignHandoff: vi.fn(),
    retryOpenDesignBrainstormHandoff: vi.fn(),
    getOpenDesignHandoff: vi.fn(),
    getOpenDesignBrainstormHandoff: vi.fn(),
    rollbackWorkflowToPreviousStage: vi.fn(),
    createTestDesign: vi.fn(),
  },
  getFlowxApiBaseUrl: () => 'http://127.0.0.1:3000',
}));

const { probeFlowxLocal, launchFlowxLocal, launchOpenDesignLocal, submitOpenDesignLocal, toastSuccess } =
  vi.hoisted(() => ({
    probeFlowxLocal: vi.fn(),
    launchFlowxLocal: vi.fn(),
    launchOpenDesignLocal: vi.fn(),
    submitOpenDesignLocal: vi.fn(),
    toastSuccess: vi.fn(),
  }));

vi.mock('../lib/flowx-local-bridge', () => ({
  FLOWX_LOCAL_DEFAULT_PORT: 3920,
  probeFlowxLocal,
  launchFlowxLocal,
  launchOpenDesignLocal,
  submitOpenDesignLocal,
}));

vi.mock('../components/ui/toast', () => ({
  useToast: () => ({
    success: toastSuccess,
    error: vi.fn(),
  }),
}));

describe('WorkflowRunDetailPage', () => {
  let container: HTMLDivElement;
  let root: Root | null;

  const sampleSpecPlanOutput: SpecPlanOutput = {
    spec: {
      goal: '修复登录流程',
      scope: ['登录错误提示', '重试能力'],
      nonGoals: ['重构鉴权模块'],
      acceptanceCriteria: ['登录失败时展示明确原因'],
      constraints: [],
    },
    plan: {
      approach: '补齐前端错误提示与后端审计日志',
      touchpoints: ['apps/web/src/pages/LoginPage.tsx'],
      sequence: ['定位失败路径', '补 UI 提示', '补日志'],
      risks: [],
      verification: ['手动复现登录失败'],
    },
    notes: {
      checklist: ['确认文案'],
      openQuestions: [],
    },
  };

  function createWorkflowRun(overrides: Partial<WorkflowRun> = {}): WorkflowRun {
    return {
      id: 'workflow-1',
      status: 'SPEC_PLAN_PENDING',
      aiProvider: 'codex',
      workItem: {
        id: 'req-1',
        versionId: 'version-1',
        title: '修复登录流程',
        description: '用户登录偶发失败，需要补齐错误提示与重试能力。',
        acceptanceCriteria: '登录失败时展示明确原因，并记录审计日志。',
        ideationStatus: 'FINALIZED',
        project: {
          id: 'project-1',
          name: 'Account Center',
          workspace: {
            id: 'workspace-1',
            name: 'Growth',
            repositories: [],
          },
        },
      },
      workflowRepositories: [],
      codeExecution: {
        patchSummary: '',
        changedFiles: [],
        codeChanges: [],
        diffArtifacts: [],
        status: 'PENDING',
      },
      reviewReport: {
        id: 'review-1',
        issues: [],
        bugs: [],
        missingTests: [],
        suggestions: [],
        impactScope: [],
        status: 'PENDING',
      },
      reviewFindings: [],
      stageExecutions: [
        {
          id: 'stage-1',
          stage: 'SPEC_PLAN',
          status: 'PENDING',
          statusMessage: null,
          attempt: 1,
          output: sampleSpecPlanOutput,
        },
      ],
      ...overrides,
    };
  }

  async function renderPage() {
    await act(async () => {
      root?.render(
        <MemoryRouter initialEntries={['/workflow-runs/workflow-1']}>
          <ConfirmProvider>
            <Routes>
              <Route path="/workflow-runs/:workflowRunId" element={<WorkflowRunDetailPage />} />
              <Route path="/quality/test-designs/:id" element={<div>测试设计详情</div>} />
            </Routes>
          </ConfirmProvider>
        </MemoryRouter>,
      );
    });

    await act(async () => {
      await Promise.resolve();
    });
  }

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const pageOf = <T,>(items: T[], query?: { page?: number; pageSize?: number }) => ({ items, total: items.length, page: query?.page ?? 1, pageSize: 20, totalPages: 1 });
    const current = async () => await vi.mocked(api.getWorkflowRun).mock.results.at(-1)?.value as WorkflowRun | undefined;
    vi.mocked(api.getReviewFindings).mockImplementation(async (_id, query) => { const rows = (await current())?.reviewFindings ?? []; return { ...pageOf(rows, query), summary: { pendingCount: rows.filter(row => !row.convertedWorkItemId && !row.convertedBugId).length } }; });
    vi.mocked(api.getWorkflowRepositories).mockImplementation(async (_id, query) => pageOf((await current())?.workflowRepositories ?? [], query));
    vi.mocked(api.getWorkflowHistory).mockImplementation(async (_id, query) => pageOf((await current())?.stageExecutions ?? [], query));
    vi.mocked(api.getWorkflowCollaboration).mockResolvedValue({ workflowRunId: 'workflow-1', currentStage: 'SPEC_PLAN', sessions: [] });
  });

  it('审查结果总数与待处理数来自全范围，翻页请求不受详情预览限制', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({ status: 'HUMAN_REVIEW_PENDING', currentStage: 'HUMAN_REVIEW', _count: { reviewFindings: 25, workflowRepositories: 0 } }));
    vi.mocked(api.getReviewFindings).mockImplementation(async (_id, query) => ({ items: [], total: 25, page: query?.page ?? 1, pageSize: 20, totalPages: 2, summary: { pendingCount: 24 } }));
    await renderPage();
    expect(container.textContent).toContain('25 条结果'); expect(container.textContent).toContain('24 条待处理');
    await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="第 2 页"]')!.click(); });
    expect(api.getReviewFindings).toHaveBeenLastCalledWith('workflow-1', expect.objectContaining({ page: 2, pageSize: 20 }));
  });

  it('仓库与阶段历史只在展开后分页读取', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({ workflowRepositories: [{ id: 'repo', name: '仓库', workingBranch: 'feature', baseBranch: 'main', status: 'READY' } as WorkflowRun['workflowRepositories'][number]] }));
    vi.mocked(api.getWorkflowRepositories).mockResolvedValue({ items: [], total: 25, page: 1, pageSize: 20, totalPages: 2 });
    await renderPage();
    expect(api.getWorkflowHistory).not.toHaveBeenCalled(); expect(api.getWorkflowRepositories).not.toHaveBeenCalled();
    await act(async () => { Array.from(container.querySelectorAll('button')).find(row => row.textContent === '查看分支')!.click(); });
    expect(api.getWorkflowRepositories).toHaveBeenCalledWith('workflow-1', expect.objectContaining({ page: 1, pageSize: 20 }));
    await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="第 2 页"]')!.click(); });
    expect(api.getWorkflowRepositories).toHaveBeenLastCalledWith('workflow-1', expect.objectContaining({ page: 2 }));
    await act(async () => { const detail = Array.from(container.querySelectorAll('details')).find(row => row.querySelector('summary')?.textContent === '阶段执行历史')!; detail.open = true; detail.dispatchEvent(new Event('toggle')); });
    expect(api.getWorkflowHistory).toHaveBeenCalledWith('workflow-1', expect.objectContaining({ page: 1, pageSize: 20 }));
  });

  it('工作流详情变更入口携带当前需求与来源流程', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun());
    await renderPage();
    expect(container.querySelector('[data-changes-requirement="req-1"][data-changes-workflow="workflow-1"]')).toBeTruthy();
  });

  it('缺陷修复工作流展示缺陷上下文，不提供需求变更入口', async () => {
    const run = createWorkflowRun({ runType: 'BUG_FIX' });
    vi.mocked(api.getWorkflowRun).mockResolvedValue({
      ...run,
      workItem: { ...run.workItem, id: 'bug-1', kind: 'BUG', description: '登录返回 500', acceptanceCriteria: '', expectedBehavior: '登录成功', actualBehavior: '页面报错', reproductionSteps: ['打开登录页'] },
    });
    await renderPage();
    expect(container.querySelector('[data-changes-requirement]')).toBeNull();
    for (const text of ['缺陷与验收信息', '登录返回 500', '页面报错', '1. 打开登录页', '登录成功']) {
      expect(container.textContent).toContain(text);
    }
  });

  it('被变更替代的旧流程仅供查看，不能再回退或执行', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({ status: 'FAILED', supersededByChangeId: 'change-1' }));
    await renderPage();
    expect(container.textContent).toContain('已由需求变更替代');
    expect(Array.from(container.querySelectorAll('button')).find(node => node.textContent?.includes('回退到上一阶段'))).toBeUndefined();
    expect(container.querySelector('fieldset[disabled]')).toBeNull();
    expect(container.textContent).not.toContain('工作流反馈区');
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
    }
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('keeps the current task tied to the real current stage while browsing history', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'DESIGN_PENDING', currentStage: 'DESIGN', stageExecutions: [
        { id: 'old-failed', stage: 'BRAINSTORM', status: 'FAILED', attempt: 1, output: null },
        { id: 'design-current', stage: 'DESIGN', status: 'PENDING', attempt: 1, output: null },
      ],
    }));
    await renderPage();
    const panel = container.querySelector('[data-testid="workflow-current-task"]');
    expect(panel?.textContent).toContain('设计方案');
    expect(panel?.textContent).toContain('待执行');
    await selectBrainstormStep();
    expect(panel?.textContent).toContain('设计方案');
    expect(panel?.textContent).not.toContain('产品构思');
    expect(api.getWorkflowCollaboration).toHaveBeenCalledWith('workflow-1');
    expect(api.claimLocalSpecPlan).not.toHaveBeenCalled();
    expect(api.claimLocalExecution).not.toHaveBeenCalled();
  });

  it('uses the workflow status before old failures when legacy data has no currentStage', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'DESIGN_PENDING', currentStage: null, stageExecutions: [
        { id: 'old-failed', stage: 'BRAINSTORM', status: 'FAILED', attempt: 1, output: null },
        { id: 'design-current', stage: 'DESIGN', status: 'PENDING', attempt: 1, output: null },
      ],
    }));
    await renderPage();
    const panel = container.querySelector('[data-testid="workflow-current-task"]');
    expect(panel?.textContent).toContain('设计方案');
    expect(panel?.textContent).not.toContain('产品构思');
  });

  it('places current task, stage navigation and outputs before background and quality entries', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun());
    await renderPage();
    const text = container.textContent ?? '';
    expect(text.indexOf('当前任务')).toBeGreaterThan(-1);
    expect(text.indexOf('当前任务')).toBeLessThan(text.indexOf('按阶段查看流程与产物'));
    expect(text.indexOf('Spec & Plan 文档')).toBeLessThan(text.indexOf('需求与验收信息'));
    expect(text.indexOf('Spec & Plan 文档')).toBeLessThan(text.indexOf('用例与提测'));
    expect(text).toContain('本次工作流关联的代码仓库数量');
  });

  it('开发阶段默认汇集分支，共享上下文且其他执行方式作为辅助入口', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({ status: 'EXECUTION_PENDING', currentStage: 'EXECUTION', stageExecutions: [] }));
    await renderPage();
    expect(container.querySelector('#workflow-code-delivery')).not.toBeNull();
    expect(container.textContent).toContain('其他执行方式');
    expect(container.querySelector('[data-testid="workflow-current-task"]')?.textContent).toContain('待提交代码分支');
  });

  it('执行中的工作流可以打开终止并删除弹框', async () => {
    const stage = { id: 'grounding-1', stage: 'REPOSITORY_GROUNDING', status: 'RUNNING', attempt: 1, output: null };
    const run = createWorkflowRun({ status: 'REPOSITORY_GROUNDING_PENDING', currentStage: 'REPOSITORY_GROUNDING', stageExecutions: [stage] });
    vi.mocked(api.getWorkflowRun).mockResolvedValue(run);
    vi.mocked(api.getWorkflowDeletionPreview).mockResolvedValue({ workflowRunId: run.id, requiresTermination: true, canDelete: true, blockedReason: null, resetExecutionItemCount: 0, activeTasks: [{ stage: 'REPOSITORY_GROUNDING', kind: 'CLOUD', executor: null, description: null }] });
    await renderPage();
    const remove = Array.from(container.querySelectorAll('button')).find(node => node.textContent?.trim() === '删除工作流')!;
    expect(remove.disabled).toBe(false);
    await act(async () => remove.click());
    expect(api.getWorkflowDeletionPreview).toHaveBeenCalledWith(run.id);
    expect(document.body.textContent).toContain('终止并删除工作流');
  });

  it('分支收集阶段允许回退，冻结交付不展示旧自动提交推送入口', async () => {
    const stage = { id: 'delivery-stage', stage: 'EXECUTION', status: 'RUNNING', attempt: 1, input: { executor: 'CODE_DELIVERY' }, output: null };
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({ status: 'EXECUTION_RUNNING', currentStage: 'EXECUTION', reviewReport: undefined, stageExecutions: [stage] }));
    await renderPage();
    const rollback = Array.from(container.querySelectorAll('button')).find(node => node.textContent?.includes('回退到上一阶段'));
    expect(rollback?.disabled).toBe(false);
    expect(container.querySelector('[data-testid="workflow-current-task"]')?.textContent).toContain('分支交付收集中');
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({ status: 'DONE', currentStage: 'HUMAN_REVIEW', stageExecutions: [{ ...stage, status: 'COMPLETED' }] }));
    await act(async () => { root?.unmount(); root = createRoot(container); });
    await renderPage();
    expect(container.textContent).not.toContain('提交并推送到远程');
  });

  it('确认分支交付后直接显示 AI 审查操作，无需再手动切换阶段', async () => {
    const stage = { id: 'delivery-stage', stage: 'EXECUTION', status: 'RUNNING', attempt: 1, input: { executor: 'CODE_DELIVERY' }, output: null };
    const delivery = {
      workflowRunId: 'workflow-1', canSubmit: true, reason: null, stageExecutionId: stage.id,
      repositories: [{ id: 'repo-web', name: 'Web', baseBranch: 'main' }],
      submissions: [{ id: 'submission-1', workflowRepositoryId: 'repo-web', branch: 'feature/web', headSha: 'a'.repeat(40), submittedBy: { id: 'user-1', displayName: '开发者' }, updatedAt: '2026-10-22T06:00:00Z' }],
      confirmedDelivery: null, history: [],
    };
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({ status: 'EXECUTION_RUNNING', currentStage: 'EXECUTION', stageExecutions: [stage] }));
    vi.mocked(api.getCodeDelivery).mockResolvedValueOnce(delivery);
    await renderPage();
    await act(async () => container.querySelector<HTMLInputElement>('#workflow-code-delivery input[type="checkbox"]')!.click());
    const button = (text: string) => Array.from(document.body.querySelectorAll('button')).find(node => node.textContent === text)!;
    await act(async () => button('确认本次交付').click());
    vi.mocked(api.confirmCodeDelivery).mockResolvedValueOnce({ ...delivery, canSubmit: false });
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({ status: 'REVIEW_PENDING', currentStage: 'AI_REVIEW', reviewReport: undefined, stageExecutions: [{ ...stage, status: 'COMPLETED' }] }));
    await act(async () => button('确认并进入审查').click());
    expect(button('执行 AI 审查')).toBeDefined();
    expect(button('跳过 AI 审查')).toBeDefined();
  });

  it('renders design markdown as a document and describes the actual next stage', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'DESIGN_WAITING_CONFIRMATION', currentStage: 'DESIGN', stageExecutions: [{
        id: 'design-current', stage: 'DESIGN', status: 'WAITING_CONFIRMATION', attempt: 1,
        output: { markdown: '# 页面结构\n\n- **登录入口**' },
      }],
    }));
    await renderPage();
    expect(container.querySelector('h1')?.textContent).toBeTruthy();
    expect(Array.from(container.querySelectorAll('h1')).some(node => node.textContent === '页面结构')).toBe(true);
    expect(container.querySelector('strong')?.textContent).toBe('登录入口');
    expect(container.textContent).not.toContain('暂无输出');
    expect(container.textContent).toContain('确认后进入 Spec & Plan');
    expect(container.textContent).not.toContain('确认后再进入 Demo 生成');
  });

  it('shows a retryable load failure instead of claiming the workflow does not exist', async () => {
    vi.mocked(api.getWorkflowRun).mockRejectedValueOnce(new Error('网络暂时不可用')).mockResolvedValue(createWorkflowRun());
    await renderPage();
    expect(container.textContent).toContain('网络暂时不可用');
    expect(container.textContent).not.toContain('没有找到对应的工作流记录');
    const retry = Array.from(container.querySelectorAll('button')).find(node => node.textContent === '重新加载工作流');
    await act(async () => { retry?.click(); });
    expect(container.textContent).toContain('修复登录流程');
  });

  it('后台完成 Grounding 后自动跟随到 Spec & Plan 并展示可执行操作', async () => {
    vi.useFakeTimers();
    const grounding = { id: 'grounding-1', stage: 'REPOSITORY_GROUNDING', status: 'RUNNING', attempt: 1, output: null };
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'REPOSITORY_GROUNDING_PENDING', currentStage: 'REPOSITORY_GROUNDING', stageExecutions: [grounding],
    }));
    await renderPage();
    const selectedStep = () => Array.from(container.querySelectorAll('div'))
      .find((element) => element.classList.contains('text-[28px]'));
    expect(selectedStep()?.textContent).toContain('仓库 Grounding');
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'SPEC_PLAN_PENDING', currentStage: 'SPEC_PLAN', stageExecutions: [
        { ...grounding, status: 'COMPLETED' },
        { id: 'spec-1', stage: 'SPEC_PLAN', status: 'PENDING', attempt: 1, output: null },
      ],
    }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(selectedStep()?.textContent).toContain('Spec & Plan');
    const generate = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === '生成 Spec & Plan');
    expect(generate).toBeTruthy();
    expect(generate?.disabled).toBe(false);
  });

  it('后台阶段推进不会打断用户手选的已完成历史阶段', async () => {
    vi.useFakeTimers();
    const brainstorm = { id: 'brainstorm-1', stage: 'BRAINSTORM', status: 'COMPLETED', attempt: 1, output: { brief: { expandedDescription: '历史构思', userStories: [], edgeCases: [], successMetrics: [], openQuestions: [], assumptions: [], outOfScope: [] } } };
    const design = { id: 'design-1', stage: 'DESIGN', status: 'RUNNING', attempt: 1, output: null };
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'DESIGN_RUNNING', currentStage: 'DESIGN', stageExecutions: [brainstorm, design],
    }));
    await renderPage();
    await selectBrainstormStep();
    const selectedStep = () => Array.from(container.querySelectorAll('div'))
      .find((element) => element.classList.contains('text-[28px]'));
    expect(selectedStep()?.textContent).toContain('产品构思');
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'SPEC_PLAN_PENDING', currentStage: 'SPEC_PLAN', stageExecutions: [
        brainstorm, { ...design, status: 'COMPLETED' },
        { id: 'spec-1', stage: 'SPEC_PLAN', status: 'PENDING', attempt: 1, output: null },
      ],
    }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(selectedStep()?.textContent).toContain('产品构思');
    expect(container.querySelector('[data-testid="workflow-current-task"]')?.textContent).toContain('Spec & Plan');
    expect(container.textContent).toContain('历史构思');
  });

  it('keeps the current page while background refresh is pending and does not overlap requests', async () => {
    vi.useFakeTimers();
    const run = createWorkflowRun({ status: 'SPEC_PLAN_PENDING', currentStage: 'SPEC_PLAN', stageExecutions: [{ id: 'stage-1', stage: 'SPEC_PLAN', status: 'RUNNING', attempt: 1, output: null }] });
    vi.mocked(api.getWorkflowRun).mockResolvedValueOnce(run);
    await renderPage();
    let finish!: (value: WorkflowRun) => void;
    vi.mocked(api.getWorkflowRun).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(container.textContent).toContain('修复登录流程');
    expect(api.getWorkflowRun).toHaveBeenCalledTimes(2);
    await act(async () => { finish({ ...run, status: 'FAILED' }); });
    const calls = vi.mocked(api.getWorkflowRun).mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(api.getWorkflowRun).toHaveBeenCalledTimes(calls);
    vi.useRealTimers();
  });

  it('ignores a previous workflow response when navigating to another workflow', async () => {
    let finishOld!: (value: WorkflowRun) => void;
    vi.mocked(api.getWorkflowRun).mockImplementation(id => id === 'workflow-1'
      ? new Promise(resolve => { finishOld = resolve; })
      : Promise.resolve(createWorkflowRun({ id: 'workflow-2', workItem: { ...createWorkflowRun().workItem, title: '新的需求' } })));
    function SwitchWorkflow() {
      const navigate = useNavigate();
      return <button onClick={() => navigate('/workflow-runs/workflow-2')}>切换工作流</button>;
    }
    await act(async () => {
      root?.render(<MemoryRouter initialEntries={['/workflow-runs/workflow-1']}><ConfirmProvider><SwitchWorkflow /><Routes><Route path="/workflow-runs/:workflowRunId" element={<WorkflowRunDetailPage />} /></Routes></ConfirmProvider></MemoryRouter>);
    });
    await act(async () => { container.querySelector('button')?.click(); });
    expect(container.textContent).toContain('新的需求');
    await act(async () => { finishOld(createWorkflowRun()); });
    expect(container.textContent).toContain('新的需求');
    expect(container.textContent).not.toContain('workflow-1');
  });

  it('回退操作期间切换工作流，旧操作结果不覆盖新页面', async () => {
    let finishRollback!: (value: WorkflowRun) => void;
    const first = createWorkflowRun({ status: 'SPEC_PLAN_PENDING', currentStage: 'SPEC_PLAN', stageExecutions: [
      { id: 'design', stage: 'DESIGN', status: 'COMPLETED', attempt: 1, output: {} },
      { id: 'spec', stage: 'SPEC_PLAN', status: 'PENDING', attempt: 1, output: null },
    ] });
    vi.mocked(api.getWorkflowRun).mockImplementation(id => Promise.resolve(id === 'workflow-1' ? first
      : createWorkflowRun({ id: 'workflow-2', workItem: { ...first.workItem, title: '新页面需求' } })));
    vi.mocked(api.rollbackWorkflowToPreviousStage).mockImplementation(() => new Promise(resolve => { finishRollback = resolve; }));
    function SwitchWorkflow() {
      const navigate = useNavigate();
      return <button onClick={() => navigate('/workflow-runs/workflow-2')}>切到新工作流</button>;
    }
    await act(async () => {
      root?.render(<MemoryRouter initialEntries={['/workflow-runs/workflow-1']}><ConfirmProvider><SwitchWorkflow /><Routes><Route path="/workflow-runs/:workflowRunId" element={<WorkflowRunDetailPage />} /></Routes></ConfirmProvider></MemoryRouter>);
    });
    const rollback = Array.from(container.querySelectorAll('button')).find(node => node.textContent?.includes('回退到上一阶段'));
    expect(rollback).toBeTruthy();
    await act(async () => { rollback?.click(); });
    const confirmButton = Array.from(document.querySelectorAll('[role="dialog"] button')).find(node => node.textContent?.trim() === '确认');
    expect(confirmButton).toBeTruthy();
    await act(async () => { confirmButton?.dispatchEvent(new MouseEvent('click', { bubbles: true })); await Promise.resolve(); await Promise.resolve(); });
    expect(api.rollbackWorkflowToPreviousStage).toHaveBeenCalledWith('workflow-1');
    await act(async () => { Array.from(container.querySelectorAll('button')).find(node => node.textContent === '切到新工作流')?.click(); });
    expect(container.textContent).toContain('新页面需求');
    await act(async () => { finishRollback(first); });
    expect(container.textContent).toContain('新页面需求');
  });

  it('stops execution session polling after the local session reaches a terminal status', async () => {
    vi.useFakeTimers();
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'EXECUTION_RUNNING', currentStage: 'EXECUTION', stageExecutions: [{
        id: 'execution-1', stage: 'EXECUTION', status: 'RUNNING', attempt: 1,
        input: { executor: 'LOCAL' }, output: null,
      }],
    }));
    vi.mocked(api.getLocalHandoff).mockResolvedValue({ executionSessionId: 'session-1', repositories: [] } as never);
    vi.mocked(api.getExecutionSession).mockResolvedValue({ id: 'session-1', workflowRunId: 'workflow-1', status: 'COMPLETED', executorType: 'LOCAL', sourceTool: 'cursor', protocolVersion: '1.0', traceId: 'trace-1', createdAt: '2026-10-22T00:00:00Z', updatedAt: '2026-10-22T00:00:00Z' });
    vi.mocked(api.listExecutionSessionEvidence).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 });
    vi.mocked(api.listExecutionSessionEvents).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 });
    await renderPage();
    const calls = vi.mocked(api.getExecutionSession).mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(api.getExecutionSession).toHaveBeenCalledTimes(calls);
    vi.useRealTimers();
  });

  it('renders workflow context separately from the header summary', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun());

    await renderPage();

    const text = container.textContent ?? '';

    expect(text).toContain('修复登录流程');
    expect(text).toContain('需求与验收信息');
    expect(text).toContain('用户登录偶发失败，需要补齐错误提示与重试能力。');
    expect(text).toContain('登录失败时展示明确原因，并记录审计日志。');
    expect(text.match(/当前状态/g)).toHaveLength(1);
  });

  it('renders the review sidebar inside a desktop sticky shell', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun());

    await renderPage();

    const stickyShell = container.querySelector('[data-testid="workflow-review-sidebar-shell"]');

    expect(stickyShell).toBeTruthy();
    expect(stickyShell?.className).toContain('min-[1281px]:sticky');
    expect(stickyShell?.className).toContain('min-[1281px]:top-6');
  });

  it('shows branch info as a lightweight expandable summary near the header', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        workflowRepositories: [
          {
            id: 'repo-1',
            repositoryId: 'repository-1',
            name: 'flowx-web',
            url: 'https://example.com/flowx-web.git',
            baseBranch: 'main',
            workingBranch: 'codex/fix-login',
            status: 'READY',
          },
          {
            id: 'repo-2',
            repositoryId: 'repository-2',
            name: 'flowx-api',
            url: 'https://example.com/flowx-api.git',
            baseBranch: 'main',
            workingBranch: 'codex/fix-auth',
            status: 'READY',
          },
        ],
      }),
    );

    await renderPage();

    const text = container.textContent ?? '';
    expect(text).toContain('工作分支：flowx-web / codex/fix-login 等 2 个');
    expect(text).toContain('查看分支');
    expect(text).not.toContain('需求仓库范围');

    const branchButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('查看分支'),
    );

    await act(async () => {
      branchButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(container.textContent).toContain('flowx-api');
    expect(container.textContent).toContain('codex/fix-auth');
  });

  it('renders optional ideation stages before task split', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'BRAINSTORM_PENDING',
        stageExecutions: [
          {
            id: 'stage-grounding',
            stage: 'REPOSITORY_GROUNDING',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 1,
            output: { repositories: [] },
          },
          {
            id: 'stage-brainstorm',
            stage: 'BRAINSTORM',
            status: 'PENDING',
            statusMessage: '可生成产品简报，也可以跳过构思继续',
            attempt: 1,
            output: null,
          },
        ],
      }),
    );

    await renderPage();

    const text = container.textContent ?? '';
    expect(text).toContain('产品构思');
    expect(text).toContain('打开本地构思');
    expect(text).toContain('回传 PRD');
    expect(text).toContain('AI 生成产品简报');
    expect(text).toContain('跳过构思');
    expect(text).toContain('设计方案');
    expect(text).toContain('Spec & Plan');
  });

  it('starts workflow brainstorm from the brainstorm stage card', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'BRAINSTORM_PENDING',
        stageExecutions: [
          {
            id: 'stage-brainstorm',
            stage: 'BRAINSTORM',
            status: 'PENDING',
            statusMessage: '可生成产品简报，也可以跳过构思继续',
            attempt: 1,
            output: null,
          },
        ],
      }),
    );
    vi.mocked(api.runBrainstorm).mockResolvedValue(createWorkflowRun());

    await renderPage();

    const runButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('AI 生成产品简报'),
    );
    expect(runButton).toBeTruthy();

    await act(async () => {
      runButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.runBrainstorm).toHaveBeenCalledWith('workflow-1');
  });

  it('shows a retry action inline when Spec & Plan failed', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'FAILED',
        currentStage: 'SPEC_PLAN',
        stageExecutions: [
          {
            id: 'stage-spec-plan-failed',
            stage: 'SPEC_PLAN',
            status: 'FAILED',
            statusMessage: '执行失败，请查看错误信息后重试',
            attempt: 5,
            output: null,
          },
        ],
      }),
    );
    vi.mocked(api.runSpecPlan).mockResolvedValue(createWorkflowRun());

    await renderPage();

    const retryButtons = Array.from(container.querySelectorAll('button')).filter((button) =>
      button.textContent?.includes('重新生成 Spec & Plan'),
    );
    expect(retryButtons.length).toBeGreaterThan(0);
    expect(retryButtons.some((button) => !button.disabled)).toBe(true);

    await act(async () => {
      retryButtons.find((button) => !button.disabled)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.runSpecPlan).toHaveBeenCalledWith('workflow-1');
  });

  it('launches local Spec & Plan from a failed stage', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'FAILED',
        currentStage: 'SPEC_PLAN',
        stageExecutions: [
          {
            id: 'stage-spec-plan-failed',
            stage: 'SPEC_PLAN',
            status: 'FAILED',
            statusMessage: '执行失败，请查看错误信息后重试',
            attempt: 5,
            output: null,
          },
        ],
      }),
    );
    vi.mocked(api.issueSpecPlanLocalLaunchTicket).mockResolvedValue({
      ticket: 'spec-ticket-1',
      expiresAt: '2099-01-01T00:00:00.000Z',
      loopbackPort: 3920,
    });
    probeFlowxLocal.mockResolvedValue(true);
    launchFlowxLocal.mockResolvedValue({
      ok: true,
      gitRoot: '/tmp/flowx',
      ide: 'cursor',
      prefilled: true,
      promptPath: '/tmp/flowx/.flowx/tasks/workflow-1.md',
      opened: true,
    });

    await renderPage();

    const localButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '本地生成' && !button.disabled,
    );
    expect(localButton).toBeTruthy();
    await act(async () => {
      localButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    const cursorButton = Array.from(document.body.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Cursor',
    );
    expect(cursorButton).toBeTruthy();
    await act(async () => {
      cursorButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(api.issueSpecPlanLocalLaunchTicket).toHaveBeenCalledWith('workflow-1');
    expect(launchFlowxLocal).toHaveBeenCalledWith(
      { ticket: 'spec-ticket-1', ide: 'cursor', apiBaseUrl: 'http://127.0.0.1:3000' },
      3920,
    );
  });

  it('does not claim local Spec & Plan when flowx-local is unavailable', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({ status: 'SPEC_PLAN_PENDING' }));
    probeFlowxLocal.mockResolvedValue(false);
    await renderPage();

    const localButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '本地生成' && !button.disabled,
    );
    await act(async () => {
      localButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const cursorButton = Array.from(document.body.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Cursor',
    );
    await act(async () => {
      cursorButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.issueSpecPlanLocalLaunchTicket).not.toHaveBeenCalled();
  });

  it('allows reopening a running local Spec & Plan session', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'SPEC_PLAN_PENDING',
        currentStage: 'SPEC_PLAN',
        stageExecutions: [{
          id: 'stage-spec-local', stage: 'SPEC_PLAN', status: 'RUNNING', attempt: 2,
          input: { source: 'LOCAL_SPEC_PLAN' }, output: null,
        }],
      }),
    );
    await renderPage();

    expect(Array.from(container.querySelectorAll('button')).some(
      (button) => button.textContent?.trim() === '本地生成' && !button.disabled,
    )).toBe(true);
  });

  async function selectBrainstormStep() {
    const stepButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('产品构思'),
    );
    expect(stepButton).toBeTruthy();
    await act(async () => {
      stepButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
  }

  it('shows restart brainstorm on the brainstorm stage when workflow is in design', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'DESIGN_PENDING',
        stageExecutions: [
          {
            id: 'stage-brainstorm',
            stage: 'BRAINSTORM',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 1,
            output: { markdown: '# Spec' },
          },
          {
            id: 'stage-design',
            stage: 'DESIGN',
            status: 'PENDING',
            statusMessage: '可生成设计方案，也可以跳过设计继续',
            attempt: 1,
            output: null,
          },
        ],
      }),
    );

    await renderPage();
    await selectBrainstormStep();

    const restartButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('重新构思'),
    );
    expect(restartButton).toBeTruthy();
    expect(restartButton?.disabled).toBe(false);
  });

  it('hides restart brainstorm when workflow is in brainstorm pending', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'BRAINSTORM_PENDING',
        stageExecutions: [
          {
            id: 'stage-brainstorm',
            stage: 'BRAINSTORM',
            status: 'PENDING',
            statusMessage: '可生成产品简报，也可以跳过构思继续',
            attempt: 1,
            output: null,
          },
        ],
      }),
    );

    await renderPage();

    const restartButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('重新构思'),
    );
    expect(restartButton).toBeFalsy();
  });

  it('calls rollback when restart brainstorm is confirmed', async () => {
    const initialRun = createWorkflowRun({
      status: 'DESIGN_WAITING_CONFIRMATION',
      stageExecutions: [
        {
          id: 'stage-brainstorm',
          stage: 'BRAINSTORM',
          status: 'COMPLETED',
          statusMessage: null,
          attempt: 1,
          output: { markdown: '# Spec' },
        },
        {
          id: 'stage-design',
          stage: 'DESIGN',
          status: 'WAITING_CONFIRMATION',
          statusMessage: null,
          attempt: 1,
          output: { html: '<div/>' },
        },
      ],
    });
    const postRollbackRun = createWorkflowRun({
      status: 'BRAINSTORM_PENDING',
      stageExecutions: [
        {
          id: 'stage-brainstorm-2',
          stage: 'BRAINSTORM',
          status: 'PENDING',
          statusMessage: '已回退到此阶段，请重新执行',
          attempt: 2,
          output: null,
        },
        {
          id: 'stage-design',
          stage: 'DESIGN',
          status: 'WAITING_CONFIRMATION',
          statusMessage: null,
          attempt: 1,
          output: { html: '<div/>' },
        },
      ],
    });
    vi.mocked(api.getWorkflowRun)
      .mockResolvedValueOnce(initialRun)
      .mockResolvedValue(postRollbackRun);
    vi.mocked(api.rollbackWorkflowToPreviousStage).mockResolvedValue(postRollbackRun);

    await renderPage();
    await selectBrainstormStep();

    const restartButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('重新构思'),
    );
    await act(async () => {
      restartButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    const confirmButton = Array.from(document.body.querySelectorAll('button')).find((button) =>
      button.textContent?.trim() === '确认',
    );
    expect(confirmButton).toBeTruthy();

    await act(async () => {
      confirmButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(api.rollbackWorkflowToPreviousStage).toHaveBeenCalledWith('workflow-1');
    expect(api.getWorkflowRun).toHaveBeenCalledTimes(2);

    const openLocalBrainstormButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('打开本地构思'),
    );
    expect(openLocalBrainstormButton).toBeTruthy();
    expect(openLocalBrainstormButton?.hasAttribute('disabled')).toBe(false);

    const brainstormStep = Array.from(container.querySelectorAll('.workflow-steps button')).find((button) =>
      button.textContent?.includes('产品构思'),
    );
    expect(brainstormStep?.firstElementChild?.className).toContain('border-primary/30');
  });

  it('shows OpenDesign guide before launching brainstorm and only launches on confirm', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'BRAINSTORM_PENDING',
        stageExecutions: [
          {
            id: 'stage-brainstorm',
            stage: 'BRAINSTORM',
            status: 'PENDING',
            statusMessage: '可生成产品简报，也可以跳过构思继续',
            attempt: 1,
            output: null,
          },
        ],
      }),
    );
    vi.mocked(api.retryOpenDesignBrainstormHandoff).mockResolvedValue({
      ticket: 'ticket-1',
      loopbackPort: 3847,
      workflow: createWorkflowRun({ status: 'BRAINSTORM_PENDING' }),
      handoff: { executionSessionId: 'session-1' } as never,
    });
    vi.mocked(probeFlowxLocal).mockResolvedValue(true);
    vi.mocked(launchOpenDesignLocal).mockResolvedValue({ opened: true });

    await renderPage();

    const openButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('打开本地构思'),
    );
    expect(openButton).toBeTruthy();

    await act(async () => {
      openButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(document.body.textContent).toContain('如何在 OpenDesign 中获取 FlowX 任务');
    expect(launchOpenDesignLocal).not.toHaveBeenCalled();
    expect(api.retryOpenDesignBrainstormHandoff).not.toHaveBeenCalled();

    const confirmButton = Array.from(document.body.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('继续打开 OpenDesign'),
    );
    expect(confirmButton).toBeTruthy();

    await act(async () => {
      confirmButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(api.retryOpenDesignBrainstormHandoff).toHaveBeenCalledWith('workflow-1');
    expect(probeFlowxLocal).toHaveBeenCalledWith(3847);
    expect(launchOpenDesignLocal).toHaveBeenCalledWith(
      { ticket: 'ticket-1', apiBaseUrl: 'http://127.0.0.1:3000' },
      3847,
    );
  });

  it('does not launch OpenDesign when guide is cancelled', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'DESIGN_PENDING',
        stageExecutions: [
          {
            id: 'stage-brainstorm',
            stage: 'BRAINSTORM',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 1,
            output: {
              brief: {
                expandedDescription: 'Expanded',
                userStories: [],
                edgeCases: [],
                successMetrics: [],
                openQuestions: [],
                assumptions: [],
                outOfScope: [],
              },
            },
          },
          {
            id: 'stage-design',
            stage: 'DESIGN',
            status: 'PENDING',
            statusMessage: '可生成设计方案，也可以跳过设计继续',
            attempt: 1,
            output: null,
          },
        ],
      }),
    );

    await renderPage();

    const openButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('打开本地 OpenDesign'),
    );
    expect(openButton).toBeTruthy();

    await act(async () => {
      openButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(document.body.textContent).toContain('如何在 OpenDesign 中获取 FlowX 任务');

    const cancelButton = Array.from(document.body.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('取消'),
    );
    expect(cancelButton).toBeTruthy();

    await act(async () => {
      cancelButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(launchOpenDesignLocal).not.toHaveBeenCalled();
    expect(api.retryOpenDesignHandoff).not.toHaveBeenCalled();
  });

  it('lets a Cursor workflow use Codex for AI review', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'REVIEW_PENDING',
      aiProvider: 'cursor',
      stageExecutions: [{
        id: 'stage-review', stage: 'AI_REVIEW', status: 'PENDING',
        statusMessage: null, attempt: 1, output: null,
      }],
    }));
    vi.mocked(api.runReview).mockResolvedValue(createWorkflowRun());

    await renderPage();

    const reviewStep = Array.from(container.querySelectorAll('.workflow-steps button')).find((button) =>
      button.textContent?.includes('AI 审查'),
    );
    expect(reviewStep).toBeTruthy();
    await act(async () => {
      reviewStep?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const runButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.trim() === '重新执行 AI 审查' && !button.disabled,
    );
    expect(runButton).toBeTruthy();
    await act(async () => {
      runButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const codexButton = Array.from(document.body.querySelectorAll('button')).find((button) =>
      button.textContent?.trim() === 'Codex',
    );
    expect(codexButton).toBeTruthy();
    await act(async () => {
      codexButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.runReview).toHaveBeenCalledWith('workflow-1', 'codex');
  });

  it('allows skipping AI review from the review stage', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'REVIEW_PENDING',
      stageExecutions: [{
        id: 'stage-review', stage: 'AI_REVIEW', status: 'PENDING',
        statusMessage: null, attempt: 1, output: null,
      }],
    }));
    vi.mocked(api.skipReview).mockResolvedValue(createWorkflowRun({ status: 'HUMAN_REVIEW_PENDING' }));

    await renderPage();
    const reviewStep = Array.from(container.querySelectorAll('.workflow-steps button')).find((button) =>
      button.textContent?.includes('AI 审查'),
    );
    await act(async () => {
      reviewStep?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const skipButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.trim() === '跳过 AI 审查' && !button.disabled,
    );
    expect(skipButton).toBeTruthy();
    await act(async () => {
      skipButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.skipReview).toHaveBeenCalledWith('workflow-1');
  });

  it('shows AI review actions immediately after execution completes without a review stage record', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'REVIEW_PENDING',
      currentStage: 'AI_REVIEW',
      reviewReport: undefined,
      stageExecutions: [{
        id: 'stage-execution', stage: 'EXECUTION', status: 'COMPLETED',
        statusMessage: null, attempt: 1, output: { patchSummary: '已完成开发' },
      }],
    }));
    vi.mocked(api.skipReview).mockResolvedValue(createWorkflowRun({ status: 'HUMAN_REVIEW_PENDING' }));

    await renderPage();

    const runButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.trim() === '执行 AI 审查' && !button.disabled,
    );
    const skipButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.trim() === '跳过 AI 审查' && !button.disabled,
    );
    expect(runButton).toBeTruthy();
    expect(skipButton).toBeTruthy();

    await act(async () => {
      skipButton?.click();
      await Promise.resolve();
    });
    expect(api.skipReview).toHaveBeenCalledWith('workflow-1');
  });

  it('starts workflow design from the design stage card', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'DESIGN_PENDING',
        stageExecutions: [
          {
            id: 'stage-brainstorm',
            stage: 'BRAINSTORM',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 1,
            output: { brief: { expandedDescription: 'Expanded', userStories: [], edgeCases: [], successMetrics: [], openQuestions: [], assumptions: [], outOfScope: [] } },
          },
          {
            id: 'stage-design',
            stage: 'DESIGN',
            status: 'PENDING',
            statusMessage: '可生成设计方案，也可以跳过设计继续',
            attempt: 1,
            output: null,
          },
        ],
      }),
    );
    vi.mocked(api.runDesign).mockResolvedValue(createWorkflowRun());

    await renderPage();

    const runButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('AI 生成设计方案'),
    );
    expect(runButton).toBeTruthy();

    await act(async () => {
      runButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.runDesign).toHaveBeenCalledWith('workflow-1');
  });

  it('shows imported requirement markdown as the brainstorm document', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'SPEC_PLAN_PENDING',
        currentStage: 'SPEC_PLAN',
        stageExecutions: [
          {
            id: 'brainstorm-1',
            stage: 'BRAINSTORM',
            status: 'COMPLETED',
            attempt: 1,
            output: {
              markdown: '# 需求说明\n\n用户可以创建事项',
              brief: { expandedDescription: '结构化简报（不应显示）' },
              source: 'prototype-import',
            },
          },
          { id: 'spec-1', stage: 'SPEC_PLAN', status: 'PENDING', attempt: 1, output: null },
        ],
      }),
    );

    await renderPage();
    await selectBrainstormStep();

    const text = container.textContent ?? '';
    expect(text).toContain('用户可以创建事项');
    expect(text).not.toContain('结构化简报（不应显示）');
  });

  it('shows design markdown without the structured design field tree', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'DESIGN_WAITING_CONFIRMATION',
        stageExecutions: [
          {
            id: 'stage-design',
            stage: 'DESIGN',
            status: 'WAITING_CONFIRMATION',
            statusMessage: null,
            attempt: 1,
            output: {
              markdown: '# 设计文档\n\n这是已确认的设计正文。',
              design: { overview: '结构化概览（不应显示）' },
              demo: { summary: '结构化 Demo（不应显示）' },
              surfaces: [],
            },
          },
        ],
      }),
    );

    await renderPage();

    const text = container.textContent ?? '';
    expect(text).toContain('这是已确认的设计正文。');
    expect(text).not.toContain('结构化概览（不应显示）');
    expect(text).not.toContain('结构化 Demo（不应显示）');
  });

  it('shows a design document empty state when markdown is missing', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'DESIGN_WAITING_CONFIRMATION',
        stageExecutions: [
          {
            id: 'stage-design',
            stage: 'DESIGN',
            status: 'WAITING_CONFIRMATION',
            statusMessage: null,
            attempt: 1,
            output: {
              design: { overview: '结构化概览（不应显示）' },
              demo: {},
              surfaces: [],
            },
          },
        ],
      }),
    );

    await renderPage();

    const text = container.textContent ?? '';
    expect(text).toContain('尚未提交设计文档');
    expect(text).not.toContain('结构化概览（不应显示）');
  });


  it('renders structured Spec & Plan document sections', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'SPEC_PLAN_WAITING_CONFIRMATION',
        stageExecutions: [
          {
            id: 'stage-1',
            stage: 'SPEC_PLAN',
            status: 'WAITING_CONFIRMATION',
            statusMessage: null,
            attempt: 1,
            output: sampleSpecPlanOutput,
          },
        ],
      }),
    );

    await renderPage();

    const text = container.textContent ?? '';
    expect(text).toContain('Spec · 目标');
    expect(text).toContain('修复登录流程');
    expect(text).toContain('Plan · 方案');
    expect(text).toContain('补齐前端错误提示与后端审计日志');
    expect(text).toContain('Notes · 检查项');
  });

  it('submits manual Spec & Plan edits through manualEditSpecPlan API', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'SPEC_PLAN_WAITING_CONFIRMATION',
        stageExecutions: [
          {
            id: 'stage-1',
            stage: 'SPEC_PLAN',
            status: 'WAITING_CONFIRMATION',
            statusMessage: null,
            attempt: 1,
            output: sampleSpecPlanOutput,
          },
        ],
      }),
    );
    vi.mocked(api.manualEditSpecPlan).mockResolvedValue(createWorkflowRun());

    await renderPage();

    const editButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('人工修改'),
    );
    expect(editButton).toBeTruthy();

    await act(async () => {
      editButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    const textarea = container.querySelector('textarea');
    expect(textarea).toBeTruthy();

    const editedOutput: SpecPlanOutput = {
      ...sampleSpecPlanOutput,
      spec: {
        ...sampleSpecPlanOutput.spec,
        goal: '修复登录流程（人工修订）',
      },
    };

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, JSON.stringify(editedOutput, null, 2));
      textarea?.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const saveButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('保存人工修改'),
    );
    expect(saveButton).toBeTruthy();

    await act(async () => {
      saveButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.manualEditSpecPlan).toHaveBeenCalledWith('workflow-1', editedOutput);
  });

  it('creates a test design after Spec & Plan is completed', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'EXECUTION_PENDING',
      stageExecutions: [
        {
          id: 'stage-brainstorm',
          stage: 'BRAINSTORM',
          status: 'COMPLETED',
          statusMessage: null,
          attempt: 1,
          output: { brief: {} },
        },
        {
          id: 'stage-design',
          stage: 'DESIGN',
          status: 'COMPLETED',
          statusMessage: null,
          attempt: 1,
          output: { design: {} },
        },
        {
          id: 'stage-1',
          stage: 'SPEC_PLAN',
          status: 'COMPLETED',
          statusMessage: null,
          attempt: 1,
          output: sampleSpecPlanOutput,
        },
        {
          id: 'stage-2',
          stage: 'EXECUTION',
          status: 'PENDING',
          statusMessage: null,
          attempt: 1,
          output: null,
        },
      ],
    }));
    vi.mocked(api.createTestDesign).mockResolvedValue({ id: 'test-design-1' } as never);

    await renderPage();

    const specPlanStep = Array.from(container.querySelectorAll('.workflow-steps button')).find((button) =>
      button.textContent?.includes('Spec & Plan'),
    );
    await act(async () => {
      specPlanStep?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    const testDesignButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.trim() === '测试设计',
    );
    expect(testDesignButton).toBeTruthy();
    expect(testDesignButton?.disabled).toBe(false);

    await act(async () => {
      testDesignButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.createTestDesign).toHaveBeenCalledWith({
      workspaceId: 'workspace-1',
      projectId: 'project-1',
      projectVersionId: 'version-1',
      workItemIds: ['req-1'],
      workflowRunIds: ['workflow-1'],
    });
  });

  it('shows direct test design and test submission entries in workflow quality context', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(createWorkflowRun({
      status: 'DONE',
      stageExecutions: [
        { id: 'stage-design', stage: 'DESIGN', status: 'COMPLETED', statusMessage: null, attempt: 1, output: { design: {} } },
        { id: 'stage-spec', stage: 'SPEC_PLAN', status: 'COMPLETED', statusMessage: null, attempt: 1, output: sampleSpecPlanOutput },
      ],
    }));

    await renderPage();

    expect(container.textContent).toContain('测试与质量');
    expect(container.textContent).toContain('生成测试用例');
    expect(container.textContent).toContain('发起提测');
    const submitButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.trim() === '发起提测',
    );
    expect(submitButton?.disabled).toBe(false);
  });

  it('confirms Spec & Plan and unlocks execution actions', async () => {
    const waitingRun = createWorkflowRun({
      status: 'SPEC_PLAN_WAITING_CONFIRMATION',
      stageExecutions: [
        {
          id: 'stage-1',
          stage: 'SPEC_PLAN',
          status: 'WAITING_CONFIRMATION',
          statusMessage: null,
          attempt: 1,
          output: sampleSpecPlanOutput,
        },
      ],
    });
    const executionReadyRun = createWorkflowRun({
      status: 'EXECUTION_PENDING',
      stageExecutions: [
        {
          id: 'stage-1',
          stage: 'SPEC_PLAN',
          status: 'COMPLETED',
          statusMessage: null,
          attempt: 1,
          output: sampleSpecPlanOutput,
        },
        {
          id: 'stage-2',
          stage: 'EXECUTION',
          status: 'PENDING',
          statusMessage: null,
          attempt: 1,
          output: null,
        },
      ],
    });

    vi.mocked(api.getWorkflowRun)
      .mockResolvedValueOnce(waitingRun)
      .mockResolvedValue(executionReadyRun);
    vi.mocked(api.confirmSpecPlan).mockResolvedValue(executionReadyRun);

    await renderPage();

    const confirmButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.trim() === '确认',
    );
    expect(confirmButton).toBeTruthy();

    await act(async () => {
      confirmButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(api.confirmSpecPlan).toHaveBeenCalledWith('workflow-1');

    const executionStep = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('开发执行'),
    );
    await act(async () => {
      executionStep?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    const runExecutionButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('云端执行'),
    );
    expect(runExecutionButton).toBeTruthy();
    expect(runExecutionButton?.hasAttribute('disabled')).toBe(false);
  });

  it('routes design confirmation into Spec & Plan pending stage', async () => {
    const designWaitingRun = createWorkflowRun({
      status: 'DESIGN_WAITING_CONFIRMATION',
      stageExecutions: [
        {
          id: 'stage-brainstorm',
          stage: 'BRAINSTORM',
          status: 'COMPLETED',
          statusMessage: null,
          attempt: 1,
          output: { markdown: '# Spec' },
        },
        {
          id: 'stage-design',
          stage: 'DESIGN',
          status: 'WAITING_CONFIRMATION',
          statusMessage: null,
          attempt: 1,
          output: { html: '<div/>' },
        },
      ],
    });
    const specPlanPendingRun = createWorkflowRun({
      status: 'SPEC_PLAN_PENDING',
      stageExecutions: [
        {
          id: 'stage-brainstorm',
          stage: 'BRAINSTORM',
          status: 'COMPLETED',
          statusMessage: null,
          attempt: 1,
          output: { markdown: '# Spec' },
        },
        {
          id: 'stage-design',
          stage: 'DESIGN',
          status: 'COMPLETED',
          statusMessage: null,
          attempt: 1,
          output: { html: '<div/>' },
        },
        {
          id: 'stage-spec-plan',
          stage: 'SPEC_PLAN',
          status: 'PENDING',
          statusMessage: null,
          attempt: 1,
          output: null,
        },
      ],
    });

    vi.mocked(api.getWorkflowRun)
      .mockResolvedValueOnce(designWaitingRun)
      .mockResolvedValue(specPlanPendingRun);
    vi.mocked(api.confirmWorkflowDesign).mockResolvedValue(specPlanPendingRun);

    await renderPage();

    const designStep = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('设计方案'),
    );
    await act(async () => {
      designStep?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    const confirmDesignButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('确认设计方案'),
    );
    expect(confirmDesignButton).toBeTruthy();

    await act(async () => {
      confirmDesignButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(api.confirmWorkflowDesign).toHaveBeenCalledWith('workflow-1');

    const specPlanStep = Array.from(container.querySelectorAll('.workflow-steps button')).find((button) =>
      button.textContent?.includes('Spec & Plan'),
    );
    expect(specPlanStep?.firstElementChild?.className).toContain('border-primary/30');

    const generateButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('生成 Spec & Plan'),
    );
    expect(generateButton).toBeTruthy();
    expect(generateButton?.hasAttribute('disabled')).toBe(false);
  });

  it('renders a persistent workflow review sidebar for waiting-confirmation stages', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'SPEC_PLAN_WAITING_CONFIRMATION',
        stageExecutions: [
          {
            id: 'stage-1',
            stage: 'SPEC_PLAN',
            status: 'WAITING_CONFIRMATION',
            statusMessage: null,
            attempt: 1,
            output: sampleSpecPlanOutput,
          },
        ],
      }),
    );

    await renderPage();

    const text = container.textContent ?? '';
    expect(text).toContain('工作流反馈区');
    expect(text).toContain('发送修改意见');
    expect(text).toContain('人工修改');
  });

  it('clears workflow feedback after a successful revise submit', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'SPEC_PLAN_WAITING_CONFIRMATION',
        stageExecutions: [
          {
            id: 'stage-1',
            stage: 'SPEC_PLAN',
            status: 'WAITING_CONFIRMATION',
            statusMessage: null,
            attempt: 1,
            output: sampleSpecPlanOutput,
          },
        ],
      }),
    );
    vi.mocked(api.reviseSpecPlan).mockResolvedValue(createWorkflowRun());

    await renderPage();

    const textarea = container.querySelector('textarea');
    expect(textarea).toBeTruthy();

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, '把任务拆分成前后端两块');
      textarea?.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const sendButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('发送修改意见'),
    );

    await act(async () => {
      sendButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.reviseSpecPlan).toHaveBeenCalledWith('workflow-1', '把任务拆分成前后端两块');
    expect((container.querySelector('textarea') as HTMLTextAreaElement | null)?.value).toBe('');
  });

  it('disables Spec & Plan reject when feedback is empty', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'SPEC_PLAN_WAITING_CONFIRMATION',
        stageExecutions: [
          {
            id: 'stage-1',
            stage: 'SPEC_PLAN',
            status: 'WAITING_CONFIRMATION',
            statusMessage: null,
            attempt: 1,
            output: sampleSpecPlanOutput,
          },
        ],
      }),
    );

    await renderPage();

    const rejectButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('驳回'),
    );
    expect(rejectButton).toBeTruthy();
    expect(rejectButton?.disabled).toBe(true);
  });

  it('submits Spec & Plan rejection with feedback body', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'SPEC_PLAN_WAITING_CONFIRMATION',
        stageExecutions: [
          {
            id: 'stage-1',
            stage: 'SPEC_PLAN',
            status: 'WAITING_CONFIRMATION',
            statusMessage: null,
            attempt: 1,
            output: sampleSpecPlanOutput,
          },
        ],
      }),
    );
    vi.mocked(api.rejectSpecPlan).mockResolvedValue(createWorkflowRun());

    await renderPage();

    const textarea = container.querySelector('textarea');
    expect(textarea).toBeTruthy();

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, '方案范围过大，需缩小');
      textarea?.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const rejectButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('驳回'),
    );
    expect(rejectButton).toBeTruthy();
    expect(rejectButton?.disabled).toBe(false);

    await act(async () => {
      rejectButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    expect(api.rejectSpecPlan).toHaveBeenCalledWith('workflow-1', '方案范围过大，需缩小');
  });

  it('keeps stale review findings actionable while allowing manual rerun from human review pending', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'HUMAN_REVIEW_PENDING',
        stageExecutions: [
          {
            id: 'stage-1',
            stage: 'SPEC_PLAN',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 1,
            output: { tasks: ['补齐登录错误提示'] },
          },
          {
            id: 'stage-2',
            stage: 'SPEC_PLAN',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 1,
            output: { summary: '补齐登录失败链路' },
          },
          {
            id: 'stage-3',
            stage: 'EXECUTION',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 2,
            output: { patchSummary: '修复两条审查问题' },
          },
          {
            id: 'stage-4',
            stage: 'AI_REVIEW',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 1,
            output: { suggestions: ['补充错误码处理'] },
          },
        ],
        reviewFindings: [
          {
            id: 'finding-1',
            sourceType: 'suggestion',
            sourceIndex: 0,
            type: 'SUGGESTION',
            title: '补充错误码处理',
            description: '登录失败时需要展示更明确的错误原因。',
            severity: 'MEDIUM',
            status: 'OPEN',
            impactScope: [],
            convertedWorkItemId: null,
            convertedBugId: null,
          },
        ],
      }),
    );

    await renderPage();

    const aiReviewStep = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('AI 审查'),
    );

    await act(async () => {
      aiReviewStep?.click();
      await Promise.resolve();
    });

    const text = container.textContent ?? '';
    expect(text).toContain('当前展示的是上一轮 AI 审查结果');
    expect(text).toContain('重新执行 AI 审查');
    expect(text).toContain('立即修复');
  });

  it('disables fix action for findings that are already fixed pending review', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'HUMAN_REVIEW_PENDING',
        stageExecutions: [
          {
            id: 'stage-1',
            stage: 'EXECUTION',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 2,
            output: { patchSummary: '修复审查问题' },
          },
          {
            id: 'stage-2',
            stage: 'AI_REVIEW',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 1,
            output: { suggestions: ['补充错误码处理'] },
          },
        ],
        reviewFindings: [
          {
            id: 'finding-1',
            sourceType: 'suggestion',
            sourceIndex: 0,
            type: 'SUGGESTION',
            title: '补充错误码处理',
            description: '登录失败时需要展示更明确的错误原因。',
            severity: 'MEDIUM',
            status: 'FIXED_PENDING_REVIEW',
            impactScope: [],
            convertedWorkItemId: null,
            convertedBugId: null,
          },
        ],
      }),
    );

    await renderPage();

    const aiReviewStep = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('AI 审查'),
    );

    await act(async () => {
      aiReviewStep?.click();
      await Promise.resolve();
    });

    const fixButton = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('立即修复'),
    );

    expect(container.textContent).toContain('已修复待验证');
    expect(fixButton?.hasAttribute('disabled')).toBe(true);
  });

  it('renders the workflow review sidebar for execution while keeping diff review on the left', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'REVIEW_PENDING',
        codeExecution: {
          patchSummary: '已完成登录错误处理与重试',
          changedFiles: ['apps/web/src/pages/LoginPage.tsx'],
          codeChanges: [],
          diffArtifacts: [
            {
              repository: 'flowx-web',
              branch: 'codex/fix-login',
              localPath: '/tmp/flowx-web',
              diffStat: '1 file changed',
              diffText: 'diff --git a/apps/web/src/pages/LoginPage.tsx b/apps/web/src/pages/LoginPage.tsx\n+const ok = true;',
              untrackedFiles: [],
            },
          ],
          status: 'COMPLETED',
        },
        stageExecutions: [
          {
            id: 'stage-1',
            stage: 'EXECUTION',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 1,
            output: { patchSummary: '已完成登录错误处理与重试' },
          },
        ],
      }),
    );

    await renderPage();
    const executionStep = Array.from(container.querySelectorAll('.workflow-steps button')).find((button) =>
      button.textContent?.includes('开发执行'),
    );
    await act(async () => {
      executionStep?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });

    const text = container.textContent ?? '';

    expect(text).toContain('工作流反馈区');
    expect(text).toContain('发送修改意见');
    expect(text).toContain('代码变更审查');
  });

  it('renders the workflow review sidebar for review and keeps findings on the left', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'HUMAN_REVIEW_PENDING',
        stageExecutions: [
          {
            id: 'stage-1',
            stage: 'EXECUTION',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 2,
            output: { patchSummary: '修复审查问题' },
          },
          {
            id: 'stage-2',
            stage: 'AI_REVIEW',
            status: 'WAITING_CONFIRMATION',
            statusMessage: null,
            attempt: 1,
            output: { suggestions: ['补充错误码处理'] },
          },
        ],
        reviewFindings: [
          {
            id: 'finding-1',
            sourceType: 'suggestion',
            sourceIndex: 0,
            type: 'SUGGESTION',
            title: '补充错误码处理',
            description: '登录失败时需要展示更明确的错误原因。',
            severity: 'MEDIUM',
            status: 'OPEN',
            impactScope: [],
            convertedWorkItemId: null,
            convertedBugId: null,
          },
        ],
      }),
    );

    await renderPage();

    const aiReviewStep = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('AI 审查'),
    );

    await act(async () => {
      aiReviewStep?.click();
      await Promise.resolve();
    });

    const text = container.textContent ?? '';

    expect(text).toContain('工作流反馈区');
    expect(text).toContain('通过');
    expect(text).toContain('AI 审查结果');
    expect(text).toContain('立即修复');
    expect(text).not.toContain('返工');
    expect(text).not.toContain('回滚');
  });

  it('shows human review decisions when the workflow focuses the human review stage', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'HUMAN_REVIEW_PENDING',
        reviewReport: {
          id: 'review-1',
          issues: ['当前人工修订的问题'],
          bugs: [],
          missingTests: [],
          suggestions: [],
          impactScope: [],
          status: 'WAITING_HUMAN_REVIEW',
        },
        stageExecutions: [
          {
            id: 'stage-execution',
            stage: 'EXECUTION',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 1,
            output: { patchSummary: '已完成开发' },
          },
          {
            id: 'stage-review',
            stage: 'AI_REVIEW',
            status: 'COMPLETED',
            statusMessage: null,
            attempt: 1,
            output: { suggestions: ['补充错误码处理'] },
          },
        ],
      }),
    );
    vi.mocked(api.decideHumanReview).mockResolvedValue(createWorkflowRun({ status: 'DONE' }));
    vi.mocked(api.manualEditReview).mockResolvedValue(createWorkflowRun({ status: 'HUMAN_REVIEW_PENDING' }));
    vi.mocked(api.syncReviewFindings).mockResolvedValue([]);

    await renderPage();

    const text = container.textContent ?? '';
    expect(text).toContain('人工评审');
    expect(text).toContain('人工评审待人工确认');
    expect(text).toContain('通过');
    expect(text).toContain('返工');
    expect(text).toContain('回滚');

    const editButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '人工修改' && !button.disabled,
    );
    expect(editButton).toBeTruthy();

    await act(async () => {
      editButton?.click();
      await Promise.resolve();
    });

    const textarea = container.querySelector('textarea');
    expect(textarea?.value).toContain('issues');
    expect(textarea?.value).toContain('当前人工修订的问题');
    const editedReview = {
      issues: ['补充错误码处理'],
      bugs: [],
      missingTests: [],
      suggestions: [],
      impactScope: ['登录模块'],
    };

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, JSON.stringify(editedReview, null, 2));
      textarea?.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const saveButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '保存人工修改',
    );
    expect(saveButton).toBeTruthy();

    await act(async () => {
      saveButton?.click();
      await Promise.resolve();
    });

    expect(api.manualEditReview).toHaveBeenCalledWith('workflow-1', editedReview);

    const acceptButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '通过' && !button.disabled,
    );
    expect(acceptButton).toBeTruthy();

    await act(async () => {
      acceptButton?.click();
      await Promise.resolve();
    });

    expect(api.decideHumanReview).toHaveBeenCalledWith('workflow-1', 'accept');
  });


  it('claims local execution and launches Cursor through flowx-local', async () => {
    const localExecution = createWorkflowRun({
      status: 'EXECUTION_RUNNING',
      stageExecutions: [
        {
          id: 'execution-1',
          stage: 'EXECUTION',
          status: 'RUNNING',
          statusMessage: null,
          attempt: 1,
          input: { executor: 'LOCAL' },
          output: null,
        },
      ],
    });
    vi.mocked(api.getWorkflowRun)
      .mockResolvedValueOnce(
        createWorkflowRun({
          status: 'EXECUTION_PENDING',
          stageExecutions: [
            {
              id: 'execution-1',
              stage: 'EXECUTION',
              status: 'PENDING',
              statusMessage: null,
              attempt: 0,
              output: null,
            },
          ],
        }),
      )
      .mockResolvedValue(localExecution);
    vi.mocked(api.claimLocalExecution).mockResolvedValue({
      workflow: localExecution,
      handoff: { repositories: [] },
    } as never);
    vi.mocked(api.issueLocalLaunchTicket).mockResolvedValue({
      ticket: 'ticket-1',
      expiresAt: '2026-07-16T12:00:00.000Z',
      loopbackPort: 3920,
    });
    vi.mocked(api.getLocalHandoff).mockResolvedValue({ repositories: [] } as never);
    probeFlowxLocal.mockResolvedValue(true);
    launchFlowxLocal.mockResolvedValue({
      ok: true,
      gitRoot: '/tmp/flowx',
      ide: 'cursor',
      prefilled: true,
      promptPath: '/tmp/flowx/.flowx/prompt.md',
    });

    await renderPage();

    const executionStep = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('开发执行'),
    );
    await act(async () => {
      executionStep?.click();
      await Promise.resolve();
    });

    const launchButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '本地启动',
    );
    expect(launchButton).toBeTruthy();

    await act(async () => {
      launchButton?.click();
      await Promise.resolve();
    });

    const cursorButton = Array.from(document.body.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Cursor',
    );
    expect(cursorButton).toBeTruthy();

    await act(async () => {
      cursorButton?.click();
      await Promise.resolve();
    });

    expect(api.claimLocalExecution).toHaveBeenCalledWith('workflow-1');
    expect(api.issueLocalLaunchTicket).toHaveBeenCalledWith('workflow-1');
    expect(probeFlowxLocal).toHaveBeenCalledWith(3920);
    expect(launchFlowxLocal).toHaveBeenCalledWith(
      { ticket: 'ticket-1', ide: 'cursor', apiBaseUrl: 'http://127.0.0.1:3000' },
      3920,
    );
  });

  it('launches WorkBuddy through flowx-local', async () => {
    const localExecution = createWorkflowRun({
      status: 'EXECUTION_RUNNING',
      stageExecutions: [
        {
          id: 'execution-1',
          stage: 'EXECUTION',
          status: 'RUNNING',
          statusMessage: null,
          attempt: 1,
          input: { executor: 'LOCAL' },
          output: null,
        },
      ],
    });
    vi.mocked(api.getWorkflowRun)
      .mockResolvedValueOnce(
        createWorkflowRun({
          status: 'EXECUTION_PENDING',
          stageExecutions: [
            {
              id: 'execution-1',
              stage: 'EXECUTION',
              status: 'PENDING',
              statusMessage: null,
              attempt: 0,
              output: null,
            },
          ],
        }),
      )
      .mockResolvedValue(localExecution);
    vi.mocked(api.claimLocalExecution).mockResolvedValue({
      workflow: localExecution,
      handoff: { repositories: [] },
    } as never);
    vi.mocked(api.issueLocalLaunchTicket).mockResolvedValue({
      ticket: 'ticket-1',
      expiresAt: '2026-07-16T12:00:00.000Z',
      loopbackPort: 3920,
    });
    vi.mocked(api.getLocalHandoff).mockResolvedValue({ repositories: [] } as never);
    probeFlowxLocal.mockResolvedValue(true);
    launchFlowxLocal.mockResolvedValue({
      ok: true,
      gitRoot: '/tmp/flowx',
      ide: 'workbuddy',
      opened: false,
      prefilled: false,
      promptPath: '/tmp/flowx/.flowx/prompt.md',
    });

    await renderPage();

    const executionStep = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('开发执行'),
    );
    await act(async () => {
      executionStep?.click();
      await Promise.resolve();
    });

    const launchButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === '本地启动',
    );
    expect(launchButton).toBeTruthy();

    await act(async () => {
      launchButton?.click();
      await Promise.resolve();
    });

    const workbuddyButton = Array.from(document.body.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'WorkBuddy',
    );
    expect(workbuddyButton).toBeTruthy();

    await act(async () => {
      workbuddyButton?.click();
      await Promise.resolve();
    });

    expect(launchFlowxLocal).toHaveBeenCalledWith(
      { ticket: 'ticket-1', ide: 'workbuddy', apiBaseUrl: 'http://127.0.0.1:3000' },
      3920,
    );
    expect(toastSuccess).toHaveBeenCalledWith('提示词已生成，但未打开 WorkBuddy');
  });

  it('shows curl install instructions for local agent setup', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'EXECUTION_RUNNING',
        stageExecutions: [
          {
            id: 'execution-1',
            stage: 'EXECUTION',
            status: 'RUNNING',
            statusMessage: null,
            attempt: 1,
            input: { executor: 'LOCAL' },
            output: null,
          },
        ],
      }),
    );
    vi.mocked(api.getLocalHandoff).mockResolvedValue({
      repositories: [
        {
          workflowRepositoryId: 'repo-1',
          name: 'flowx-web',
          workingBranch: 'codex/fix-login',
          baseBranch: 'main',
          suggestedCommitMessage: 'fix: login error handling',
          checkout: {
            fetch: 'git fetch origin',
            checkout: 'git checkout codex/fix-login',
            push: 'git push origin codex/fix-login',
          },
        },
      ],
    } as never);

    await renderPage();

    const executionStep = Array.from(container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('开发执行'),
    );
    await act(async () => {
      executionStep?.click();
      await Promise.resolve();
    });

    await act(async () => {
      await Promise.resolve();
    });

    const text = container.textContent ?? '';
    expect(text).toContain('本地执行指引');
    expect(text).toContain('curl -fsSL');
    expect(text).toContain('/install');
    expect(text).toContain('irm');
    expect(text).toContain('/install.ps1');
    expect(text).toContain('flowx-local login');
    expect(text).not.toContain('pnpm --filter flowx-local');
  });

  it('shows the execution session panel when a local handoff provides a session id', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'EXECUTION_RUNNING',
        stageExecutions: [
          {
            id: 'execution-1',
            stage: 'EXECUTION',
            status: 'RUNNING',
            statusMessage: null,
            attempt: 1,
            input: { executor: 'LOCAL' },
            output: null,
          },
        ],
      }),
    );
    vi.mocked(api.getLocalHandoff).mockResolvedValue({
      executionSessionId: 'session-1',
      repositories: [],
    } as never);
    vi.mocked(api.getExecutionSession).mockResolvedValue({
      id: 'session-1',
      workflowRunId: 'workflow-1',
      status: 'RUNNING',
      executorType: 'LOCAL',
      sourceTool: 'cursor',
      protocolVersion: '1.0',
      traceId: 'trace-123',
      createdAt: '2026-07-23T07:00:00.000Z',
      updatedAt: '2026-07-23T08:00:00.000Z',
    });
    vi.mocked(api.listExecutionSessionEvidence).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 });
    vi.mocked(api.listExecutionSessionEvents).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 });

    await renderPage();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('运行状态');
    expect(container.textContent).toContain('查看完整运行');
    expect(api.getExecutionSession).toHaveBeenCalledWith('session-1');
    expect(api.listExecutionSessionEvidence).toHaveBeenCalledWith('session-1', expect.objectContaining({ page: 1, pageSize: 20 }));
  });

  it('hides the execution session panel when the local handoff has no session id', async () => {
    vi.mocked(api.getWorkflowRun).mockResolvedValue(
      createWorkflowRun({
        status: 'EXECUTION_RUNNING',
        stageExecutions: [
          {
            id: 'execution-1',
            stage: 'EXECUTION',
            status: 'RUNNING',
            statusMessage: null,
            attempt: 1,
            input: { executor: 'LOCAL' },
            output: null,
          },
        ],
      }),
    );
    vi.mocked(api.getLocalHandoff).mockResolvedValue({ repositories: [] } as never);

    await renderPage();
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).not.toContain('执行会话');
    expect(api.getExecutionSession).not.toHaveBeenCalled();
  });
});

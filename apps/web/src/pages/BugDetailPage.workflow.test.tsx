// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { ConfirmProvider } from '../components/ConfirmDialog';
import type { OnlineAiProviders } from '../types';
import { BugDetailPage } from './BugDetailPage';

const onlineAi = vi.hoisted(() => ({ current: null as OnlineAiProviders | null }));
vi.mock('../api', () => ({
  api: { getBug: vi.fn(), getBugs: vi.fn(), getWorkspaceRepositories: vi.fn(), startBugFixWorkflow: vi.fn(), listProjectLabels: vi.fn() },
  getBugScreenshotUrl: () => '',
}));
vi.mock('../components/ExecutionPlanPanel', () => ({ ExecutionPlanPanel: () => null }));
vi.mock('../components/ui/toast', () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));
vi.mock('../online-ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../online-ai')>()),
  useOnlineAiProviders: () => onlineAi.current,
}));

const page = <T,>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 20, totalPages: 1 });
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(api.getBug).mockResolvedValue({ id: 'bug-1', projectId: 'p1', workspaceId: 'w1', kind: 'BUG', title: '登录失败', description: '返回 500', status: 'OPEN', priority: 'MEDIUM', severity: 'MEDIUM', updatedAt: 'v1', project: { id: 'p1', name: '项目' }, workspace: { id: 'w1', name: '工作区' } } as never);
  vi.mocked(api.getBugs).mockResolvedValue(page([]) as never);
  vi.mocked(api.listProjectLabels).mockResolvedValue(page([]) as never);
  vi.mocked(api.getWorkspaceRepositories).mockResolvedValue(page([{ id: 'repo-1', name: 'web' }]) as never);
  vi.mocked(api.startBugFixWorkflow).mockResolvedValue({ workflowRun: { id: 'run-1' } } as never);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

const button = (text: string) => Array.from(document.querySelectorAll('button')).find((item) => item.textContent === text);

it.each([
  ['未配置在线 AI', { defaultProvider: null, onlineAvailable: false, providers: [] }, undefined],
  ['已配置在线 AI', { defaultProvider: 'codex', onlineAvailable: true, providers: [{ id: 'codex', label: 'Codex' }] }, 'codex'],
] as Array<[string, OnlineAiProviders, string | undefined]>)('%s 时只启动缺陷工作流', async (_label, policy, aiProvider) => {
  onlineAi.current = policy;
  await act(async () => root.render(<ConfirmProvider><MemoryRouter initialEntries={['/bugs/bug-1']}><Routes>
    <Route path="/bugs/:bugId" element={<BugDetailPage />} />
    <Route path="/workflow-runs/:id" element={<p>工作流详情</p>} />
  </Routes></MemoryRouter></ConfirmProvider>));
  await act(async () => { button('发起修复工作流')!.click(); });
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain('可选择本地或云端执行');
  await act(async () => { dialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(); });
  expect(button('确认启动')?.disabled).toBe(false);
  await act(async () => { button('确认启动')!.click(); });
  expect(api.startBugFixWorkflow).toHaveBeenCalledWith('bug-1', { repositoryIds: ['repo-1'], aiProvider });
  expect(container.textContent).toBe('工作流详情');
});

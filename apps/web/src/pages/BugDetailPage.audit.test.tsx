// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { ConfirmProvider } from '../components/ConfirmDialog';
import { BugDetailPage } from './BugDetailPage';

vi.mock('../api', () => ({
  api: { getBug: vi.fn(), getBugs: vi.fn(), updateBug: vi.fn(), listProjectLabels: vi.fn() },
  getBugScreenshotUrl: () => '',
}));
vi.mock('../components/ui/toast', () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));
vi.mock('../online-ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../online-ai')>()),
  useOnlineAiProviders: () => null,
}));

const empty = { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 };
const bug = {
  id: 'bug-1', projectId: 'p1', workspaceId: 'w1', title: '登录失败', description: '返回 500', status: 'OPEN', priority: 'MEDIUM',
  creatorName: '创建丙', createdAt: new Date(2026, 11, 28, 9, 0).toISOString(), updatedAt: new Date(2026, 11, 29, 10, 0).toISOString(),
};
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(api.getBug).mockResolvedValue(bug);
  vi.mocked(api.getBugs).mockResolvedValue(empty);
  vi.mocked(api.listProjectLabels).mockResolvedValue(empty);
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.clearAllMocks(); });

it('详情展示创建者和时间，保存后刷新更新时间', async () => {
  vi.mocked(api.updateBug).mockResolvedValue({ ...bug, updatedAt: new Date(2026, 11, 30, 16, 5).toISOString() });
  await act(async () => root.render(<ConfirmProvider><MemoryRouter initialEntries={['/bugs/bug-1']}><Routes>
    <Route path="/bugs/:bugId" element={<BugDetailPage />} />
  </Routes></MemoryRouter></ConfirmProvider>));
  const audit = () => Array.from(container.querySelector('aside dl:last-child')!.children).map(row => row.textContent);
  expect(audit()).toEqual(['创建者创建丙', '创建时间2026/12/28 09:00', '更新时间2026/12/29 10:00']);
  await act(async () => { container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(); });
  expect(vi.mocked(api.updateBug).mock.calls[0][1]).not.toHaveProperty('creatorName');
  expect(audit()).toEqual(['创建者创建丙', '创建时间2026/12/28 09:00', '更新时间2026/12/30 16:05']);
});

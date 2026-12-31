// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { ConfirmProvider } from '../components/ConfirmDialog';
import type { WorkItemComment } from '../types';
import { BugDetailPage } from './BugDetailPage';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('../api', () => ({
  api: { getBug: vi.fn(), getBugs: vi.fn(), listProjectLabels: vi.fn(), getBugComments: vi.fn(), createBugComment: vi.fn(), deleteBugComment: vi.fn() },
  getBugScreenshotUrl: () => '',
}));
vi.mock('../components/ui/toast', () => ({ useToast: () => toast }));
vi.mock('../online-ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../online-ai')>()),
  useOnlineAiProviders: () => null,
}));

const empty = { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 };
const comment = (id: string, content: string, canDelete?: boolean): WorkItemComment => ({
  id, content, canDelete, createdByName: `作者${id}`, createdAt: '2026-12-30T02:00:00.000Z', updatedAt: '2026-12-30T02:00:00.000Z',
});
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(api.getBug).mockResolvedValue({ id: 'bug-1', projectId: 'p1', workspaceId: 'w1', title: '登录失败', description: '返回 500', status: 'OPEN', priority: 'MEDIUM' });
  vi.mocked(api.getBugs).mockResolvedValue(empty);
  vi.mocked(api.listProjectLabels).mockResolvedValue(empty);
  vi.mocked(api.getBugComments).mockResolvedValue([comment('1', '我的评论', true)]);
  vi.mocked(api.deleteBugComment).mockResolvedValue({ ok: true });
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.resetAllMocks(); });

async function render() {
  await act(async () => root.render(<ConfirmProvider><MemoryRouter initialEntries={['/bugs/bug-1']}><Routes>
    <Route path="/bugs/:bugId" element={<BugDetailPage />} />
  </Routes></MemoryRouter></ConfirmProvider>));
}
const deleteButtons = () => Array.from(container.querySelectorAll<HTMLButtonElement>('button[aria-label^="删除"]'));
const click = (element: HTMLElement) => act(async () => { element.click(); });
const dialogButton = (text: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(item => item.textContent === text)!;

it('只为服务端允许删除的评论显示删除入口', async () => {
  vi.mocked(api.getBugComments).mockResolvedValue([comment('1', '我的评论', true), comment('2', '他人评论', false), comment('3', '旧接口评论')]);
  await render();
  expect(deleteButtons().map(button => button.getAttribute('aria-label'))).toEqual(['删除作者1的评论']);
});

it('确认后删除评论，取消时不调用接口', async () => {
  await render();
  await click(deleteButtons()[0]);
  expect(document.querySelector('[role="dialog"]')!.textContent).toContain('我的评论');
  await click(dialogButton('取消'));
  expect(api.deleteBugComment).not.toHaveBeenCalled();
  await click(deleteButtons()[0]);
  await click(dialogButton('删除评论'));
  expect(api.deleteBugComment).toHaveBeenCalledWith('bug-1', '1');
  expect(container.textContent).not.toContain('我的评论');
  expect(container.textContent).toContain('还没有评论。');
  expect(toast.success).toHaveBeenCalledWith('评论已删除');
});

it('删除中禁用按钮，失败后保留评论并可重试', async () => {
  let fail!: (error: Error) => void;
  vi.mocked(api.deleteBugComment).mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  await render();
  await click(deleteButtons()[0]);
  await click(dialogButton('删除评论'));
  expect(deleteButtons()[0].disabled).toBe(true);
  await act(async () => fail(new Error('网络异常')));
  expect(toast.error).toHaveBeenCalledWith('网络异常');
  expect(container.textContent).toContain('我的评论');
  expect(deleteButtons()[0].disabled).toBe(false);
});

it('刚发表的评论可以直接删除', async () => {
  vi.mocked(api.getBugComments).mockResolvedValue([]);
  vi.mocked(api.createBugComment).mockResolvedValue(comment('9', '新评论', true));
  await render();
  const input = container.querySelector<HTMLTextAreaElement>('textarea[placeholder="补充处理进展或验证结果"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '新评论');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click(Array.from(container.querySelectorAll('button')).find(button => button.textContent === '发表评论')!);
  expect(api.createBugComment).toHaveBeenCalledWith('bug-1', '新评论');
  expect(deleteButtons()).toHaveLength(1);
});

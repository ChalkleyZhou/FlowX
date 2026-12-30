// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { ConfirmProvider } from '../components/ConfirmDialog';
import type { Bug } from '../types';
import { BugDetailPage } from './BugDetailPage';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('../api', () => ({
  api: { getBug: vi.fn(), getBugs: vi.fn(), updateBug: vi.fn(), updateBugStatus: vi.fn(), listProjectLabels: vi.fn(), listProjectVersions: vi.fn(), getOrganizationMembers: vi.fn() },
  getBugScreenshotUrl: () => '',
}));
vi.mock('../components/ui/toast', () => ({ useToast: () => toast }));
vi.mock('../online-ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../online-ai')>()),
  useOnlineAiProviders: () => null,
}));

const page = <T,>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 20, totalPages: 1 });
const members = [{ id: 'u1', displayName: '甲' }, { id: 'u2', displayName: '乙' }, { id: 'u3', displayName: '丙' }];
const versions = [{ id: 'v-a', name: '1.0' }, { id: 'v-b', name: '2.0' }];
const base: Bug = {
  id: 'bug-1', projectId: 'p1', workspaceId: 'w1', title: '登录失败', description: '返回 500', status: 'OPEN', priority: 'MEDIUM', severity: 'MEDIUM',
  updatedAt: 't1', versionId: 'v-a', version: versions[0], ownerUserId: 'u1', ownerUser: members[0], labels: [],
  members: [{ role: 'VERIFIER', user: members[0] }],
};

let server: Bug;
let revision: number;
let root: Root;
let container: HTMLDivElement;

function apply(payload: Parameters<typeof api.updateBug>[1]): Bug {
  const { verifierUserId, participantUserIds, labelIds: _labels, screenshots: _shots, ...fields } = payload;
  const member = (id: string) => members.find(item => item.id === id)!;
  let next = server.members ?? [];
  if (verifierUserId !== undefined) next = [...next.filter(item => item.role !== 'VERIFIER'), ...(verifierUserId ? [{ role: 'VERIFIER', user: member(verifierUserId) }] : [])];
  if (participantUserIds) next = [...next.filter(item => item.role !== 'PARTICIPANT'), ...participantUserIds.map(id => ({ role: 'PARTICIPANT', user: member(id) }))];
  server = { ...server, ...fields, members: next, updatedAt: `t${++revision}` };
  server.ownerUser = server.ownerUserId ? member(server.ownerUserId) : null;
  server.version = versions.find(item => item.id === server.versionId) ?? null;
  return server;
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Element.prototype.scrollIntoView = vi.fn();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  server = base;
  revision = 1;
  vi.mocked(api.getBug).mockImplementation(async () => server);
  vi.mocked(api.getBugs).mockResolvedValue(page([]));
  vi.mocked(api.listProjectLabels).mockResolvedValue(page([]));
  vi.mocked(api.listProjectVersions).mockResolvedValue(page(versions) as never);
  vi.mocked(api.getOrganizationMembers).mockResolvedValue(page(members));
  vi.mocked(api.updateBug).mockImplementation(async (_id, payload) => apply(payload));
  vi.mocked(api.updateBugStatus).mockImplementation(async (_id, payload) => apply(payload));
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.clearAllMocks(); });

const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
async function render() {
  await act(async () => root.render(<StrictMode><ConfirmProvider><MemoryRouter initialEntries={['/bugs/bug-1']}><Routes>
    <Route path="/bugs/:bugId" element={<BugDetailPage />} />
  </Routes></MemoryRouter></ConfirmProvider></StrictMode>));
  await settle();
}
const control = (label: string) => container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
const click = (element: HTMLElement) => act(async () => { element.click(); });
const button = (text: string) => Array.from(container.querySelectorAll('button')).find(item => item.textContent === text)!;
const saveState = () => container.querySelector('[data-testid="bug-meta-save-state"]')!.textContent;
async function choose(label: string, option: string) {
  await click(control(label));
  await settle();
  await click(Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(item => item.textContent?.trim() === option)!);
  await settle();
}
const participant = (name: string) => Array.from(container.querySelectorAll('aside label')).find(item => item.textContent === name)!.querySelector('input')!;
function deferNextUpdate() {
  let release!: () => void;
  let fail!: (error: Error) => void;
  vi.mocked(api.updateBug).mockImplementationOnce((_id, payload) => new Promise((resolve, reject) => {
    release = () => resolve(apply(payload));
    fail = reject;
  }));
  return { release: () => act(async () => release()), fail: (error: Error) => act(async () => fail(error)) };
}

it.each([
  ['发布版本', '2.0', { versionId: 'v-b' }],
  ['发布版本', '未挂版本', { versionId: null }],
  ['负责人', '乙', { ownerUserId: 'u2' }],
  ['负责人', '未指定负责人', { ownerUserId: null }],
  ['验证者', '未指定验证者', { verifierUserId: null }],
  ['优先级', '高', { priority: 'HIGH' }],
  ['严重级别', '严重', { severity: 'CRITICAL' }],
])('%s 改为 %s 后只提交该字段', async (label, option, expected) => {
  await render();
  expect(saveState()).toBe('修改后自动保存');
  await choose(label, option);
  expect(vi.mocked(api.updateBug).mock.calls).toEqual([['bug-1', { ...expected, updatedAt: 't1' }]]);
  expect(saveState()).toBe('已保存');
  expect(control(label).textContent).toContain(option);
});

it('重复选择当前值不发请求', async () => {
  await render();
  await choose('负责人', '甲');
  expect(api.updateBug).not.toHaveBeenCalled();
});

it('参与人在收起选择框时合并提交一次', async () => {
  await render();
  await click(control('参与人'));
  await click(participant('乙'));
  await click(participant('乙'));
  await click(control('参与人'));
  expect(api.updateBug).not.toHaveBeenCalled();

  await click(control('参与人'));
  await click(participant('乙'));
  await click(participant('丙'));
  expect(api.updateBug).not.toHaveBeenCalled();
  await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
  expect(vi.mocked(api.updateBug).mock.calls).toEqual([['bug-1', { participantUserIds: ['u2', 'u3'], updatedAt: 't1' }]]);
});

it('连续修改、状态切换和正文保存串行执行并沿用最新 updatedAt', async () => {
  await render();
  const title = container.querySelector<HTMLInputElement>('#bug-title')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, '未保存标题');
    title.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const first = deferNextUpdate();
  await choose('负责人', '乙');
  expect(saveState()).toBe('保存中…');
  expect(control('负责人').textContent).toContain('乙');
  await choose('优先级', '高');
  await choose('修改缺陷状态', '已确认');
  expect(api.updateBug).toHaveBeenCalledTimes(1);
  expect(api.updateBugStatus).not.toHaveBeenCalled();

  await first.release();
  await settle();
  expect(vi.mocked(api.updateBug).mock.calls[1]).toEqual(['bug-1', { priority: 'HIGH', updatedAt: 't2' }]);
  expect(api.updateBugStatus).toHaveBeenCalledWith('bug-1', { status: 'CONFIRMED', updatedAt: 't3' });
  expect(title.value).toBe('未保存标题');

  await click(button('保存变更'));
  expect(vi.mocked(api.updateBug).mock.calls[2][1]).toEqual({ title: '未保存标题', description: '返回 500', reproductionSteps: [], updatedAt: 't4' });
});

it('保存失败保留选择，可重试或还原', async () => {
  await render();
  vi.mocked(api.updateBug).mockRejectedValueOnce(new Error('网络异常'));
  await choose('优先级', '高');
  expect(saveState()).toBe('保存失败');
  expect(container.textContent).toContain('网络异常');
  expect(control('优先级').textContent).toBe('高');
  await click(button('重试'));
  expect(saveState()).toBe('已保存');
  expect(server.priority).toBe('HIGH');

  vi.mocked(api.updateBug).mockRejectedValueOnce(new Error('网络异常'));
  await choose('优先级', '低');
  await click(button('还原'));
  expect(control('优先级').textContent).toBe('高');
  expect(api.updateBug).toHaveBeenCalledTimes(3);
});

it('并发冲突后需刷新并确认再重试', async () => {
  await render();
  server = { ...base, updatedAt: 'other', ownerUserId: 'u3', ownerUser: members[2] };
  vi.mocked(api.updateBug).mockRejectedValueOnce(Object.assign(new Error('工作项已被其他人更新，请刷新后重试。'), { status: 409 }));
  await choose('优先级', '高');
  expect(button('重试')).toBeUndefined();
  await click(button('刷新'));
  expect(control('负责人').textContent).toContain('丙');
  expect(control('优先级').textContent).toBe('高');
  expect(api.updateBug).toHaveBeenCalledTimes(1);
  await click(button('重试'));
  expect(vi.mocked(api.updateBug).mock.calls[1]).toEqual(['bug-1', { priority: 'HIGH', updatedAt: 'other' }]);
});

it('切换下一条前等待保存完成，跨项目切换不清空标签', async () => {
  const next: Bug = { ...base, id: 'bug-2', projectId: 'p2', title: '下一条缺陷内容', labels: [{ id: 'l9', name: '新项目标签', color: 'BLUE' }] };
  vi.mocked(api.getBug).mockImplementation(async id => id === 'bug-2' ? next : server);
  vi.mocked(api.getBugs).mockResolvedValue(page([base, next]));
  await render();
  const pending = deferNextUpdate();
  await choose('优先级', '高');
  await click(control('查看下一条缺陷'));
  expect(api.getBug).not.toHaveBeenCalledWith('bug-2');
  await pending.release();
  await settle();
  expect(container.textContent).toContain('下一条缺陷内容');
  expect(container.textContent).toContain('新项目标签');
  expect(api.updateBug).toHaveBeenCalledTimes(1);
  expect(saveState()).toBe('修改后自动保存');
});

it('离开页面时提交未收起的参与人，失败后提示', async () => {
  await render();
  const pending = deferNextUpdate();
  await click(control('参与人'));
  await click(participant('乙'));
  await act(async () => root.render(<p>其他页面</p>));
  expect(api.updateBug).toHaveBeenCalledWith('bug-1', { participantUserIds: ['u2'], updatedAt: 't1' });
  await pending.fail(new Error('网络异常'));
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('网络异常'));
});

it('仅在有删除权限时显示删除缺陷，自动保存后保持可见', async () => {
  server = { ...base, canDelete: false };
  await render();
  expect(button('删除缺陷')).toBeUndefined();
  await act(async () => root.render(<p />));
  server = { ...base, canDelete: true };
  await render();
  expect(button('删除缺陷')).toBeDefined();
  await choose('优先级', '高');
  expect(saveState()).toBe('已保存');
  expect(button('删除缺陷')).toBeDefined();
});

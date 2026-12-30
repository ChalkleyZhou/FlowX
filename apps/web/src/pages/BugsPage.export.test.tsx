// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { api } from '../api';
import type { BugExportItem } from '../types';
import { writeListColumnHidden } from '../utils/list-column-width-storage';
import { downloadListExportWorkbook } from '../utils/list-export';
import { BugsPage } from './BugsPage';

vi.mock('../api', () => ({ api: { getBugs: vi.fn(), exportBugs: vi.fn(), listProjectLabels: vi.fn(), getWorkspaces: vi.fn(), getProjects: vi.fn() } }));
vi.mock('../auth', () => ({ useAuth: () => ({ session: { user: { id: 'u1' }, organization: { id: 'o1' } } }), useOptionalAuth: () => ({ session: { user: { id: 'u1' }, organization: { id: 'o1' } } }) }));
vi.mock('../utils/list-export', async importOriginal => ({ ...await importOriginal<typeof import('../utils/list-export')>(), downloadListExportWorkbook: vi.fn() }));
const toast = { error: vi.fn(), success: vi.fn() };
vi.mock('../components/ui/toast', () => ({ useToast: () => toast }));

const item: BugExportItem = {
  id: 'bug-1', displayCode: 'BUG-001', title: '登录失败', description: '描述', status: 'OPEN', severity: 'HIGH', priority: 'HIGH',
  branchName: null, expectedBehavior: null, actualBehavior: null, reproductionSteps: null, resolution: null, remark: '', sourceUrl: null,
  creatorName: '创建人', createdAt: '2026-12-29T00:00:00.000Z', updatedAt: '2026-12-29T00:00:00.000Z', labels: [],
  project: { id: 'p1', name: '示例项目' }, workspace: { id: 'w1', name: '研发' }, version: null, ownerUser: null, members: [],
  workflowRun: null, fixWorkflowRun: null,
};

let root: Root;
let container: HTMLDivElement;
const empty = { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 };

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  vi.resetAllMocks();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(api.listProjectLabels).mockResolvedValue(empty);
  vi.mocked(api.getWorkspaces).mockResolvedValue(empty);
  vi.mocked(api.getProjects).mockResolvedValue(empty);
  vi.mocked(api.getBugs).mockResolvedValue({ items: [{ id: 'bug-1', title: '登录失败', description: '描述', status: 'OPEN', severity: 'HIGH', priority: 'HIGH' }], total: 41, page: 1, pageSize: 20, totalPages: 3 });
  vi.mocked(api.exportBugs).mockResolvedValue({ items: [item], total: 1 });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

const button = (text: string) => Array.from(document.querySelectorAll('button')).find(node => node.textContent?.trim() === text) as HTMLButtonElement;
const field = (label: string) => document.querySelector<HTMLInputElement>(`[role="dialog"] input[aria-label="导出${label}"]`)!;
const click = async (node: HTMLElement) => { await act(async () => node.click()); };
async function render(path = '/bugs?projectId=p1&sortBy=title&sortOrder=asc') {
  await act(async () => root.render(<MemoryRouter initialEntries={[path]}><BugsPage /></MemoryRouter>));
}

it('默认勾选当前显示列，并按已生效的筛选和排序导出', async () => {
  localStorage.setItem('flowx-list-filters:bugs', JSON.stringify({ filters: { status: 'OPEN' } }));
  writeListColumnHidden('bugs', ['workspace'], 'u1', 'o1');
  await render();
  const search = container.querySelector<HTMLInputElement>('input[aria-label="搜索缺陷"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '未提交的关键词');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click(button('导出全部'));
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('41');
  expect(field('标题').checked).toBe(true);
  expect(field('工作区').checked).toBe(false);
  expect(field('更新时间').checked).toBe(true);
  expect(field('创建者').checked).toBe(false);
  await click(field('创建者'));
  await click(button('开始导出'));

  const query = vi.mocked(api.exportBugs).mock.calls[0][0];
  expect(query).toMatchObject({ projectId: 'p1', status: 'OPEN', sortBy: 'title', sortOrder: 'asc' });
  expect(query.q).toBeUndefined();
  expect(query.page).toBeUndefined();
  const [workbook, fileName] = vi.mocked(downloadListExportWorkbook).mock.calls[0];
  expect(fileName).toMatch(/^示例项目-缺陷-\d{8}\.xlsx$/);
  const [headers] = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets[workbook.SheetNames[0]], { header: 1 });
  expect(headers).toContain('创建者');
  expect(headers).not.toContain('工作区');
  expect(toast.success).toHaveBeenCalledWith('已导出 1 条缺陷');
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it('列表展示更新时间并支持按更新时间排序', async () => {
  vi.mocked(api.getBugs).mockResolvedValue({ items: [{ id: 'bug-1', title: '登录失败', description: '描述', status: 'OPEN', priority: 'HIGH', createdAt: new Date(2026, 11, 28, 9, 0).toISOString(), updatedAt: new Date(2026, 11, 30, 16, 5).toISOString() }], total: 1, page: 1, pageSize: 20, totalPages: 1 });
  await render('/bugs?projectId=p1');
  expect(vi.mocked(api.getBugs).mock.calls[0][0]).toMatchObject({ sortBy: 'createdAt', sortOrder: 'desc' });
  const headers = Array.from(container.querySelectorAll('th')).map(node => node.textContent?.trim());
  const index = headers.indexOf('更新时间');
  expect(headers[index - 1]).toBe('创建时间');
  expect(container.querySelectorAll('tbody td')[index].textContent).toBe('2026/12/30 16:05');
  await click(container.querySelector<HTMLButtonElement>('button[aria-label="按更新时间排序"]')!);
  expect(vi.mocked(api.getBugs).mock.lastCall?.[0]).toMatchObject({ sortBy: 'updatedAt' });
});

it('支持全选和恢复默认，未选字段时不能导出', async () => {
  await render();
  await click(button('导出全部'));
  await click(button('全选'));
  expect(Array.from(document.querySelectorAll<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')).every(input => input.checked)).toBe(true);
  await click(button('恢复默认'));
  expect(field('创建者').checked).toBe(false);
  for (const input of Array.from(document.querySelectorAll<HTMLInputElement>('[role="dialog"] input[type="checkbox"]:checked'))) await click(input);
  expect(button('开始导出').disabled).toBe(true);
});

it('导出失败时保留选择并可重试', async () => {
  vi.mocked(api.exportBugs).mockRejectedValueOnce(new Error('网络异常'));
  await render();
  await click(button('导出全部'));
  await click(field('备注'));
  await click(button('开始导出'));
  expect(document.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain('网络异常');
  expect(field('备注').checked).toBe(true);
  expect(downloadListExportWorkbook).not.toHaveBeenCalled();
  await click(button('开始导出'));
  expect(downloadListExportWorkbook).toHaveBeenCalledTimes(1);
});

it('超过 10000 条时提示缩小筛选范围', async () => {
  vi.mocked(api.getBugs).mockResolvedValue({ items: [{ id: 'bug-1', title: '登录失败', description: '', status: 'OPEN', priority: 'HIGH' }], total: 10001, page: 1, pageSize: 20, totalPages: 501 });
  await render();
  await click(button('导出全部'));
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('10000');
  expect(button('开始导出').disabled).toBe(true);
});

it('没有结果或未选择项目时禁用导出', async () => {
  vi.mocked(api.getBugs).mockResolvedValue(empty);
  await render();
  expect(button('导出全部').disabled).toBe(true);
  await act(async () => root.unmount());
  root = createRoot(container);
  await render('/bugs');
  expect(button('导出全部').disabled).toBe(true);
});

// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { richTextToPlainText } from '../components/RichTextEditor';
import { BugsPage } from './BugsPage';
import { IssuesPage } from './IssuesPage';
import { ProjectsPage } from './ProjectsPage';
import { WorkspacesPage } from './WorkspacesPage';

vi.mock('../api', () => ({ api: { getBugs: vi.fn(), listProjectLabels: vi.fn(), getIssues: vi.fn(), getWorkspaces: vi.fn(), getProjects: vi.fn(), getWorkspaceRepositories: vi.fn() } }));
vi.mock('../auth', () => ({ useAuth: () => ({ session: { organization: { role: 'member' } } }), useOptionalAuth: () => ({ session: { organization: { role: 'member' } } }) }));
const toast = { error: vi.fn(), success: vi.fn() };
vi.mock('../components/ui/toast', () => ({ useToast: () => toast }));
vi.mock('../components/ConfirmDialog', () => ({ useConfirm: () => vi.fn() }));
let root: Root; let container: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear(); vi.clearAllMocks();
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  vi.mocked(api.listProjectLabels).mockResolvedValue({items:[{id:'l1',projectId:'p1',name:'前端',color:'BLUE',updatedAt:'',workItemCount:1}],total:1,page:1,pageSize:20,totalPages:1});
  vi.mocked(api.getWorkspaces).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 });
  vi.mocked(api.getProjects).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

it('缺陷翻页向API请求下一页，并使用服务端项目统计', async () => {
  vi.mocked(api.getBugs).mockImplementation(async query => ({
    items: [{ id: `bug-${query?.page}`, title: `第${query?.page}页缺陷`, members: [{ role: 'VERIFIER', user: { id: 'qa-1', displayName: '测试甲' } }], description:'', status: 'OPEN', severity: 'HIGH', priority: 'HIGH' }],
    total: 41, page: query?.page ?? 1, pageSize: 20, totalPages: 3,
    summary: { total: 41, visible: 41, openCount: 30, criticalCount: 7 },
  }));
  await act(async () => root.render(<MemoryRouter initialEntries={['/bugs?projectId=p1']}><BugsPage /></MemoryRouter>));
  expect(api.getBugs).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'p1', page: 1, pageSize: 20 }));
  expect(container.textContent).toContain('验证者');
  expect(container.textContent).toContain('测试甲');
  expect(container.textContent).toContain('共 41 条');
  await act(async () => (Array.from(container.querySelectorAll('button')).find(b => b.textContent === '下一页') as HTMLButtonElement).click());
  expect(api.getBugs).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'p1', page: 2, pageSize: 20 }));
  expect(container.textContent).toContain('第2页缺陷'); expect(container.textContent).not.toContain('第1页缺陷');
});

it('每次新建缺陷默认勾选 AI 整理，允许本次取消', async () => {
  await act(async () => root.render(<MemoryRouter><BugsPage /></MemoryRouter>));
  const open = Array.from(container.querySelectorAll('button')).find(button => button.textContent === '新建缺陷')!;
  await act(async () => open.click());
  await act(async () => Array.from(document.querySelectorAll('button')).find(button => button.textContent?.includes('补充严重级别'))!.click());
  expect(document.querySelector('button[aria-label="验证者"]')).not.toBeNull();
  const checkbox = document.querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')!;
  expect(checkbox.checked).toBe(true);
  await act(async () => checkbox.click());
  expect(checkbox.checked).toBe(false);

  const close = Array.from(document.querySelectorAll('[role="dialog"] button')).find(button => button.textContent === 'Close') as HTMLButtonElement;
  await act(async () => close.click());
  await act(async () => open.click());
  expect(document.querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')?.checked).toBe(true);
});

it('缺陷描述去掉编辑器格式后保留环境标识和日志内容', () => {
  expect(richTextToPlainText('**导出失败**\n- 系统：OS_2.6\n- 网络：Wi-Fi\n```log\nERROR_ID=*missing*\n```'))
    .toBe('导出失败\n• 系统：OS_2.6\n• 网络：Wi-Fi\nERROR_ID=*missing*');
});

it('问题列表恢复URL第二页，空页删除回退最后有效页', async () => {
  vi.mocked(api.getIssues).mockImplementation(async query => ({
    items: [], total: 1, page: query?.page ?? 1, pageSize: 20, totalPages: 1, summary: { total: 1, visible: 1, openCount: 1, inProgressCount: 0 },
  }));
  await act(async () => root.render(<MemoryRouter initialEntries={['/work-items?page=2']}><IssuesPage /></MemoryRouter>));
  expect(api.getIssues).toHaveBeenCalledWith(expect.objectContaining({ page: 2, pageSize: 20 }));
  expect(api.getIssues).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, pageSize: 20 }));
});

it('项目列表分页后仍能进入第二页的项目', async () => {
  vi.mocked(api.getProjects).mockImplementation(async query => ({ items: [{ id: `project-${query?.page}`, name: `项目${query?.page}`, workspace: { id: 'w1', name: '工作区', repositories: [] } }], total: 21, page: query?.page ?? 1, pageSize: 20, totalPages: 2 }));
  await act(async () => root.render(<MemoryRouter initialEntries={['/projects?page=2']}><ProjectsPage /></MemoryRouter>));
  expect(api.getProjects).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, pageSize: 20 }));
  expect(container.textContent).toContain('项目2');
});

it('工作区列表和代码库子列表分别查询当前页', async () => {
  vi.mocked(api.getWorkspaces).mockResolvedValue({ items: [{ id: 'w1', name: '研发', repositories: [], _count: { projects: 1, workItems: 1, repositories: 21 } }], total: 1, page: 1, pageSize: 20, totalPages: 1 });
  vi.mocked(api.getWorkspaceRepositories).mockImplementation(async (_id, query) => ({ items: [{ id: `r${query?.page}`, name: `代码库${query?.page}`, url: 'https://example.test/repo', syncStatus: 'READY' }], total: 21, page: query?.page ?? 1, pageSize: 20, totalPages: 2 }));
  await act(async () => root.render(<MemoryRouter><WorkspacesPage /></MemoryRouter>));
  expect(api.getWorkspaceRepositories).toHaveBeenCalledWith('w1', expect.objectContaining({ page: 1, pageSize: 20 }));
  const next = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '下一页' && !b.disabled);
  await act(async () => next?.click());
  expect(api.getWorkspaceRepositories).toHaveBeenLastCalledWith('w1', expect.objectContaining({ page: 2, pageSize: 20 }));
});

it.each([['BUG', BugsPage, 'getBugs'],['ISSUE', IssuesPage, 'getIssues']] as const)('%s 普通列表将URL标签交给API并使用服务端统计',async (_kind,Page,method)=>{
 vi.mocked(api[method]).mockResolvedValue({items:[],total:0,page:1,pageSize:20,totalPages:1});
 await act(async()=>root.render(<MemoryRouter initialEntries={['/work-items?projectId=p1&labelIds=l1']}><Page/></MemoryRouter>));
 expect(api[method]).toHaveBeenLastCalledWith(expect.objectContaining({projectId:'p1',labelIds:['l1']}));expect(container.querySelector('[aria-label="按标签筛选"]')).not.toBeNull();
});

it.each([['BUG', BugsPage, 'getBugs'],['ISSUE', IssuesPage, 'getIssues']] as const)('%s 标签选择先保留草稿，查询后一次更新URL和请求',async (_kind,Page,method)=>{
 vi.mocked(api[method]).mockResolvedValue({items:[],total:0,page:1,pageSize:20,totalPages:1});
 await act(async()=>root.render(<MemoryRouter initialEntries={['/work-items?projectId=p1']}><Page/></MemoryRouter>));
 await act(async()=>container.querySelector<HTMLButtonElement>('button[aria-label="按标签筛选"]')!.click());
 await act(async()=>container.querySelector<HTMLButtonElement>('[role="checkbox"]')!.click());
 expect(api[method]).toHaveBeenLastCalledWith(expect.not.objectContaining({labelIds:['l1']}));
 await act(async()=>Array.from(container.querySelectorAll('button')).find(x=>x.textContent==='查询')!.click());
 expect(api[method]).toHaveBeenLastCalledWith(expect.objectContaining({labelIds:['l1']}));
});

it.each([['BUG', BugsPage, 'getBugs'], ['ISSUE', IssuesPage, 'getIssues']] as const)('%s 列表使用版本和负责人筛选，不再透传工作区筛选', async (_kind, Page, method) => {
  localStorage.setItem(`flowx-list-filters:${_kind === 'BUG' ? 'bugs' : 'issues'}`, JSON.stringify({ filters: { versionId: 'v1', ownerId: 'u1' } }));
  vi.mocked(api[method]).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 });
  await act(async () => root.render(<MemoryRouter initialEntries={['/work-items?projectId=p1']}><Page /></MemoryRouter>));
  expect(api[method]).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'p1', versionId: 'v1', ownerId: 'u1' }));
  expect(api[method]).not.toHaveBeenLastCalledWith(expect.objectContaining({ workspaceId: expect.anything() }));
});

// @vitest-environment jsdom
import { act } from 'react';import {createRoot,type Root} from 'react-dom/client';import {MemoryRouter,Route,Routes} from 'react-router-dom';import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {api} from '../api';import type {WorkItem} from '../types';import {BugDetailPage} from './BugDetailPage';import {IssueDetailPage} from './IssueDetailPage';import {WorkItemDetailPage} from './WorkItemDetailPage';
import {ConfirmProvider} from '../components/ConfirmDialog';
vi.mock('../api',()=>({api:{getBug:vi.fn(),getBugs:vi.fn(),updateBug:vi.fn(),getIssue:vi.fn(),updateIssue:vi.fn(),getWorkItem:vi.fn(),updateWorkItem:vi.fn(),listProjectLabels:vi.fn()},getBugScreenshotUrl:()=>''}));
vi.mock('../components/ExecutionPlanPanel',()=>({ExecutionPlanPanel:()=>null}));
vi.mock('../components/ui/toast',()=>({useToast:()=>({error:vi.fn(),success:vi.fn()})}));
vi.mock('../online-ai',()=>({useOnlineAiProviders:()=>null,ONLINE_AI_UNAVAILABLE_MESSAGE:'不可用'}));
const item={id:'i1',projectId:'p1',workspaceId:'w1',kind:'ISSUE',title:'标题',description:'描述',remark:'',status:'OPEN',priority:'MEDIUM',severity:'MEDIUM',updatedAt:'v1',labels:[{id:'l1',name:'前端',color:'BLUE'}],project:{id:'p1',name:'项目'},workspace:{id:'w1',name:'工作区'}} as WorkItem;
let root:Root,container:HTMLDivElement;
beforeEach(()=>{(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT:boolean}).IS_REACT_ACT_ENVIRONMENT=true;container=document.createElement('div');document.body.append(container);root=createRoot(container);vi.mocked(api.listProjectLabels).mockResolvedValue({items:[],total:0,page:1,pageSize:20,totalPages:1});vi.mocked(api.getBugs).mockResolvedValue({items:[],total:0,page:1,pageSize:20,totalPages:1});vi.mocked(api.getBug).mockResolvedValue({...item,kind:'BUG',severity:'MEDIUM'});vi.mocked(api.getIssue).mockResolvedValue(item);vi.mocked(api.getWorkItem).mockResolvedValue(item);vi.mocked(api.updateBug).mockRejectedValue(new Error('标签已删除，请刷新标签'));vi.mocked(api.updateIssue).mockRejectedValue(new Error('标签已删除，请刷新标签'));vi.mocked(api.updateWorkItem).mockRejectedValue(new Error('标签已删除，请刷新标签'));});
afterEach(()=>{act(()=>root.unmount());container.remove();vi.clearAllMocks();});
it.each([['ISSUE',IssueDetailPage,'issueId','updateIssue'],['WORK_ITEM',WorkItemDetailPage,'id','updateWorkItem']] as const)('%s 详情回填标签，失败保留草稿且请求完整标签ID',async(kind,Page,param,method)=>{
 await act(async()=>root.render(<ConfirmProvider><MemoryRouter initialEntries={['/items/i1']}><Routes><Route path={`/items/:${param}`} element={<Page/>}/></Routes></MemoryRouter></ConfirmProvider>));
 expect(container.textContent).toContain('前端');
 if(kind==='WORK_ITEM') await act(async()=>{Array.from(container.querySelectorAll('button')).find(x=>x.textContent==='编辑内容')!.click();});
 const scope=kind==='WORK_ITEM'?document.body:container;
 const input=scope.querySelector<HTMLInputElement>('input')!;act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'修改标题');input.dispatchEvent(new Event('input',{bubbles:true}));});
 await act(async()=>{const form=scope.querySelector<HTMLFormElement>('form');if(form)form.requestSubmit();else Array.from(scope.querySelectorAll('button')).find(x=>x.textContent==='保存')!.click();});
 expect(api[method]).toHaveBeenCalledWith('i1',expect.objectContaining({labelIds:['l1'],title:'修改标题',updatedAt:'v1'}));expect(input.value).toBe('修改标题');expect(scope.textContent).toContain('前端');
 if(kind==='WORK_ITEM') expect(scope.textContent).toContain('标签已删除，请刷新标签');
});

it('BUG 详情移除标签后立即提交完整标签ID，失败保留草稿',async()=>{
 vi.mocked(api.getBug).mockResolvedValue({...item,kind:'BUG',severity:'MEDIUM',labels:[{id:'l1',name:'前端',color:'BLUE'},{id:'l2',name:'后端',color:'BLUE'}]});
 await act(async()=>root.render(<ConfirmProvider><MemoryRouter initialEntries={['/bugs/i1']}><Routes><Route path="/bugs/:bugId" element={<BugDetailPage/>}/></Routes></MemoryRouter></ConfirmProvider>));
 expect(container.textContent).toContain('前端');
 await act(async()=>{container.querySelector<HTMLButtonElement>('button[aria-label="标签（可选）"]')!.click();});
 await act(async()=>{container.querySelector<HTMLButtonElement>('button[aria-label="移除标签 后端"]')!.click();});
 expect(api.updateBug).toHaveBeenCalledWith('i1',{labelIds:['l1'],updatedAt:'v1'});
 expect(container.querySelector('button[aria-label="标签（可选）"]')!.textContent).toBe('前端');
 expect(container.textContent).toContain('标签已删除，请刷新标签');
});

it('BUG 详情在严重级别未设置时显示未设置，保存时不回写成中',async()=>{
 vi.mocked(api.getBug).mockResolvedValue({...item,kind:'BUG',severity:null,status:'FIXED'});
 vi.mocked(api.updateBug).mockResolvedValue({...item,kind:'BUG',severity:null,title:'修改标题'});
 await act(async()=>root.render(<ConfirmProvider><MemoryRouter initialEntries={['/bugs/i1?projectId=p1']}><Routes><Route path="/bugs/:bugId" element={<BugDetailPage/>}/></Routes></MemoryRouter></ConfirmProvider>));
 expect(container.textContent).toContain('缺陷已修复，请指派验证者复验。');
 expect(container.textContent).toContain('严重级别：未设置');
 expect(container.textContent).not.toContain('严重级别：中');
 const input=container.querySelector<HTMLInputElement>('input')!;
 act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'修改标题');input.dispatchEvent(new Event('input',{bubbles:true}));});
 await act(async()=>{container.querySelector<HTMLFormElement>('form')!.requestSubmit();});
 expect(api.updateBug).toHaveBeenCalledWith('i1',expect.objectContaining({title:'修改标题',updatedAt:'v1'}));
 expect(vi.mocked(api.updateBug).mock.calls[0][1]).not.toHaveProperty('severity');
});

it('BUG 详情可以按当前列表顺序切换下一条缺陷',async()=>{
 const current={...item,kind:'BUG' as const,id:'i1',title:'当前缺陷',severity:'MEDIUM'};
 const next={...item,kind:'BUG' as const,id:'i2',title:'下一条缺陷',severity:'HIGH'};
 vi.mocked(api.getBug).mockImplementation(async id=>id==='i2'?next:current);
 vi.mocked(api.getBugs).mockResolvedValue({items:[current,next],total:2,page:1,pageSize:20,totalPages:1});
 await act(async()=>root.render(<ConfirmProvider><MemoryRouter initialEntries={['/bugs/i1?projectId=p1']}><Routes><Route path="/bugs/:bugId" element={<BugDetailPage/>}/></Routes></MemoryRouter></ConfirmProvider>));
 await act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
 const nextButton=Array.from(container.querySelectorAll('button')).find(button=>button.textContent==='下一条') as HTMLButtonElement;
 expect(nextButton.disabled).toBe(false);
 await act(async()=>nextButton.click());
 expect(container.textContent).toContain('下一条缺陷');
 expect(api.getBug).toHaveBeenLastCalledWith('i2');
});

it('BUG 详情仅在存在历史修复需求时展示该关联',async()=>{
 await act(async()=>root.render(<ConfirmProvider><MemoryRouter initialEntries={['/bugs/i1?projectId=p1']}><Routes><Route path="/bugs/:bugId" element={<BugDetailPage/>}/></Routes></MemoryRouter></ConfirmProvider>));
 expect(container.textContent).toContain('修复工作流');
 expect(container.textContent).not.toContain('修复需求');
});

it('BUG 详情保留历史修复需求信息',async()=>{
 vi.mocked(api.getBug).mockResolvedValue({...item,kind:'BUG',fixWorkItem:{id:'r1',displayCode:'REQ-001',title:'[BugFix] 标题'}} as never);
 await act(async()=>root.render(<ConfirmProvider><MemoryRouter initialEntries={['/bugs/i1?projectId=p1']}><Routes><Route path="/bugs/:bugId" element={<BugDetailPage/>}/></Routes></MemoryRouter></ConfirmProvider>));
 expect(container.textContent).toContain('历史修复需求');
 expect(container.textContent).toContain('REQ-001 · [BugFix] 标题');
});

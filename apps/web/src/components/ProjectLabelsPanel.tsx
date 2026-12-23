import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PROJECT_LABEL_COLORS, normalizeProjectLabelName } from '@flowx-ai/protocol';
import { api } from '../api';
import type { ProjectLabel, ProjectLabelColor } from '../types';
import { useListPage } from '../hooks/use-list-page';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Card, CardContent } from './ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from './ui/dialog';
import { ListPagination } from './ListPagination';
import { ResizableListColumnSettingsSlot, ResizableListTable, ResizableListTableCell, ResizableListTableHeaderRow, ResizableListWorkspace, type ResizableListColumn } from './ResizableListTable';
import { ProjectLabelBadge, projectLabelColorClasses } from './ProjectLabelBadges';
import { useToast } from './ui/toast';

const colorNames: Record<ProjectLabelColor,string> = { GRAY:'灰色', BLUE:'蓝色', CYAN:'青色', GREEN:'绿色', AMBER:'琥珀色', ORANGE:'橙色', RED:'红色', PURPLE:'紫色' };
const projectLabelColumns: ResizableListColumn[] = [
  { id: 'label', label: '标签', defaultWidth: 240, minWidth: 140 },
  { id: 'count', label: '工作项数量', defaultWidth: 140, minWidth: 112 },
  { id: 'actions', label: '操作', defaultWidth: 180, minWidth: 148, align: 'right', sticky: true },
];
function ProjectLabelDialog({projectId,label,onClose,onSaved}:{projectId:string;label:ProjectLabel|null;onClose:()=>void;onSaved:()=>void}) {
 const [name,setName]=useState(label?.name??'');const [color,setColor]=useState<ProjectLabelColor>(label?.color??'BLUE');const [saving,setSaving]=useState(false);const [error,setError]=useState('');
 async function save(event:FormEvent){event.preventDefault();setError('');let normalized:string;try{normalized=normalizeProjectLabelName(name);}catch(cause){setError(cause instanceof Error?cause.message:'标签名称不合法');return;}setSaving(true);
  try{if(label)await api.updateProjectLabel(projectId,label.id,{name:normalized,color,updatedAt:label.updatedAt});else await api.createProjectLabel(projectId,{name:normalized,color});onSaved();}catch(cause){setError(cause instanceof Error?cause.message:'保存标签失败');setSaving(false);}
 }
 return <Dialog open onOpenChange={next=>{if(!saving&&!next)onClose();}}><DialogContent className="max-w-md"><DialogHeader><DialogTitle>{label?'编辑标签':'新建标签'}</DialogTitle><DialogDescription>项目内共享标签，名称最多 30 个字符。</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={event=>void save(event)}><fieldset disabled={saving} className="space-y-4"><label className="grid gap-2 text-sm">名称<Input aria-label="标签名称" autoFocus required value={name} onChange={event=>setName(event.target.value)}/></label><div className="space-y-2"><p className="text-sm">预置颜色</p><div role="group" aria-label="标签颜色" className="flex flex-wrap gap-2">{PROJECT_LABEL_COLORS.map(option=><button type="button" key={option} aria-label={colorNames[option]} aria-pressed={color===option} onClick={()=>setColor(option)} className={`rounded border px-3 py-2 text-sm ${projectLabelColorClasses[option]} ${color===option?'ring-2 ring-primary ring-offset-2 ring-offset-background':''}`}>{colorNames[option]}{color===option?' ✓':''}</button>)}</div></div><div className="space-y-2"><p className="text-sm">预览</p><ProjectLabelBadge label={{id:'preview',name:name.trim()||'标签名称',color}}/></div>{error?<p role="alert" className="text-sm text-destructive">{error}</p>:null}<DialogFooter><Button type="button" variant="outline" onClick={onClose}>取消</Button><Button type="submit">{saving?'保存中…':'保存'}</Button></DialogFooter></fieldset></form></DialogContent></Dialog>;
}
export function ProjectLabelsPanel({projectId}:{projectId:string}) {
 const [params,setParams]=useSearchParams();const selectedQ=params.get('labelsQ')??'';const [q,setQ]=useState(selectedQ);const list=useListPage(query=>api.listProjectLabels(projectId,query),{q:selectedQ||undefined},{pageKey:'labelsPage'});
 const [editing,setEditing]=useState<ProjectLabel|null|undefined>(undefined);const [deleting,setDeleting]=useState<ProjectLabel|null>(null);const [deletingBusy,setDeletingBusy]=useState(false);const [deleteError,setDeleteError]=useState('');const toast=useToast();
 function search(value=q){setParams(current=>{const next=new URLSearchParams(current);if(value.trim())next.set('labelsQ',value.trim());else next.delete('labelsQ');next.delete('labelsPage');return next;});}
 async function remove(){if(!deleting||deletingBusy)return;setDeletingBusy(true);setDeleteError('');try{const result=await api.deleteProjectLabel(projectId,deleting.id);toast.success(`已删除标签，解除 ${result.removedAssociations} 个工作项关联`);setDeleting(null);list.refresh();}catch(cause){setDeleteError(cause instanceof Error?cause.message:'删除标签失败');}finally{setDeletingBusy(false);}}
 return <ResizableListWorkspace><Card><CardContent className="space-y-4 p-5"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">标签</h2><div className="flex items-center gap-2"><ResizableListColumnSettingsSlot /><Button onClick={()=>setEditing(null)}>新建标签</Button></div></div><div className="flex flex-wrap gap-2"><Input aria-label="搜索项目标签" className="max-w-sm" placeholder="按名称搜索标签" value={q} onChange={event=>setQ(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();search();}}}/><Button variant="outline" onClick={()=>search()}>查询</Button>{q||selectedQ?<Button variant="ghost" onClick={()=>{setQ('');search('');}}>清除筛选</Button>:null}</div>
 {list.error?<p role="alert" className="text-sm text-destructive">{list.error}<Button variant="ghost" onClick={list.refresh}>重试</Button></p>:list.loading?<p role="status" className="py-8 text-center text-sm">加载中…</p>:list.items.length?<div className="overflow-x-auto rounded-md border"><ResizableListTable storageKey="project-labels" columns={projectLabelColumns}><ResizableListTableHeaderRow /><tbody>{list.items.map(item=><tr key={item.id} className="border-t"><ResizableListTableCell columnId="label"><ProjectLabelBadge label={item}/></ResizableListTableCell><ResizableListTableCell columnId="count">{item.workItemCount}</ResizableListTableCell><ResizableListTableCell columnId="actions" className="space-x-2"><Button size="sm" variant="outline" onClick={()=>setEditing(item)}>编辑</Button><Button size="sm" variant="outline" onClick={()=>{setDeleting(item);setDeleteError('');}}>删除</Button></ResizableListTableCell></tr>)}</tbody></ResizableListTable></div>:<div className="py-8 text-center text-sm text-muted-foreground">{selectedQ?'没有匹配的标签':'暂无标签'}{!selectedQ?<div className="mt-3"><Button variant="outline" onClick={()=>setEditing(null)}>新建标签</Button></div>:null}</div>}
 {list.total>20?<ListPagination page={list.page} total={list.total} loading={list.loading} onPageChange={list.onPageChange} label="标签分页"/>:null}
 {editing!==undefined?<ProjectLabelDialog key={editing?.id??'new'} projectId={projectId} label={editing} onClose={()=>setEditing(undefined)} onSaved={()=>{setEditing(undefined);list.refresh();}}/>:null}
 <Dialog open={Boolean(deleting)} onOpenChange={next=>{if(!next&&!deletingBusy)setDeleting(null);}}><DialogContent className="max-w-md"><DialogHeader><DialogTitle>删除标签“{deleting?.name}”？</DialogTitle><DialogDescription>该标签当前关联 {deleting?.workItemCount??0} 个工作项。删除后将从这些工作项中移除，工作项会保留。</DialogDescription></DialogHeader>{deleteError?<p role="alert" className="text-sm text-destructive">{deleteError}</p>:null}<DialogFooter><Button disabled={deletingBusy} variant="outline" onClick={()=>setDeleting(null)}>取消</Button><Button disabled={deletingBusy} variant="destructive" onClick={()=>void remove()}>{deletingBusy?'删除中…':'确认删除'}</Button></DialogFooter></DialogContent></Dialog>
 </CardContent></Card></ResizableListWorkspace>;
}

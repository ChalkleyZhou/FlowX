import { BugVerifierField, VerifierCell, verifierColumn } from '../components/BugVerifier';
import { ProjectLabelSelect } from '../components/ProjectLabelSelect';
import { ProjectLabelBadges } from '../components/ProjectLabelBadges';
import { useProjectLabelFilter } from '../hooks/use-project-label-filter';
import type { ProjectLabelSummary } from '../types';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useOptionalAuth } from '../auth';
import { useConfirm } from '../components/ConfirmDialog';
import { ListQueryActions } from '../components/ListQueryActions';
import { VersionRequirementChangeDialog } from '../components/VersionRequirementChangeDialog';
import { submitQueryOnEnter, useDraftQuery } from '../hooks/use-draft-query';
import { EmptyState } from '../components/EmptyState';
import { ListPagination } from '../components/ListPagination';
import { ListToolbar } from '../components/ListToolbar';
import { PageHeader } from '../components/PageHeader';
import { PagedSelect } from '../components/PagedSelect';
import { RequirementListTable } from '../components/RequirementListTable';
import { ResizableListColumnSettingsSlot, ResizableListTable, ResizableListTableCell, ResizableListTableHeaderRow, ResizableListWorkspace, type ResizableListColumn } from '../components/ResizableListTable';
import { WorkItemEditDialog } from '../components/WorkItemEditDialog';
import { PriorityBadge, SeverityBadge, StatusBadge } from '../components/WorkItemBadges';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Spinner } from '../components/ui/spinner';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Textarea } from '../components/ui/textarea';
import { useToast } from '../components/ui/toast';
import type { Bug, Issue, ProjectVersionSummary, Requirement, WorkItem } from '../types';
import { formatPriority, formatWorkItemStatus } from '../utils/label-utils';

const PAGE_SIZE = 20;
type WorkItemKind = WorkItem['kind'];

const kindTabs: Array<{ value: WorkItemKind; label: string }> = [
  { value: 'REQUIREMENT', label: '需求' },
  { value: 'ISSUE', label: '问题' },
  { value: 'BUG', label: '缺陷' },
];

const priorityOptions = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const;

const statusOptions: Record<WorkItemKind, string[]> = {
  REQUIREMENT: ['ACTIVE', 'OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  ISSUE: ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'WONT_FIX'],
  BUG: ['OPEN', 'CONFIRMED', 'REPRODUCING', 'FIXING', 'FIXED', 'VERIFIED', 'CLOSED', 'WONT_FIX'],
};

function parseKind(value: string | null): WorkItemKind {
  return kindTabs.some(tab => tab.value === value) ? value as WorkItemKind : 'REQUIREMENT';
}

function formatKindLabel(kind: WorkItemKind) {
  return kindTabs.find(tab => tab.value === kind)?.label ?? '工作项';
}

const versionIssueColumns: ResizableListColumn[] = [
  { id: 'title', label: '问题标题', defaultWidth: 272, minWidth: 160 },
  { id: 'description', label: '问题描述', defaultWidth: 320, minWidth: 140 },
  { id: 'labels', label: '标签', defaultWidth: 200, minWidth: 120 },
  { id: 'status', label: '状态', defaultWidth: 112, minWidth: 96 },
  { id: 'priority', label: '优先级', defaultWidth: 96, minWidth: 88 },
  { id: 'workflow', label: '来源工作流', defaultWidth: 148, minWidth: 120 },
  { id: 'branch', label: '分支', defaultWidth: 140, minWidth: 96 },
  { id: 'actions', label: '操作', defaultWidth: 180, minWidth: 148, sticky: true },
];

const versionBugColumns: ResizableListColumn[] = [
  { id: 'title', label: '缺陷标题', defaultWidth: 272, minWidth: 160 },
  { id: 'description', label: '缺陷描述', defaultWidth: 320, minWidth: 140 },
  { id: 'labels', label: '标签', defaultWidth: 200, minWidth: 120 },
  { id: 'severity', label: '严重级别', defaultWidth: 112, minWidth: 96 },
  { id: 'priority', label: '优先级', defaultWidth: 96, minWidth: 88 },
  { id: 'status', label: '状态', defaultWidth: 112, minWidth: 96 },
  { id: 'owner', label: '负责人', defaultWidth: 128, minWidth: 104 },
  verifierColumn,
  { id: 'workflow', label: '来源工作流', defaultWidth: 148, minWidth: 120 },
  { id: 'branch', label: '分支', defaultWidth: 140, minWidth: 96 },
  { id: 'actions', label: '操作', defaultWidth: 180, minWidth: 148, sticky: true },
];

function EditButton({ onClick }: { onClick: () => void }) {
  return <Button variant="default" size="sm" onClick={onClick}>编辑</Button>;
}

function RemoveButton({ onClick }: { onClick: () => void }) {
  return <Button variant="outline" size="sm" onClick={onClick}>移除</Button>;
}

function RowActions({ onEdit, onRemove, onChange }: { onEdit: () => void; onRemove: () => void; onChange?: () => void }) {
  return <div className="flex flex-nowrap gap-2">{onChange ? <Button variant="outline" size="sm" onClick={onChange}>变更</Button> : null}<EditButton onClick={onEdit} /><RemoveButton onClick={onRemove} /></div>;
}

function IssueTable({ items, onEdit, onRemove }: { items: Issue[]; onEdit: (item: Issue) => void; onRemove: (item: Issue) => void }) {
  return <ResizableListTable storageKey="version-issues" columns={versionIssueColumns}><ResizableListTableHeaderRow /><tbody>{items.map(item => <tr key={item.id} className="border-t border-border">
    <ResizableListTableCell columnId="title" className="font-medium"><div className="flex min-w-0 flex-col gap-1"><button type="button" onClick={() => onEdit(item)} title={item.title} className="block min-w-0 truncate text-left text-foreground hover:text-primary">{item.title}</button><span className="block min-w-0 truncate text-xs font-normal text-muted-foreground">{item.displayCode ?? item.id}</span></div></ResizableListTableCell>
    <ResizableListTableCell columnId="description" className="text-muted-foreground"><span className="block min-w-0 truncate" title={item.description?.trim() || '未填写'}>{item.description?.trim() || '未填写'}</span></ResizableListTableCell>
    <ResizableListTableCell columnId="labels"><ProjectLabelBadges labels={item.labels} /></ResizableListTableCell>
    <ResizableListTableCell columnId="status"><StatusBadge status={item.status} kind="issue" /></ResizableListTableCell>
    <ResizableListTableCell columnId="priority"><PriorityBadge priority={item.priority} /></ResizableListTableCell>
    <ResizableListTableCell columnId="workflow" className="text-muted-foreground">{item.sourceWorkflowRun?.id ? <Link className="text-primary hover:underline" to={`/workflow-runs/${item.sourceWorkflowRun.id}`}>查看来源流程</Link> : '未关联'}</ResizableListTableCell>
    <ResizableListTableCell columnId="branch" className="text-muted-foreground">{item.branchName || '未记录'}</ResizableListTableCell>
    <ResizableListTableCell columnId="actions"><RowActions onEdit={() => onEdit(item)} onRemove={() => onRemove(item)} /></ResizableListTableCell>
  </tr>)}</tbody></ResizableListTable>;
}

function BugTable({ items, onEdit, onRemove }: { items: Bug[]; onEdit: (item: Bug) => void; onRemove: (item: Bug) => void }) {
  return <ResizableListTable storageKey="version-bugs" columns={versionBugColumns}><ResizableListTableHeaderRow /><tbody>{items.map(item => <tr key={item.id} className="border-t border-border">
    <ResizableListTableCell columnId="title" className="font-medium"><div className="flex min-w-0 flex-col gap-1"><button type="button" onClick={() => onEdit(item)} title={item.title} className="block min-w-0 truncate text-left text-foreground hover:text-primary">{item.title}</button><span className="block min-w-0 truncate text-xs font-normal text-muted-foreground">{item.displayCode ?? item.id}</span></div></ResizableListTableCell>
    <ResizableListTableCell columnId="description" className="text-muted-foreground"><span className="block min-w-0 truncate" title={item.description?.trim() || '未填写'}>{item.description?.trim() || '未填写'}</span></ResizableListTableCell>
    <ResizableListTableCell columnId="labels"><ProjectLabelBadges labels={item.labels} /></ResizableListTableCell>
    <ResizableListTableCell columnId="severity"><SeverityBadge severity={item.severity} /></ResizableListTableCell>
    <ResizableListTableCell columnId="priority"><PriorityBadge priority={item.priority} /></ResizableListTableCell>
    <ResizableListTableCell columnId="status"><StatusBadge status={item.status} kind="bug" /></ResizableListTableCell>
    <ResizableListTableCell columnId="owner">{item.ownerUser?.displayName ?? '未指定'}</ResizableListTableCell>
    <VerifierCell item={item} />
    <ResizableListTableCell columnId="workflow" className="text-muted-foreground">{item.workflowRun?.id ? <Link className="text-primary hover:underline" to={`/workflow-runs/${item.workflowRun.id}`}>查看来源流程</Link> : '未关联'}</ResizableListTableCell>
    <ResizableListTableCell columnId="branch" className="text-muted-foreground">{item.branchName || '未记录'}</ResizableListTableCell>
    <ResizableListTableCell columnId="actions"><RowActions onEdit={() => onEdit(item)} onRemove={() => onRemove(item)} /></ResizableListTableCell>
  </tr>)}</tbody></ResizableListTable>;
}

export function VersionWorkItemsPage({
  projectId: projectIdProp,
  versionId: versionIdProp,
  currentVersionId,
  onVersionChange,
  showManagementLink = false,
}: {
  projectId?: string;
  versionId?: string;
  currentVersionId?: string;
  onVersionChange?: (versionId: string) => void;
  showManagementLink?: boolean;
}) {
  const optionalAuth = useOptionalAuth();
  const params = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const projectId = projectIdProp ?? params.projectId ?? '';
  const versionId = versionIdProp ?? params.versionId ?? '';
  const labelFilter = useProjectLabelFilter(projectId);
  const [verifierUserId, setVerifierUserId] = useState(() => optionalAuth?.session?.user?.id ?? '');
  const [createLabels, setCreateLabels] = useState<ProjectLabelSummary[]>([]);
  const kind = parseKind(searchParams.get('kind'));
  const selectedPriority = searchParams.get('priority') ?? '';
  const selectedStatus = searchParams.get('status') ?? '';
  const selectedOwnerId = searchParams.get('ownerId') ?? '';
  const selectedQuery = searchParams.get('q') ?? '';
  const queryDraft = useDraftQuery({ q: selectedQuery, priority: selectedPriority, status: selectedStatus, ownerId: selectedOwnerId });
  const toast = useToast();
  const confirm = useConfirm();
  const requestEpoch = useRef(0);
  const [version, setVersion] = useState<ProjectVersionSummary | null>(null);
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [bugs, setBugs] = useState<Bug[]>([]);
  const [typedPage, setTypedPage] = useState(1);
  const [typedTotal, setTypedTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const createInFlight = useRef(false);
  const [editingItem, setEditingItem] = useState<WorkItem | null>(null);
  const [changingRequirement, setChangingRequirement] = useState<Requirement | null>(null);
  const [draft, setDraft] = useState({ kind: 'REQUIREMENT' as WorkItem['kind'], title: '', description: '', remark: '', splitMode: 'AI' as 'AI' | 'SINGLE' | 'MANUAL' });

  function clearLists() {
    setRequirements([]); setIssues([]); setBugs([]); setTypedPage(1); setTypedTotal(0);
  }

  async function load(next?: string | number) {
    if (!projectId || !versionId) return;
    const epoch = ++requestEpoch.current;
    setLoading(true);
    setError('');
    try {
      const query = {
        projectId,
        versionId,
        labelIds: labelFilter.labelIds.length ? labelFilter.labelIds : undefined,
        q: selectedQuery.trim() || undefined,
        priority: selectedPriority || undefined,
        status: selectedStatus || undefined,
        ownerId: selectedOwnerId || undefined,
        page: typeof next === 'number' ? next : 1,
        pageSize: PAGE_SIZE,
      };
      if (kind === 'REQUIREMENT') {
        const result = await api.getRequirements(query);
        if (epoch !== requestEpoch.current) return;
        setRequirements(result.items); setTypedPage(result.page); setTypedTotal(result.total);
      } else if (kind === 'ISSUE') {
        const result = await api.getIssues(query);
        if (epoch !== requestEpoch.current) return;
        setIssues(result.items); setTypedPage(result.page); setTypedTotal(result.total);
      } else {
        const result = await api.getBugs(query);
        if (epoch !== requestEpoch.current) return;
        setBugs(result.items); setTypedPage(result.page); setTypedTotal(result.total);
      }
    } catch (reason) {
      if (epoch !== requestEpoch.current) return;
      const message = reason instanceof Error ? reason.message : '加载版本工作项失败';
      setError(message); toast.error(message);
    } finally {
      if (epoch === requestEpoch.current) setLoading(false);
    }
  }

  useEffect(() => {
    void api.getProjectVersion(projectId, versionId).then(setVersion).catch(() => setVersion(null));
  }, [projectId, versionId]);

  useEffect(() => {
    clearLists();
    void load();
  }, [projectId, versionId, kind, selectedPriority, selectedStatus, selectedOwnerId, selectedQuery, searchParams.get('labelIds')]);

  async function create() {
    if (!draft.title.trim() || createInFlight.current) return;
    createInFlight.current = true;
    setCreating(true);
    try {
      await api.createVersionWorkItem(projectId, versionId, {
        ...draft,
        verifierUserId: draft.kind === 'BUG' && verifierUserId ? verifierUserId : undefined,
        labelIds: createLabels.map(label => label.id),
      });
      setCreateLabels([]);
      setDraft({ kind: 'REQUIREMENT', title: '', description: '', remark: '', splitMode: 'AI' });
      setCreateOpen(false);
      await load(typedPage);
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : '创建工作项失败');
    } finally {
      createInFlight.current = false;
      setCreating(false);
    }
  }

  async function openEditor(id: string) {
    try {
      setEditingItem(await api.getWorkItem(id));
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : '加载工作项失败');
    }
  }

  async function handleSaved() {
    setEditingItem(null);
    await load(typedPage);
  }

  async function removeFromVersion(item: { id: string; title: string }) {
    const confirmed = await confirm({
      title: '移出版本',
      description: `将「${item.title}」从当前版本移除。工作项会保留，不会删除。`,
      confirmLabel: '移除',
      cancelLabel: '取消',
    });
    if (!confirmed) return;
    try {
      await api.updateWorkItem(item.id, { versionId: null });
      toast.success('已从当前版本移除');
      await load(typedPage);
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : '移出版本失败');
    }
  }

  function changeVersion(nextVersionId: string) {
    if (onVersionChange) {
      onVersionChange(nextVersionId);
      return;
    }
    if (projectId) navigate(`/projects/${projectId}/versions/${nextVersionId}/work-items?${searchParams.toString()}`);
  }

  function changeKind(nextKind: WorkItemKind) {
    const next = new URLSearchParams(searchParams);
    next.set('kind', nextKind);
    next.delete('status');
    setSearchParams(next);
  }

  function applyFilters() {
    const next = new URLSearchParams(searchParams);
    const write = (name: string, value: string) => {
      if (!value || value === '__all__') next.delete(name);
      else next.set(name, value.trim());
    };
    labelFilter.write(next);
    write('q', queryDraft.draft.q);
    write('priority', queryDraft.draft.priority);
    write('status', queryDraft.draft.status);
    write('ownerId', queryDraft.draft.ownerId);
    if (next.toString() === searchParams.toString()) {
      void load(1);
      return;
    }
    setSearchParams(next);
  }

  function clearFilters() {
    queryDraft.replace({ q: '', priority: '', status: '', ownerId: '' });
    const next = new URLSearchParams(searchParams);
    labelFilter.clear();
    ['q', 'priority', 'status', 'ownerId', 'labelIds'].forEach(key => next.delete(key));
    setSearchParams(next);
  }

  function openCreate() {
    setCreateLabels([]);
    setVerifierUserId(optionalAuth?.session?.user?.id ?? '');
    setDraft(current => ({ ...current, kind }));
    setCreateOpen(true);
  }

  const visibleItems = kind === 'REQUIREMENT' ? requirements : kind === 'ISSUE' ? issues : bugs;
  const canChangeRequirements = kind === 'REQUIREMENT' && Boolean(currentVersionId && currentVersionId === versionId);
  const emptyDescription = kind === 'REQUIREMENT' ? '当前版本还没有需求。' : kind === 'ISSUE' ? '当前版本还没有问题。' : '当前版本还没有缺陷。';
  const createKindLabel = formatKindLabel(draft.kind);

  return (
    <ResizableListWorkspace>
    <div className="space-y-5">
      {editingItem ? <WorkItemEditDialog workItem={editingItem} open onOpenChange={open => { if (!open) setEditingItem(null); }} onSaved={() => void handleSaved()} /> : null}
      {changingRequirement ? <VersionRequirementChangeDialog requirement={changingRequirement} versionId={versionId} open onOpenChange={open => { if (!open) setChangingRequirement(null); }} onSaved={() => void load(typedPage)} /> : null}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (createInFlight.current) return;
          setCreateOpen(open);
          if (!open) setDraft({ kind, title: '', description: '', remark: '', splitMode: 'AI' });
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>快速新建{createKindLabel}</DialogTitle>
            <DialogDescription>填写标题即可创建当前版本的工作项，确认前不会派发执行项。</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <label className="text-sm font-medium" htmlFor="version-work-item-kind">类型</label>
              <Select value={draft.kind} onValueChange={value => setDraft(current => ({ ...current, kind: value as WorkItem['kind'] }))}>
                <SelectTrigger id="version-work-item-kind"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="REQUIREMENT">需求</SelectItem>
                  <SelectItem value="ISSUE">问题</SelectItem>
                  <SelectItem value="BUG">缺陷</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <label className="text-sm font-medium" htmlFor="version-work-item-title">标题</label>
              <Input id="version-work-item-title" autoFocus placeholder="例如：支持按组织维度导出报表" value={draft.title} onChange={event => setDraft(current => ({ ...current, title: event.target.value }))} />
            </div>
            <div className="grid gap-2">
              <label className="text-sm font-medium" htmlFor="version-work-item-description">描述</label>
              <Textarea id="version-work-item-description" rows={4} placeholder="补充会议记录或工作项背景（可选）" value={draft.description} onChange={event => setDraft(current => ({ ...current, description: event.target.value }))} />
            </div>
            {draft.kind === 'BUG' ? (
              <BugVerifierField
                value={verifierUserId}
                selected={optionalAuth?.session?.user?.id === verifierUserId ? optionalAuth.session.user : undefined}
                onChange={setVerifierUserId}
                disabled={creating}
              />
            ) : null}
            <div className="grid gap-2"><label className="text-sm font-medium">标签（可选）</label><ProjectLabelSelect projectId={projectId} value={createLabels} onChange={setCreateLabels} disabled={creating} /></div>
            <div className="grid gap-2">
              <label className="text-sm font-medium" htmlFor="version-work-item-remark">备注</label>
              <Input id="version-work-item-remark" placeholder="备注（可选）" value={draft.remark} onChange={event => setDraft(current => ({ ...current, remark: event.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={creating} onClick={() => setCreateOpen(false)}>取消</Button>
            <Button onClick={() => void create()} disabled={creating || !draft.title.trim()}>{creating ? '创建中…' : '创建'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <PageHeader
        eyebrow="Version work items"
        title="版本工作台"
        description="统一查看需求、问题和缺陷，直接编辑常用信息。"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <PagedSelect className="w-36" value={versionId} selectedLabel={version?.name} label="切换版本" placeholder="选择版本" scopeKey={projectId} loadPage={query => api.listProjectVersions(projectId, query)} onValueChange={changeVersion} />
            {showManagementLink ? <Button variant="outline" asChild><Link to={`/versions/manage?projectId=${encodeURIComponent(projectId)}`}>版本配置</Link></Button> : null}
            <ResizableListColumnSettingsSlot />
            <Button onClick={openCreate}>快速新建</Button>
          </div>
        )}
      />
      <Card>
        <CardContent className="space-y-4 p-5">
          <Tabs value={kind} onValueChange={value => changeKind(parseKind(value))}>
            <TabsList aria-label="工作项类型">
              {kindTabs.map(tab => <TabsTrigger key={tab.value} value={tab.value}>{tab.label}</TabsTrigger>)}
            </TabsList>
          </Tabs>
          <ListToolbar
            className="mb-0"
            search={<Input aria-label="搜索标题或描述" placeholder="搜索标题或描述" value={queryDraft.draft.q} onChange={event => queryDraft.patch({ q: event.target.value })} onKeyDown={event => submitQueryOnEnter(event, applyFilters)} />}
            filters={(
              <>
                <div className="min-w-0"><ProjectLabelSelect projectId={projectId} value={labelFilter.draft} onChange={labelFilter.setDraft} label="按标签筛选" />{labelFilter.error ? <p role="alert" className="text-xs text-destructive">{labelFilter.error}</p> : null}</div>
                <Select value={queryDraft.draft.priority || '__all__'} onValueChange={value => queryDraft.patch({ priority: value === '__all__' ? '' : value })}>
                  <SelectTrigger className="w-full" aria-label="按优先级"><SelectValue placeholder="优先级" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">全部优先级</SelectItem>
                    {priorityOptions.map(value => <SelectItem key={value} value={value}>{formatPriority(value)}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={queryDraft.draft.status || '__all__'} onValueChange={value => queryDraft.patch({ status: value === '__all__' ? '' : value })}>
                  <SelectTrigger className="w-full" aria-label="按状态"><SelectValue placeholder="状态" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">全部状态</SelectItem>
                    {statusOptions[kind].map(value => <SelectItem key={value} value={value}>{formatWorkItemStatus(value)}</SelectItem>)}
                  </SelectContent>
                </Select>
                {kind === 'BUG' ? (
                  <PagedSelect
                    className="w-full"
                    value={queryDraft.draft.ownerId}
                    label="按负责人筛选"
                    placeholder="全部负责人"
                    allowClear
                    emptyLabel="全部负责人"
                    loadPage={async query => {
                      const result = await api.getOrganizationMembers({ ...query, status: 'ACTIVE' });
                      return { ...result, items: result.items.map(member => ({ id: member.id, name: member.displayName || member.account || member.id })) };
                    }}
                    onValueChange={value => queryDraft.patch({ ownerId: value })}
                  />
                ) : null}
                <ListQueryActions onQuery={applyFilters} onClear={clearFilters} showClear={Boolean(labelFilter.draft.length || labelFilter.labelIds.length || selectedQuery || selectedPriority || selectedStatus || selectedOwnerId || queryDraft.draft.q || queryDraft.draft.priority || queryDraft.draft.status || queryDraft.draft.ownerId)} />
              </>
            )}
          />
          {error ? <p role="alert" className="text-sm text-destructive">{error}<Button variant="outline" size="sm" onClick={() => void load(typedPage)}>重试</Button></p> : null}
          {loading && visibleItems.length === 0 ? <div className="flex min-h-40 items-center justify-center"><Spinner className="h-7 w-7" /></div> : visibleItems.length > 0 ? <div className="overflow-x-auto rounded-md border border-border">{kind === 'REQUIREMENT' ? <RequirementListTable items={requirements} personColumn="owner" onOpen={item => void openEditor(item.id)} renderActions={item => <RowActions onChange={canChangeRequirements ? () => setChangingRequirement(item) : undefined} onEdit={() => void openEditor(item.id)} onRemove={() => void removeFromVersion(item)} />} /> : kind === 'ISSUE' ? <IssueTable items={issues} onEdit={item => void openEditor(item.id)} onRemove={item => void removeFromVersion(item)} /> : <BugTable items={bugs} onEdit={item => void openEditor(item.id)} onRemove={item => void removeFromVersion(item)} />}</div> : <EmptyState description={emptyDescription} />}
          <ListPagination page={typedPage} total={typedTotal} pageSize={PAGE_SIZE} loading={loading} onPageChange={page => void load(page)} label={`${kind === 'REQUIREMENT' ? '需求' : kind === 'ISSUE' ? '问题' : '缺陷'}列表分页`} />
        </CardContent>
      </Card>
    </div>
    </ResizableListWorkspace>
  );
}

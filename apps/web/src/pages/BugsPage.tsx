import { BugVerifierField, bugStatusMessage } from '../components/BugVerifier';
import type { ProjectLabelSummary } from '../types';
import { ProjectLabelSelect } from '../components/ProjectLabelSelect';
import { useProjectLabelFilter } from '../hooks/use-project-label-filter';
import { ListQueryActions } from '../components/ListQueryActions';
import { submitQueryOnEnter, useDraftQuery } from '../hooks/use-draft-query';
import { useListPage } from '../hooks/use-list-page';
import { ListPagination } from '../components/ListPagination';
import { PagedSelect } from '../components/PagedSelect';
import { PagedMultiSelect } from '../components/PagedMultiSelect';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api, type ListQuery } from '../api';
import { useOptionalAuth } from '../auth';
import { useScopedProjectId } from '../project-scope-context';
import { EmptyState } from '../components/EmptyState';
import { ProjectRequiredState } from '../components/ProjectRequiredState';
import { BUG_LIST_STORAGE_KEY, BugListTable, bugListColumns } from '../components/BugListTable';
import { ListExportButton } from '../components/ListExportButton';
import { isListColumnHideable, ResizableListColumnSettingsSlot, ResizableListWorkspace } from '../components/ResizableListTable';
import { createBugExportFields, MAX_BUG_EXPORT_ROWS } from '../utils/bug-export';
import { readListColumnHidden } from '../utils/list-column-width-storage';
import { MultiSelectFilter } from '../components/MultiSelectFilter';
import { ListToolbar } from '../components/ListToolbar';
import { MetricCard } from '../components/MetricCard';
import { PageHeader } from '../components/PageHeader';
import { SectionHeader } from '../components/SectionHeader';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Button as UiButton } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { Input as UiInput } from '../components/ui/input';
import { Spinner } from '../components/ui/spinner';
import { Textarea } from '../components/ui/textarea';
import { RichTextEditor, richTextToPlainText } from '../components/RichTextEditor';
import { useToast } from '../components/ui/toast';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { ImageAttachmentPicker } from '../components/ImageAttachmentPicker';
import type { Bug, Project, ProjectVersionSummary } from '../types';
import {
  type PendingImageAttachment,
  releaseImageAttachmentPreviews,
  toImageAttachmentPayload,
} from '../utils/image-attachments';
import {
  formatBugStatus,
  formatPriority,
  formatSeverity,
} from '../utils/label-utils';
import { splitFilterValues, toListQueryValues, useStoredListFilters } from '../utils/list-filter-storage';

export function BugsPage() {
  const optionalAuth = useOptionalAuth();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const scopedProjectId = useScopedProjectId();
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createWithAi, setCreateWithAi] = useState(true);
  const [createAdvancedOpen, setCreateAdvancedOpen] = useState(false);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  const [verifierUserId, setVerifierUserId] = useState(() => optionalAuth?.session?.user?.id ?? '');
  const [createLabels, setCreateLabels] = useState<ProjectLabelSummary[]>([]);
  const [createAttachments, setCreateAttachments] = useState<PendingImageAttachment[]>([]);
  const [createFiles, setCreateFiles] = useState<File[]>([]);
  const [createProjectContext, setCreateProjectContext] = useState<{ name: string; versionName: string } | null>(null);
  const [createDraft, setCreateDraft] = useState({
    workspaceId: '',
    projectId: '',
    versionId: '',
    title: '',
    description: '',
    severity: 'MEDIUM',
    priority: 'MEDIUM',
    expectedBehavior: '',
    actualBehavior: '',
    reproductionSteps: '',
  });
  const labelFilter = useProjectLabelFilter(scopedProjectId);
  const [filters, , replaceFilters] = useStoredListFilters('bugs');
  const selectedVersionId = filters.versionId;
  const selectedOwnerId = splitFilterValues(filters.ownerId);
  const selectedStatus = splitFilterValues(filters.status);
  const selectedSeverity = splitFilterValues(filters.severity);
  const selectedPriority = splitFilterValues(filters.priority);
  const keyword = filters.keyword ?? '';
  const queryDraft = useDraftQuery({
    keyword,
    versionId: selectedVersionId ?? '',
    ownerId: selectedOwnerId,
    status: selectedStatus,
    severity: selectedSeverity,
    priority: selectedPriority,
  });
  const [filterVersion, setFilterVersion] = useState<ProjectVersionSummary | null>(null);
  const toast = useToast();

  const sortBy = searchParams.get('sortBy') ?? 'createdAt';
  const sortOrder = searchParams.get('sortOrder') === 'asc' ? 'asc' : 'desc';
  const listQuery: ListQuery = { projectId: scopedProjectId || undefined, versionId: selectedVersionId, ownerId: toListQueryValues(selectedOwnerId), status: toListQueryValues(selectedStatus), priority: toListQueryValues(selectedPriority), labelIds: labelFilter.labelIds.length ? labelFilter.labelIds : undefined, q: keyword || undefined, severity: toListQueryValues(selectedSeverity), sortBy, sortOrder };
  const list = useListPage(api.getBugs, listQuery, { enabled: Boolean(scopedProjectId) });
  const exportFields = useMemo(() => createBugExportFields(window.location.origin), []);
  useEffect(() => {
    let cancelled = false;
    setFilterVersion(null);
    if (typeof api.getProjectVersion === 'function' && scopedProjectId && selectedVersionId) {
      void api.getProjectVersion(scopedProjectId, selectedVersionId).then(version => { if (!cancelled) setFilterVersion(version); }).catch(() => {});
    }
    return () => { cancelled = true; };
  }, [scopedProjectId, selectedVersionId]);
  function applyFilters() {
    setSearchParams(current => { const next = new URLSearchParams(current); labelFilter.write(next); return next; });
    replaceFilters({
      keyword: queryDraft.draft.keyword.trim() || undefined,
      workspaceId: undefined,
      versionId: queryDraft.draft.versionId || undefined,
      ownerId: queryDraft.draft.ownerId.length ? queryDraft.draft.ownerId.join(',') : undefined,
      status: queryDraft.draft.status.length ? queryDraft.draft.status.join(',') : undefined,
      severity: queryDraft.draft.severity.length ? queryDraft.draft.severity.join(',') : undefined,
      priority: queryDraft.draft.priority.length ? queryDraft.draft.priority.join(',') : undefined,
    });
  }
  function clearFilters() {
    labelFilter.clear();
    setSearchParams(current => { const next = new URLSearchParams(current); next.delete('labelIds'); next.delete('page'); return next; });
    queryDraft.replace({ keyword: '', versionId: '', ownerId: [], status: [], severity: [], priority: [] });
    replaceFilters({ keyword: undefined, workspaceId: undefined, versionId: undefined, ownerId: undefined, status: undefined, severity: undefined, priority: undefined });
  }
  const showClear = Boolean(labelFilter.draft.length || labelFilter.labelIds.length || keyword || selectedVersionId || selectedOwnerId.length || selectedStatus.length || selectedSeverity.length || selectedPriority.length || Object.values(queryDraft.draft).some(value => Array.isArray(value) ? value.length > 0 : Boolean(value)));
  function toggleSort(field: string) {
    setSearchParams(current => { const next = new URLSearchParams(current); const same = next.get('sortBy') === field; next.set('sortBy', field); next.set('sortOrder', same && next.get('sortOrder') !== 'asc' ? 'asc' : same ? 'desc' : 'asc'); next.delete('page'); return next; }, { replace: true });
  }
  const { items: pagedBugs, loading, refresh } = list;
  const bugSummary = { ...{total: 0, visible: 0, openCount: 0, criticalCount: 0}, ...list.summary };

  async function handleCreateBug(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const plainDescription = richTextToPlainText(createDraft.description);
    if (!createDraft.workspaceId || !plainDescription) {
      toast.error('请描述一下遇到的问题');
      return;
    }
    const generatedTitle = plainDescription.split('\n')[0].trim().slice(0, 80);
    const title = createDraft.title.trim() || generatedTitle || '未命名缺陷';
    setCreateSubmitting(true);
    try {
      const createdBug = await api.createBug({
        verifierUserId: verifierUserId || undefined,
        labelIds: createLabels.map(label => label.id),
        workspaceId: createDraft.workspaceId,
        projectId: createDraft.projectId || undefined,
        versionId: createDraft.versionId || undefined,
        title,
        description: plainDescription,
        severity: createDraft.severity,
        priority: createDraft.priority,
        expectedBehavior: createDraft.expectedBehavior.trim() || undefined,
        actualBehavior: createDraft.actualBehavior.trim() || undefined,
        reproductionSteps: createDraft.reproductionSteps
          .split('\n')
          .map((item) => item.trim())
          .filter(Boolean),
        screenshots:
          createAttachments.length > 0 ? toImageAttachmentPayload(createAttachments) : undefined,
      });
      let failedAttachmentCount = 0;
      for (const file of createFiles) {
        try {
          await api.uploadBugAttachment(createdBug.id, file);
        } catch {
          failedAttachmentCount += 1;
        }
      }
      if (createWithAi) {
        const organizeRequest = api.organizeBug(createdBug.id, {
          description: createDraft.description,
          attachmentNames: createFiles.map(file => file.name),
        });
        void organizeRequest
          .then(() => {
            toast.success('AI 整理已完成');
            void refresh();
          })
          .catch(() => {
            toast.error('缺陷已创建，但 AI 整理失败，当前描述已保留。');
          });
      }
      toast.success(createWithAi ? '缺陷已创建，AI 整理将在后台执行' : '缺陷已创建');
      if (failedAttachmentCount > 0) {
        toast.error(`缺陷已创建，但 ${failedAttachmentCount} 个附件上传失败，可在详情页重试。`);
      }
      setCreateLabels([]);
      setCreateAdvancedOpen(false);
      setCreateModalOpen(false);
      releaseImageAttachmentPreviews(createAttachments);
      setCreateAttachments([]);
      setCreateFiles([]);
      setCreateProjectContext(null);
      setCreateDraft({
        workspaceId: '',
        projectId: '',
        versionId: '',
        title: '',
        description: '',
        severity: 'MEDIUM',
        priority: 'MEDIUM',
        expectedBehavior: '',
        actualBehavior: '',
        reproductionSteps: '',
      });
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '创建缺陷失败');
    } finally {
      setCreateSubmitting(false);
    }
  }

  async function handleStatusChange(item: Bug, status: string) {
    if (status === item.status) return;
    setStatusUpdatingId(item.id);
    try {
      const updated = await api.updateBugStatus(item.id, { status, updatedAt: item.updatedAt });
      await refresh();
      toast.success(bugStatusMessage(updated));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '更新缺陷状态失败');
    } finally {
      setStatusUpdatingId(null);
    }
  }

  function openCreateModal() {
    setVerifierUserId(optionalAuth?.session?.user?.id ?? '');
    setCreateWithAi(true);
    if (scopedProjectId) {
      void api.getProject(scopedProjectId).then(project => {
        setCreateLabels([]);
        setCreateProjectContext({ name: project.name, versionName: project.currentVersion?.name ?? '未设置当前版本' });
        setCreateDraft(current => ({ ...current, projectId: project.id, versionId: project.currentVersionId ?? '', workspaceId: project.workspace.id }));
        setCreateModalOpen(true);
      }).catch(error => toast.error(error instanceof Error ? error.message : '加载项目失败'));
    } else {
      setCreateModalOpen(true);
    }
  }

  return (
    <>
      <PageHeader
        title="缺陷"
      />
      <Dialog
        open={createModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            releaseImageAttachmentPreviews(createAttachments);
            setCreateAttachments([]);
            setCreateFiles([]);
            setCreateAdvancedOpen(false);
            setCreateProjectContext(null);
          }
          setCreateModalOpen(open);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>新建缺陷</DialogTitle>
            <DialogDescription>先描述遇到的问题即可创建，标题会在未填写时根据描述自动生成。需要时再补充复现和处理信息。</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={(event) => void handleCreateBug(event)}>
            {createProjectContext ? <div className="grid gap-3 rounded-md border border-border bg-muted/30 p-3 text-sm sm:grid-cols-2">
              <div><div className="text-xs text-muted-foreground">项目</div><div className="mt-1 font-medium">{createProjectContext.name}</div></div>
              <div><div className="text-xs text-muted-foreground">当前版本</div><div className="mt-1 font-medium">{createProjectContext.versionName}</div></div>
            </div> : null}
            {!scopedProjectId ? <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <label className="text-sm font-semibold text-foreground">工作区</label>
                <PagedSelect value={createDraft.workspaceId} label="工作区" placeholder="选择工作区" loadPage={api.getWorkspaces}
                  onValueChange={value => setCreateDraft(current => ({ ...current, workspaceId: value, projectId: '' }))} />
              </div>
              <div className="flex flex-col gap-2">
                <label className="text-sm font-semibold text-foreground">项目（可选）</label>
                <PagedSelect value={createDraft.projectId} label="项目" placeholder="默认使用缺陷修复项目" allowClear emptyLabel="默认（缺陷修复）"
                  disabled={!createDraft.workspaceId} scopeKey={createDraft.workspaceId} loadPage={query => api.getProjects({ ...query, workspaceId: createDraft.workspaceId })}
                  onValueChange={value => setCreateDraft(current => ({ ...current, projectId: value }))} />
              </div>
            </div> : null}
            <div className="flex flex-col gap-2">
              <label className="text-sm font-semibold text-foreground" htmlFor="bug-create-description">问题描述</label>
              <RichTextEditor
                id="bug-create-description"
                autoFocus
                placeholder="例如：移动端提交订单后页面一直转圈，刷新后订单其实已经创建成功。"
                value={createDraft.description}
                onChange={(event) => setCreateDraft((current) => ({ ...current, description: event.target.value }))}
              />
            </div>
            <div className="space-y-2 rounded-md border border-border p-3">
              <div className="flex items-center justify-between gap-3">
                <div><div className="text-sm font-semibold">附件</div><div className="text-xs text-muted-foreground">日志、视频和其他复现材料直接添加，创建后自动上传。</div></div>
                <label className="cursor-pointer text-sm text-primary hover:underline"><input type="file" multiple className="hidden" disabled={createSubmitting} onChange={(event) => { const files = Array.from(event.target.files ?? []); if (files.length) setCreateFiles(current => [...current, ...files]); event.target.value = ''; }} />添加附件</label>
              </div>
              {createFiles.length ? <div className="space-y-2 rounded-md bg-muted/30 p-2">{createFiles.map((file, index) => <div key={`${file.name}-${file.size}-${file.lastModified}-${index}`} className="flex items-center gap-3 text-sm"><span className="min-w-0 flex-1 truncate">{file.name}</span><span className="shrink-0 text-xs text-muted-foreground">{Math.max(1, Math.ceil(file.size / 1024))} KB</span><button type="button" className="text-xs text-destructive hover:underline" disabled={createSubmitting} onClick={() => setCreateFiles(current => current.filter((_, itemIndex) => itemIndex !== index))}>移除</button></div>)}</div> : null}
            </div>
            <label className="flex items-start gap-3 rounded-md border border-border p-3 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={createWithAi} disabled={createSubmitting} onChange={(event) => setCreateWithAi(event.target.checked)} /><span><span className="block font-medium">AI 整理</span><span className="mt-1 block text-xs text-muted-foreground">创建后由测试专家整理标题、现象、预期行为、实际行为、复现步骤和优先级。</span></span></label>
            <button type="button" className="self-start text-sm font-medium text-primary hover:underline" onClick={() => setCreateAdvancedOpen(current => !current)}>
              {createAdvancedOpen ? '收起补充信息' : '补充严重级别、验证者、标签和截图'}
            </button>
            {createAdvancedOpen ? <div className="space-y-4 rounded-md border border-border bg-muted/30 p-4">
              <div className="flex flex-col gap-2">
                <label className="text-sm font-semibold text-foreground" htmlFor="bug-create-title">标题（可选）</label>
                <UiInput
                  id="bug-create-title"
                  placeholder="留空时按问题描述首句自动生成"
                  value={createDraft.title}
                  onChange={(event) => setCreateDraft((current) => ({ ...current, title: event.target.value }))}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <label className="text-sm font-semibold text-foreground">严重级别</label>
                <Select
                  value={createDraft.severity}
                  onValueChange={(value) => setCreateDraft((current) => ({ ...current, severity: value }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LOW">{formatSeverity('LOW')}</SelectItem>
                    <SelectItem value="MEDIUM">{formatSeverity('MEDIUM')}</SelectItem>
                    <SelectItem value="HIGH">{formatSeverity('HIGH')}</SelectItem>
                    <SelectItem value="CRITICAL">{formatSeverity('CRITICAL')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <label className="text-sm font-semibold text-foreground">优先级</label>
                <Select
                  value={createDraft.priority}
                  onValueChange={(value) => setCreateDraft((current) => ({ ...current, priority: value }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LOW">{formatPriority('LOW')}</SelectItem>
                    <SelectItem value="MEDIUM">{formatPriority('MEDIUM')}</SelectItem>
                    <SelectItem value="HIGH">{formatPriority('HIGH')}</SelectItem>
                    <SelectItem value="URGENT">{formatPriority('URGENT')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              </div>
              <div className="flex flex-col gap-2">
              <label className="text-sm font-semibold text-foreground">预期行为（可选）</label>
              <Textarea
                rows={2}
                value={createDraft.expectedBehavior}
                onChange={(event) =>
                  setCreateDraft((current) => ({ ...current, expectedBehavior: event.target.value }))
                }
              />
              </div>
              <div className="flex flex-col gap-2">
              <label className="text-sm font-semibold text-foreground">实际行为（可选）</label>
              <Textarea
                rows={2}
                value={createDraft.actualBehavior}
                onChange={(event) =>
                  setCreateDraft((current) => ({ ...current, actualBehavior: event.target.value }))
                }
              />
            </div>
            <div className="flex flex-col gap-2">
              <label className="text-sm font-semibold text-foreground">复现步骤（可选，每行一步）</label>
              <Textarea
                rows={4}
                value={createDraft.reproductionSteps}
                onChange={(event) =>
                  setCreateDraft((current) => ({ ...current, reproductionSteps: event.target.value }))
                }
              />
              </div>
              <BugVerifierField
                value={verifierUserId}
                selected={optionalAuth?.session?.user?.id === verifierUserId ? optionalAuth.session.user : undefined}
                onChange={setVerifierUserId}
                disabled={createSubmitting}
              />
              <div className="space-y-2"><label className="text-sm font-semibold">标签（可选）</label><ProjectLabelSelect projectId={createDraft.projectId} value={createLabels} onChange={setCreateLabels} disabled={createSubmitting} /></div>
              <ImageAttachmentPicker
                attachments={createAttachments}
                onChange={setCreateAttachments}
                onError={(message) => toast.error(message)}
                disabled={createSubmitting}
              />
            </div> : null}
            <DialogFooter>
              <UiButton type="submit" disabled={createSubmitting}>
                {createSubmitting ? '创建中...' : '创建缺陷'}
              </UiButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <div className="grid gap-5 md:grid-cols-4">
        <MetricCard label="缺陷总数" value={bugSummary.total} />
        <MetricCard label="当前筛选结果" value={bugSummary.visible} />
        <MetricCard label="开放中" value={bugSummary.openCount} />
        <MetricCard label="严重缺陷" value={bugSummary.criticalCount} />
      </div>
      <ResizableListWorkspace>
      <Card className="rounded-md border border-border bg-card">
        <CardHeader className="pb-4">
          <SectionHeader
            title="缺陷列表"
            extra={(
              <>
                <ListExportButton
                  objectName="缺陷"
                  total={list.total}
                  maxRows={MAX_BUG_EXPORT_ROWS}
                  disabled={!scopedProjectId || loading || Boolean(list.error)}
                  fields={exportFields}
                  getHiddenColumnIds={() => readListColumnHidden(
                    BUG_LIST_STORAGE_KEY,
                    bugListColumns.filter(isListColumnHideable).map(column => column.id),
                    optionalAuth?.session?.user?.id,
                    optionalAuth?.session?.organization?.id,
                  )}
                  loadItems={async () => (await api.exportBugs(listQuery)).items}
                  getScopeName={items => items[0]?.project?.name}
                />
                <ResizableListColumnSettingsSlot />
                <UiButton onClick={openCreateModal}>新建缺陷</UiButton>
              </>
            )}
          />
        </CardHeader>
        <CardContent className="p-5 pt-0">
          <ListToolbar
            search={(
              <UiInput
                aria-label="搜索缺陷"
                placeholder="搜索缺陷名称、编号或描述"
                value={queryDraft.draft.keyword}
                onChange={(event) => queryDraft.patch({ keyword: event.target.value })}
                onKeyDown={(event) => submitQueryOnEnter(event, applyFilters)}
              />
            )}
            filters={(
              <>
                <div className="min-w-0"><ProjectLabelSelect projectId={scopedProjectId} value={labelFilter.draft} onChange={labelFilter.setDraft} label="按标签筛选" />{labelFilter.error ? <p role="alert" className="text-xs text-destructive">{labelFilter.error}</p> : null}</div>
                <PagedSelect
                  value={queryDraft.draft.versionId}
                  selectedLabel={filterVersion?.id === queryDraft.draft.versionId ? filterVersion.name : queryDraft.draft.versionId ? '已选择版本' : undefined}
                  label="按发布版本筛选"
                  placeholder="全部版本"
                  allowClear
                  emptyLabel="全部版本"
                  className="w-full"
                  disabled={!scopedProjectId}
                  scopeKey={scopedProjectId ?? ''}
                  loadPage={query => api.listProjectVersions(scopedProjectId!, query)}
                  onValueChange={value => queryDraft.patch({ versionId: value })}
                />
                <PagedMultiSelect
                  values={queryDraft.draft.ownerId}
                  label="按负责人筛选"
                  placeholder="全部负责人"
                  className="w-full"
                  scopeKey={scopedProjectId ?? ''}
                  loadPage={async query => {
                    const result = await api.getOrganizationMembers({ ...query, status: 'ACTIVE' });
                    return { ...result, items: result.items.map(member => ({ id: member.id, name: member.displayName || member.account || member.id })) };
                  }}
                  onValuesChange={ownerId => queryDraft.patch({ ownerId })}
                />
                <MultiSelectFilter label="按状态筛选" value={queryDraft.draft.status} options={['OPEN', 'CONFIRMED', 'REPRODUCING', 'FIXING', 'FIXED', 'VERIFIED', 'CLOSED', 'WONT_FIX'].map(value => ({ value, label: formatBugStatus(value) }))} onChange={status => queryDraft.patch({ status })} />
                <MultiSelectFilter label="按严重级别筛选" value={queryDraft.draft.severity} options={['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map(value => ({ value, label: formatSeverity(value) }))} onChange={severity => queryDraft.patch({ severity })} />
                <MultiSelectFilter label="按优先级筛选" value={queryDraft.draft.priority} options={['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map(value => ({ value, label: formatPriority(value) }))} onChange={priority => queryDraft.patch({ priority })} />
                <ListQueryActions onQuery={applyFilters} onClear={clearFilters} showClear={showClear} />
              </>
            )}
          />
          {list.error ? <p role="alert" className="mb-3 text-sm text-destructive">{list.error}<UiButton variant="ghost" onClick={refresh}>重试</UiButton></p> : null}
          {!scopedProjectId ? (
            <ProjectRequiredState />
          ) : loading && pagedBugs.length === 0 ? (
            <div className="flex min-h-40 items-center justify-center">
              <Spinner className="h-7 w-7" />
            </div>
          ) : pagedBugs.length > 0 ? (
          <>
            <div className="overflow-x-auto rounded-md border border-border">
              <BugListTable
                items={pagedBugs}
                returnTo={`${location.pathname}${location.search}`}
                onStatusChange={(item, status) => void handleStatusChange(item, status)}
                statusUpdatingId={statusUpdatingId}
                sortBy={sortBy}
                sortOrder={sortOrder}
                onSort={toggleSort}
                renderActions={(item) => (
                  <>
                    <UiButton variant="default" size="sm" asChild><Link to={`/bugs/${item.id}`} state={{ returnTo: `${location.pathname}${location.search}` }}>详情</Link></UiButton>
                    {item.workflowRun?.id ? <UiButton variant="outline" size="sm" asChild><Link to={`/workflow-runs/${item.workflowRun.id}`}>来源流程</Link></UiButton> : null}
                  </>
                )}
              />
            </div>
            <ListPagination page={list.page} total={list.total} pageSize={20} loading={loading} onPageChange={list.onPageChange} label="缺陷列表分页" />
          </>
        ) : (
          <EmptyState description={showClear ? '当前筛选条件下没有缺陷，请调整筛选或清除条件。' : '当前还没有缺陷，可点击「新建缺陷」登记，或从 AI 审查阶段转换。'} />
        )}
        </CardContent>
      </Card>
      </ResizableListWorkspace>
    </>
  );
}

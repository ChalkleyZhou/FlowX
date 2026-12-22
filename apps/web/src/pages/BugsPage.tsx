import type { ProjectLabelSummary } from '../types';
import { ProjectLabelSelect } from '../components/ProjectLabelSelect';
import { ProjectLabelBadges } from '../components/ProjectLabelBadges';
import { useProjectLabelFilter } from '../hooks/use-project-label-filter';
import { ListQueryActions } from '../components/ListQueryActions';
import { submitQueryOnEnter, useDraftQuery } from '../hooks/use-draft-query';
import { useListPage } from '../hooks/use-list-page';
import { ListPagination } from '../components/ListPagination';
import { PagedSelect } from '../components/PagedSelect';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useScopedProjectId } from '../project-scope-context';
import { EmptyState } from '../components/EmptyState';
import { ProjectRequiredState } from '../components/ProjectRequiredState';
import { ListToolbar } from '../components/ListToolbar';
import { MetricCard } from '../components/MetricCard';
import { PageHeader } from '../components/PageHeader';
import { RecordListItem } from '../components/RecordListItem';
import { SectionHeader } from '../components/SectionHeader';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Badge } from '../components/ui/badge';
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
import type { Bug, Project, Workspace } from '../types';
import {
  type PendingImageAttachment,
  releaseImageAttachmentPreviews,
  toImageAttachmentPayload,
} from '../utils/image-attachments';
import {
  formatBugStatus,
  formatPriority,
  formatPriorityLabel,
  formatSeverity,
  formatSeverityLabel,
} from '../utils/label-utils';
import { useStoredListFilters } from '../utils/list-filter-storage';

export function BugsPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const scopedProjectId = useScopedProjectId();
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createWithAi, setCreateWithAi] = useState(true);
  const [createAdvancedOpen, setCreateAdvancedOpen] = useState(false);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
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
  const selectedWorkspaceId = filters.workspaceId;
  const selectedStatus = filters.status;
  const selectedSeverity = filters.severity;
  const selectedPriority = filters.priority;
  const keyword = filters.keyword ?? '';
  const queryDraft = useDraftQuery({
    keyword,
    workspaceId: selectedWorkspaceId ?? '',
    status: selectedStatus ?? '',
    severity: selectedSeverity ?? '',
    priority: selectedPriority ?? '',
  });
  const toast = useToast();

  const list = useListPage(api.getBugs, { projectId: scopedProjectId || undefined, workspaceId: selectedWorkspaceId, status: selectedStatus, priority: selectedPriority, labelIds: labelFilter.labelIds.length ? labelFilter.labelIds : undefined, q: keyword || undefined, severity: selectedSeverity }, { enabled: Boolean(scopedProjectId) });
  function applyFilters() {
    setSearchParams(current => { const next = new URLSearchParams(current); labelFilter.write(next); return next; });
    replaceFilters({
      keyword: queryDraft.draft.keyword.trim() || undefined,
      workspaceId: queryDraft.draft.workspaceId || undefined,
      status: queryDraft.draft.status || undefined,
      severity: queryDraft.draft.severity || undefined,
      priority: queryDraft.draft.priority || undefined,
    });
  }
  function clearFilters() {
    labelFilter.clear();
    setSearchParams(current => { const next = new URLSearchParams(current); next.delete('labelIds'); next.delete('page'); return next; });
    queryDraft.replace({ keyword: '', workspaceId: '', status: '', severity: '', priority: '' });
    replaceFilters({ keyword: undefined, workspaceId: undefined, status: undefined, severity: undefined, priority: undefined });
  }
  const showClear = Boolean(labelFilter.draft.length || labelFilter.labelIds.length || keyword || selectedWorkspaceId || selectedStatus || selectedSeverity || selectedPriority || Object.values(queryDraft.draft).some(Boolean));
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
      let aiAssistFailed = false;
      if (createWithAi) {
        try {
          const draft = await api.assistBug({
            description: createDraft.description,
            attachmentNames: createFiles.map(file => file.name),
          });
          await api.updateBug(createdBug.id, {
            updatedAt: createdBug.updatedAt,
            title: draft.title,
            expectedBehavior: draft.expectedBehavior || undefined,
            actualBehavior: draft.actualBehavior || undefined,
            reproductionSteps: draft.reproductionSteps,
            severity: draft.severity,
            priority: draft.priority,
          });
        } catch {
          aiAssistFailed = true;
        }
      }
      toast.success('缺陷已创建');
      if (failedAttachmentCount > 0) {
        toast.error(`缺陷已创建，但 ${failedAttachmentCount} 个附件上传失败，可在详情页重试。`);
      }
      if (aiAssistFailed) {
        toast.error('缺陷已创建，但 AI 整理失败，当前描述已保留。');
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
      await api.updateBugStatus(item.id, { status, updatedAt: item.updatedAt });
      await refresh();
      toast.success('缺陷状态已更新');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '更新缺陷状态失败');
    } finally {
      setStatusUpdatingId(null);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Bug Registry"
        title="缺陷中心"
        description="集中管理手动登记与 AI 审查沉淀的缺陷，统一查看严重级别、优先级、来源流程和修复上下文。"
        actions={
          <UiButton onClick={() => {
            setCreateWithAi(true);
            if (scopedProjectId) {
              void api.getProject(scopedProjectId).then(project => {
                setCreateLabels([]);
                setCreateProjectContext({ name: project.name, versionName: project.currentVersion?.name ?? '未设置当前版本' });
                setCreateDraft(current => ({ ...current, projectId: project.id, versionId: project.currentVersionId ?? '', workspaceId: project.workspace.id }));
                setCreateModalOpen(true);
              }).catch(error => toast.error(error instanceof Error ? error.message : '加载项目失败'));
            } else { setCreateModalOpen(true); }
          }}>新建缺陷</UiButton>
        }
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
              {createAdvancedOpen ? '收起补充信息' : '补充严重级别、标签和截图'}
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
      <Card className="rounded-md border border-border bg-card">
        <CardHeader className="pb-4">
          <SectionHeader eyebrow="Bug Registry" title="缺陷列表" />
        </CardHeader>
        <CardContent className="p-5 pt-0">
          {list.error ? <p role="alert" className="mb-3 text-sm text-destructive">{list.error}<UiButton variant="ghost" onClick={refresh}>重试</UiButton></p> : null}
          {!scopedProjectId ? (
            <ProjectRequiredState />
          ) : loading && pagedBugs.length === 0 && !keyword ? (
            <div className="flex min-h-40 items-center justify-center">
              <Spinner className="h-7 w-7" />
            </div>
          ) : (
            <>
              <ListToolbar
                search={(
                  <UiInput
                    aria-label="搜索缺陷"
                    placeholder="搜索标题、描述、需求、工作区"
                    value={queryDraft.draft.keyword}
                    onChange={(event) => queryDraft.patch({ keyword: event.target.value })}
                    onKeyDown={(event) => submitQueryOnEnter(event, applyFilters)}
                  />
                )}
                filters={(
                  <>
                    <div className="min-w-48"><ProjectLabelSelect projectId={scopedProjectId} value={labelFilter.draft} onChange={labelFilter.setDraft} label="按标签筛选" />{labelFilter.error ? <p role="alert" className="text-xs text-destructive">{labelFilter.error}</p> : null}</div>
                    <PagedSelect value={queryDraft.draft.workspaceId} label="按工作区筛选" placeholder="全部工作区" allowClear emptyLabel="全部工作区" className="w-[180px]" loadPage={api.getWorkspaces}
                      onValueChange={value => queryDraft.patch({ workspaceId: value })} />
                    <Select
                      value={queryDraft.draft.status || '__all__'}
                      onValueChange={(value) => queryDraft.patch({ status: value === '__all__' ? '' : value })}
                    >
                      <SelectTrigger className="w-[180px]">
                        <SelectValue placeholder="按状态筛选" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">全部状态</SelectItem>
                        <SelectItem value="OPEN">{formatBugStatus('OPEN')}</SelectItem>
                        <SelectItem value="CONFIRMED">{formatBugStatus('CONFIRMED')}</SelectItem>
                        <SelectItem value="FIXING">{formatBugStatus('FIXING')}</SelectItem>
                        <SelectItem value="FIXED">{formatBugStatus('FIXED')}</SelectItem>
                        <SelectItem value="VERIFIED">{formatBugStatus('VERIFIED')}</SelectItem>
                        <SelectItem value="CLOSED">{formatBugStatus('CLOSED')}</SelectItem>
                        <SelectItem value="WONT_FIX">{formatBugStatus('WONT_FIX')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select
                      value={queryDraft.draft.severity || '__all__'}
                      onValueChange={(value) => queryDraft.patch({ severity: value === '__all__' ? '' : value })}
                    >
                      <SelectTrigger className="w-[180px]">
                        <SelectValue placeholder="按严重级别筛选" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">全部严重级别</SelectItem>
                        <SelectItem value="LOW">{formatSeverity('LOW')}</SelectItem>
                        <SelectItem value="MEDIUM">{formatSeverity('MEDIUM')}</SelectItem>
                        <SelectItem value="HIGH">{formatSeverity('HIGH')}</SelectItem>
                        <SelectItem value="CRITICAL">{formatSeverity('CRITICAL')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select
                      value={queryDraft.draft.priority || '__all__'}
                      onValueChange={(value) => queryDraft.patch({ priority: value === '__all__' ? '' : value })}
                    >
                      <SelectTrigger className="w-[180px]">
                        <SelectValue placeholder="按优先级筛选" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__">全部优先级</SelectItem>
                        <SelectItem value="LOW">{formatPriority('LOW')}</SelectItem>
                        <SelectItem value="MEDIUM">{formatPriority('MEDIUM')}</SelectItem>
                        <SelectItem value="HIGH">{formatPriority('HIGH')}</SelectItem>
                        <SelectItem value="URGENT">{formatPriority('URGENT')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <ListQueryActions onQuery={applyFilters} onClear={clearFilters} showClear={showClear} />
                  </>
                )}
              />
        {pagedBugs.length > 0 ? (
          <>
            <div className="flex flex-col gap-3.5">
              {pagedBugs.map((item) => (
              <RecordListItem
                key={item.id}
                title={<div className="space-y-1"><div className="text-base font-semibold leading-6 text-foreground">{item.title}</div><div className="text-xs font-normal text-muted-foreground">{item.displayCode ?? item.id}</div></div>}
                badges={
                  <>
                    <Badge variant="destructive">{formatSeverityLabel(item.severity)}</Badge>
                    <Badge variant="outline">{formatPriorityLabel(item.priority)}</Badge>
                    <span className="inline-flex items-center gap-1 text-xs"><span className="text-muted-foreground">标签</span><ProjectLabelBadges labels={item.labels} /></span>
                    <Select value={item.status} onValueChange={(value) => void handleStatusChange(item, value)} disabled={statusUpdatingId === item.id}>
                      <SelectTrigger className="h-7 w-[108px] rounded-full border-border px-3 text-xs">
                        <SelectValue aria-label="修改缺陷状态" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="OPEN">{formatBugStatus('OPEN')}</SelectItem>
                        <SelectItem value="CONFIRMED">{formatBugStatus('CONFIRMED')}</SelectItem>
                        <SelectItem value="FIXING">{formatBugStatus('FIXING')}</SelectItem>
                        <SelectItem value="FIXED">{formatBugStatus('FIXED')}</SelectItem>
                        <SelectItem value="VERIFIED">{formatBugStatus('VERIFIED')}</SelectItem>
                        <SelectItem value="CLOSED">{formatBugStatus('CLOSED')}</SelectItem>
                        <SelectItem value="WONT_FIX">{formatBugStatus('WONT_FIX')}</SelectItem>
                      </SelectContent>
                    </Select>
                    <Badge variant="default">
                      {item.workspace?.name ?? '未绑定工作区'}
                    </Badge>
                  </>
                }
                description={<p className="leading-6">{item.description}</p>}
                details={
                  <>
                    <p className="text-sm leading-6 text-muted-foreground">来源工作项：{item.workItem ? `${item.workItem.displayCode ?? item.workItem.id} · ${item.workItem.title}` : '未关联工作项'}</p>
                    <p className="text-sm leading-6 text-muted-foreground">分支：{item.branchName ?? '未记录分支'}</p>
                  </>
                }
                actions={
                  <>
                    <UiButton variant="outline" asChild>
                      <Link to={`/bugs/${item.id}`} state={{ returnTo: `${location.pathname}${location.search}` }}>查看详情</Link>
                    </UiButton>
                    {item.workflowRun?.id ? (
                      <UiButton variant="outline" asChild>
                        <Link to={`/workflow-runs/${item.workflowRun.id}`}>查看来源流程</Link>
                      </UiButton>
                    ) : null}
                  </>
                }
              />
              ))}
            </div>
            <ListPagination page={list.page} total={list.total} loading={loading} onPageChange={list.onPageChange} label="Bug列表分页" />
          </>
        ) : (
          <EmptyState description="当前还没有缺陷，可点击「新建缺陷」登记，或从 AI 审查阶段转换。" />
        )}
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}

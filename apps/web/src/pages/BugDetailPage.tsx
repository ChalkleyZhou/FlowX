import { BugVerifierField, getVerifier, bugStatusMessage } from '../components/BugVerifier';
import { ProjectLabelSelect } from '../components/ProjectLabelSelect';
import { WorkItemAuditInfo } from '../components/WorkItemAuditInfo';
import { useBugAutosave } from '../hooks/use-bug-autosave';
import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../lib/utils';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useListPage } from '../hooks/use-list-page';
import { ListPagination } from '../components/ListPagination';
import { api, getBugScreenshotUrl } from '../api';
import { withCurrentProject } from '../project-scope';
import { useAdoptProject, useProjectScopeOptional } from '../project-scope-context';
import { LOCAL_ONLY_WORKFLOW_MESSAGE, useOnlineAiProviders } from '../online-ai';
import { AuthenticatedImage } from '../components/AuthenticatedImage';
import { ImageAttachmentPicker } from '../components/ImageAttachmentPicker';
import { ContextPanel } from '../components/ContextPanel';
import { DetailHeader } from '../components/DetailHeader';
import { SectionHeader } from '../components/SectionHeader';
import { Alert, AlertDescription, AlertTitle } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button as UiButton } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { Input as UiInput } from '../components/ui/input';
import { Spinner } from '../components/ui/spinner';
import { useToast } from '../components/ui/toast';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { PagedSelect } from '../components/PagedSelect';
import { OrganizationMemberMultiSelect } from '../components/OrganizationMemberMultiSelect';
import { useConfirm } from '../components/ConfirmDialog';
import { useStoredListFilters } from '../utils/list-filter-storage';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import type { Bug, BugScreenshot, WorkItemAttachment, WorkItemComment } from '../types';
import {
  type PendingImageAttachment,
  releaseImageAttachmentPreviews,
  toImageAttachmentPayload,
} from '../utils/image-attachments';
import {
  formatBugStatus,
  formatPriority,
  formatPriorityLabel,
  formatReviewFindingType,
  formatSeverity,
  formatSeverityLabel,
} from '../utils/label-utils';

export function BugDetailPage() {
  const { bugId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const scope = useProjectScopeOptional();
  const [bug, setBug] = useState<Bug | null>(null);

  const [fixModalOpen, setFixModalOpen] = useState(false);
  const [fixSubmitting, setFixSubmitting] = useState(false);
  const [fixRepositoryIds, setFixRepositoryIds] = useState<string[]>([]);
  const onlineAi = useOnlineAiProviders();
  const [fixAiProvider, setFixAiProvider] = useState<'codex' | 'cursor' | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    variant: 'default' | 'destructive';
    title: string;
    description: string;
  } | null>(null);
  const [newAttachments, setNewAttachments] = useState<PendingImageAttachment[]>([]);
  const [previewScreenshot, setPreviewScreenshot] = useState<BugScreenshot | null>(null);
  const [comments, setComments] = useState<WorkItemComment[]>([]);
  const [attachments, setAttachments] = useState<WorkItemAttachment[]>([]);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [deletingCommentIds, setDeletingCommentIds] = useState<string[]>([]);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [navigation, setNavigation] = useState<{
    previous: { bug: Bug; page: number } | null;
    next: { bug: Bug; page: number } | null;
    loading: boolean;
  }>({ previous: null, next: null, loading: false });
  const [draft, setDraft] = useState({
    title: '',
    description: '',
    branchName: '',
    expectedBehavior: '',
    actualBehavior: '',
    reproductionSteps: '',
    resolution: '',
  });
  const toast = useToast();
  const confirm = useConfirm();
  const autosave = useBugAutosave(bugId, setBug, message => toast.error(message));
  const meta = autosave.meta;
  const [storedBugFilters] = useStoredListFilters('bugs');
  const storedBugFilterKey = JSON.stringify(storedBugFilters);

  const repositories = useListPage(query => api.getWorkspaceRepositories(bug!.workspace!.id,query), {workspaceId:bug?.workspace?.id}, {enabled:fixModalOpen && Boolean(bug?.workspace?.id),pageKey:'fixRepositoriesPage'});
  const availableRepositories = repositories.items;
  const canStartFixWorkflow =
    bug != null &&
    ['OPEN', 'CONFIRMED'].includes(bug.status) &&
    (!bug.fixWorkflowRun || ['DONE', 'FAILED'].includes(bug.fixWorkflowRun.status));

  async function refresh() {
    if (!bugId) {
      return;
    }
    setLoading(true);
    try {
      const nextBug = await api.getBug(bugId);
      if (!autosave.load(bugId, nextBug)) return;
      setBug(nextBug);
      setDraft({
        title: nextBug.title,
        description: nextBug.description,
        branchName: nextBug.branchName ?? '',
        expectedBehavior: nextBug.expectedBehavior ?? '',
        actualBehavior: nextBug.actualBehavior ?? '',
        reproductionSteps: (nextBug.reproductionSteps ?? []).join('\n'),
        resolution: nextBug.resolution ?? '',
      });
      const [nextComments, nextAttachments] = await Promise.all([
        api.getBugComments ? api.getBugComments(bugId).catch(() => []) : Promise.resolve([]),
        api.getBugAttachments ? api.getBugAttachments(bugId).catch(() => []) : Promise.resolve([]),
      ]);
      setComments(nextComments);
      setAttachments(nextAttachments);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '加载缺陷详情失败');
    } finally {
      setLoading(false);
    }
  }

  async function submitComment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!bugId || !commentDraft.trim()) return;
    setCommentSubmitting(true);
    try {
      const comment = await api.createBugComment(bugId, commentDraft.trim());
      setComments(current => [...current, comment]);
      setCommentDraft('');
      toast.success('评论已添加');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '添加评论失败');
    } finally {
      setCommentSubmitting(false);
    }
  }

  async function deleteComment(comment: WorkItemComment) {
    if (!bugId || !comment.canDelete || deletingCommentIds.includes(comment.id)) return;
    const chars = Array.from(comment.content);
    const preview = chars.length > 60 ? `${chars.slice(0, 60).join('')}…` : comment.content;
    const confirmed = await confirm({
      title: '删除评论',
      description: <span className="[overflow-wrap:anywhere]">确认删除{comment.createdByUser?.displayName ?? comment.createdByName}的评论「{preview}」吗？删除后这条评论不再显示，也无法在页面上恢复。</span>,
      confirmLabel: '删除评论',
      destructive: true,
    });
    if (!confirmed) return;
    setDeletingCommentIds(current => [...current, comment.id]);
    try {
      await api.deleteBugComment(bugId, comment.id);
      setComments(current => current.filter(item => item.id !== comment.id));
      toast.success('评论已删除');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除评论失败');
    } finally {
      setDeletingCommentIds(current => current.filter(id => id !== comment.id));
    }
  }

  async function changeStatus(status: string) {
    if (!bug || !status || status === bug.status) return;
    try {
      const nextBug = await autosave.write(latest => api.updateBugStatus(latest.id, { status, updatedAt: latest.updatedAt }));
      toast.success(bugStatusMessage(nextBug));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '更新缺陷状态失败');
    }
  }

  async function uploadAttachment(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!bugId || !file) return;
    setAttachmentUploading(true);
    try {
      const attachment = await api.uploadBugAttachment(bugId, file);
      setAttachments(current => [...current, attachment]);
      toast.success('文件已上传');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '上传文件失败');
    } finally {
      setAttachmentUploading(false);
    }
  }

  async function downloadAttachment(attachment: WorkItemAttachment) {
    if (!bugId) return;
    try {
      const blob = await api.fetchBugAttachmentContent(bugId, attachment.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = attachment.fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '附件下载失败');
    }
  }

  async function deleteAttachment(attachment: WorkItemAttachment) {
    const confirmed = await confirm({
      description: `确认删除附件“${attachment.fileName}”吗？删除后不可恢复。`,
      confirmLabel: '删除附件',
      destructive: true,
    });
    if (!confirmed || !bugId) return;
    try {
      await api.deleteBugAttachment(bugId, attachment.id);
      setAttachments(current => current.filter(item => item.id !== attachment.id));
      toast.success('附件已删除');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除附件失败');
    }
  }

  async function deleteBug() {
    if (!bug?.canDelete || !bugId) return;
    const confirmed = await confirm({
      title: '删除缺陷',
      description: `删除「${bug.title}」后，缺陷、评论、附件和执行计划都会被移除。进行中的工作流或已启动但未结束的执行项会阻止删除。确认继续吗？`,
      confirmLabel: '删除缺陷',
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await api.deleteBug(bugId);
      autosave.abandon();
      toast.success('缺陷已删除');
      navigate(returnTo);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除缺陷失败');
    }
  }

  useEffect(() => {
    void refresh();
  }, [bugId]);

  useEffect(() => {
    if (onlineAi?.defaultProvider) {
      setFixAiProvider(onlineAi.defaultProvider);
    }
  }, [onlineAi?.defaultProvider]);

  async function handleStartFixWorkflow() {
    if (!bugId) return;
    setFixSubmitting(true);
    try {
      if (!(await ensureMetaSaved())) return;
      const result = await api.startBugFixWorkflow(bugId, {
        repositoryIds: fixRepositoryIds,
        aiProvider: onlineAi?.onlineAvailable ? fixAiProvider ?? undefined : undefined,
      });
      toast.success('已发起缺陷修复工作流，仓库准备完成后可选择执行方式');
      setFixModalOpen(false);
      navigate(`/workflow-runs/${result.workflowRun.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '发起修复工作流失败');
    } finally {
      setFixSubmitting(false);
    }
  }

  async function submit(values: {
    title: string;
    description: string;
    branchName?: string;
    expectedBehavior?: string;
    actualBehavior?: string;
    reproductionSteps?: string;
    resolution?: string;
    screenshots?: Array<{
      fileName: string;
      contentType: string;
      dataBase64: string;
    }>;
  }) {
    if (!bugId) {
      return;
    }
    setSaving(true);
    try {
      const nextBug = await autosave.write(latest => api.updateBug(bugId, {
        ...values,
        updatedAt: latest.updatedAt,
        reproductionSteps: values.reproductionSteps
          ? values.reproductionSteps.split('\n').map((item) => item.trim()).filter(Boolean)
          : [],
      }));
      setDraft({
        title: nextBug.title,
        description: nextBug.description,
        branchName: nextBug.branchName ?? '',
        expectedBehavior: nextBug.expectedBehavior ?? '',
        actualBehavior: nextBug.actualBehavior ?? '',
        reproductionSteps: (nextBug.reproductionSteps ?? []).join('\n'),
        resolution: nextBug.resolution ?? '',
      });
      setSaveFeedback({
        variant: 'default',
        title: '保存成功',
        description: '缺陷信息已更新，你可以继续完善修复上下文或返回列表。',
      });
      toast.success('缺陷已更新');
    } catch (error) {
      setSaveFeedback({
        variant: 'destructive',
        title: '保存失败',
        description: error instanceof Error ? error.message : '更新缺陷失败',
      });
      toast.error(error instanceof Error ? error.message : '更新缺陷失败');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const plainDescription = draft.description.trim();
    if (!draft.title.trim() || !plainDescription) {
      setSaveFeedback({
        variant: 'destructive',
        title: '保存失败',
        description: '请完整填写标题和描述。',
      });
      toast.error('请完整填写标题和描述');
      return;
    }

    await submit({
      title: draft.title.trim(),
      description: plainDescription,
      branchName: draft.branchName.trim() || undefined,
      expectedBehavior: draft.expectedBehavior.trim() || undefined,
      actualBehavior: draft.actualBehavior.trim() || undefined,
      reproductionSteps: draft.reproductionSteps,
      resolution: draft.resolution.trim() || undefined,
      screenshots:
        newAttachments.length > 0 ? toImageAttachmentPayload(newAttachments) : undefined,
    });
    releaseImageAttachmentPreviews(newAttachments);
    setNewAttachments([]);
  }

  useAdoptProject(bug?.project?.id ?? bug?.projectId);
  const bugListHref = withCurrentProject('/bugs', bug?.project?.id ?? bug?.projectId ?? scope?.projectId ?? null);
  const state = location.state as { returnTo?: unknown } | null;
  const returnTo = typeof state?.returnTo === 'string' && state.returnTo.startsWith('/') && !state.returnTo.startsWith('//')
    ? state.returnTo
    : bugListHref;

  useEffect(() => {
    if (!bugId || typeof api.getBugs !== 'function') return;
    const context = new URL(returnTo, window.location.origin);
    const storedFilters = JSON.parse(storedBugFilterKey) as Record<string, string>;
    const value = (key: string) => context.searchParams.get(key) || storedFilters[key] || undefined;
    const projectId = context.searchParams.get('projectId') || bug?.projectId || bug?.project?.id || scope?.projectId || undefined;
    const pageValue = Number(context.searchParams.get('page') ?? 1);
    const page = Number.isSafeInteger(pageValue) && pageValue > 0 ? pageValue : 1;
    const labelIds = context.searchParams.get('labelIds')?.split(',').map(item => item.trim()).filter(Boolean);
    const filters = {
      projectId,
      status: value('status'),
      severity: value('severity'),
      priority: value('priority'),
      q: value('keyword') || value('q'),
      labelIds: labelIds?.length ? labelIds : undefined,
    };
    let cancelled = false;
    setNavigation(current => ({ ...current, loading: true }));

    async function loadNavigation() {
      try {
        let result = await api.getBugs({ ...filters, page, pageSize: 20 });
        let items = result.items;
        let currentPage = result.page;
        let currentIndex = items.findIndex(item => item.id === bugId);
        if (currentIndex < 0) {
          result = await api.getBugs({ ...filters, page: 1, pageSize: 100 });
          items = result.items;
          currentPage = result.page;
          currentIndex = items.findIndex(item => item.id === bugId);
        }
        if (currentIndex < 0) {
          if (!cancelled) setNavigation({ previous: null, next: null, loading: false });
          return;
        }

        const previousPage = currentIndex === 0 && currentPage > 1
          ? api.getBugs({ ...filters, page: currentPage - 1, pageSize: 20 })
          : Promise.resolve(null);
        const nextPage = currentIndex === items.length - 1 && currentPage < result.totalPages
          ? api.getBugs({ ...filters, page: currentPage + 1, pageSize: 20 })
          : Promise.resolve(null);
        const [previousResult, nextResult] = await Promise.all([previousPage, nextPage]);
        const previousItem = currentIndex > 0 ? items[currentIndex - 1] : previousResult?.items.at(-1);
        const nextItem = currentIndex < items.length - 1 ? items[currentIndex + 1] : nextResult?.items[0];
        if (!cancelled) {
          setNavigation({
            previous: previousItem ? { bug: previousItem, page: previousResult?.page ?? currentPage } : null,
            next: nextItem ? { bug: nextItem, page: nextResult?.page ?? currentPage } : null,
            loading: false,
          });
        }
      } catch {
        if (!cancelled) setNavigation({ previous: null, next: null, loading: false });
      }
    }

    void loadNavigation();
    return () => { cancelled = true; };
  }, [bugId, returnTo, scope?.projectId, bug?.projectId, bug?.project?.id, storedBugFilterKey]);

  async function ensureMetaSaved() {
    if (await autosave.settle()) return true;
    toast.error('工作项信息尚未保存，请先重试或还原');
    return false;
  }

  async function navigateToNeighbor(target: { bug: Bug; page: number } | null) {
    if (!target || !(await ensureMetaSaved())) return;
    const nextReturnUrl = new URL(returnTo, window.location.origin);
    if (target.page > 1) nextReturnUrl.searchParams.set('page', String(target.page));
    else nextReturnUrl.searchParams.delete('page');
    navigate(`/bugs/${target.bug.id}`, {
      state: { returnTo: `${nextReturnUrl.pathname}${nextReturnUrl.search}${nextReturnUrl.hash}` },
    });
  }

  if (!bugId) {
    return <Navigate to={bugListHref} replace />;
  }

  return (
    <>
      <div className="flex flex-col gap-[18px]">
        <DetailHeader
          eyebrow="Bug Detail"
          title={bug?.title ?? '缺陷详情'}
          description="查看并维护缺陷的当前状态、严重级别和来源信息。"
          badges={[
            { key: 'displayCode', label: bug?.displayCode ?? bug?.id ?? 'BUG', variant: 'outline' },
            { key: 'severity', label: formatSeverityLabel(bug?.severity), variant: 'destructive' },
            { key: 'priority', label: formatPriorityLabel(bug?.priority ?? 'MEDIUM'), variant: 'outline' },
            { key: 'status', label: formatBugStatus(bug?.status ?? 'OPEN'), variant: 'secondary' },
            { key: 'workspace', label: bug?.workspace?.name ?? '未绑定工作区', variant: 'default' },
          ]}
          actions={
            <>
              <UiButton
                type="button"
                variant="outline"
                disabled={navigation.loading || !navigation.previous}
                onClick={() => void navigateToNeighbor(navigation.previous)}
                aria-label="查看上一条缺陷"
              >
                上一条
              </UiButton>
              <UiButton
                type="button"
                variant="outline"
                disabled={navigation.loading || !navigation.next}
                onClick={() => void navigateToNeighbor(navigation.next)}
                aria-label="查看下一条缺陷"
              >
                下一条
              </UiButton>
              <Select value={bug?.status ?? 'OPEN'} onValueChange={(value) => void changeStatus(value)}>
                <SelectTrigger className="w-[128px]" aria-label="修改缺陷状态"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="OPEN">{formatBugStatus('OPEN')}</SelectItem>
                  <SelectItem value="CONFIRMED">{formatBugStatus('CONFIRMED')}</SelectItem>
                  <SelectItem value="REPRODUCING">{formatBugStatus('REPRODUCING')}</SelectItem>
                  <SelectItem value="FIXING">{formatBugStatus('FIXING')}</SelectItem>
                  <SelectItem value="FIXED">{formatBugStatus('FIXED')}</SelectItem>
                  <SelectItem value="VERIFIED">{formatBugStatus('VERIFIED')}</SelectItem>
                  <SelectItem value="CLOSED">{formatBugStatus('CLOSED')}</SelectItem>
                  <SelectItem value="WONT_FIX">{formatBugStatus('WONT_FIX')}</SelectItem>
                </SelectContent>
              </Select>
              {canStartFixWorkflow ? (
                <UiButton onClick={() => setFixModalOpen(true)}>发起修复工作流</UiButton>
              ) : null}
              <UiButton variant="outline" asChild>
                <Link to={returnTo}>返回缺陷列表</Link>
              </UiButton>
              {bug?.canDelete ? <UiButton variant="destructive" onClick={() => void deleteBug()}>删除缺陷</UiButton> : null}
              {bug?.fixWorkflowRun?.id ? (
                <UiButton variant="outline" asChild>
                  <Link to={`/workflow-runs/${bug.fixWorkflowRun.id}`}>查看修复工作流</Link>
                </UiButton>
              ) : null}
              {bug?.workflowRun?.id ? (
                <UiButton variant="outline" asChild>
                  <Link to={`/workflow-runs/${bug.workflowRun.id}`}>查看来源流程</Link>
                </UiButton>
              ) : null}
            </>
          }
        />

        {loading && !bug ? (
          <Card><CardContent className="flex min-h-48 items-center justify-center"><Spinner className="h-7 w-7" /></CardContent></Card>
        ) : bug && meta ? (
          <form className="flex flex-col gap-5" onSubmit={(event) => void handleSubmit(event)}>
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
              <div className="flex flex-col gap-5">
                <Card>
                  <CardHeader className="pb-4">
                    <SectionHeader eyebrow="Bug content" title="缺陷内容" description="记录故障现象、复现条件和修复结果。" />
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                {saveFeedback ? (
                  <Alert variant={saveFeedback.variant} className="mb-1">
                    <AlertTitle>{saveFeedback.title}</AlertTitle>
                    <AlertDescription>{saveFeedback.description}</AlertDescription>
                  </Alert>
                ) : null}
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-semibold text-foreground" htmlFor="bug-title">标题</label>
                  <UiInput
                    id="bug-title"
                    value={draft.title}
                    onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-semibold text-foreground" htmlFor="bug-description">描述</label>
                  <Textarea
                    id="bug-description"
                    rows={7}
                    value={draft.description}
                    onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-semibold text-foreground" htmlFor="bug-branch">分支</label>
                  <UiInput
                    id="bug-branch"
                    value={draft.branchName}
                    onChange={(event) => setDraft((current) => ({ ...current, branchName: event.target.value }))}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-semibold text-foreground" htmlFor="bug-expected">预期行为</label>
                  <Textarea
                    id="bug-expected"
                    rows={3}
                    value={draft.expectedBehavior}
                    onChange={(event) => setDraft((current) => ({ ...current, expectedBehavior: event.target.value }))}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-semibold text-foreground" htmlFor="bug-actual">实际行为</label>
                  <Textarea
                    id="bug-actual"
                    rows={3}
                    value={draft.actualBehavior}
                    onChange={(event) => setDraft((current) => ({ ...current, actualBehavior: event.target.value }))}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-semibold text-foreground" htmlFor="bug-reproduction">复现步骤</label>
                  <Textarea
                    id="bug-reproduction"
                    rows={5}
                    value={draft.reproductionSteps}
                    onChange={(event) => setDraft((current) => ({ ...current, reproductionSteps: event.target.value }))}
                    placeholder="每行一步"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-semibold text-foreground" htmlFor="bug-resolution">处理结论</label>
                  <Textarea
                    id="bug-resolution"
                    rows={4}
                    value={draft.resolution}
                    onChange={(event) => setDraft((current) => ({ ...current, resolution: event.target.value }))}
                  />
                </div>
                {bug?.screenshots && bug.screenshots.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    <label className="text-sm font-semibold text-foreground">已有截图</label>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                      {bug.screenshots.map((screenshot) => (
                        <button
                          type="button"
                          key={screenshot.id}
                          className="group relative aspect-square overflow-hidden rounded-md border border-border bg-muted/30 text-left transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                          aria-label={`预览截图：${screenshot.fileName}`}
                          title={screenshot.fileName}
                          onClick={() => setPreviewScreenshot(screenshot)}
                        >
                          <AuthenticatedImage
                            src={getBugScreenshotUrl(bug.id, screenshot.id)}
                            alt={screenshot.fileName}
                            className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.03]"
                          />
                          <span className="absolute inset-x-0 bottom-0 truncate bg-foreground/65 px-2 py-1 text-left text-xs text-background opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                            {screenshot.fileName}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                <ImageAttachmentPicker
                  attachments={newAttachments}
                  existingCount={bug?.screenshots?.length ?? 0}
                  onChange={setNewAttachments}
                  onError={(message) => toast.error(message)}
                  disabled={saving}
                  label="补充截图"
                  description="保存后会追加到当前缺陷，支持继续选择或粘贴图片。"
                />
                <UiButton type="submit" disabled={saving} className="self-start min-w-[120px]">
                  保存变更
                </UiButton>
                  </CardContent>
                </Card>
              </div>

              <aside
                key={bug.id}
                className="flex flex-col gap-5"
                // 搜索框回车不能触发左侧正文表单提交。
                onKeyDown={event => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault(); }}
              >
                <Card>
                  <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
                    <SectionHeader eyebrow="Properties" title="工作项信息" />
                    <span role="status" data-testid="bug-meta-save-state" className={cn('flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground', autosave.state === 'error' && 'text-danger')}>
                      {autosave.state === 'saving' ? <><Spinner className="h-3.5 w-3.5" />保存中…</>
                        : autosave.state === 'error' ? '保存失败'
                          : autosave.state === 'saved' ? <><Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />已保存</>
                            : '修改后自动保存'}
                    </span>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    {autosave.error ? (
                      <Alert variant={autosave.error.kind === 'reloaded' ? 'default' : 'destructive'}>
                        <AlertTitle>{autosave.error.kind === 'reloaded' ? '修改尚未保存' : '工作项信息保存失败'}</AlertTitle>
                        <AlertDescription>{autosave.error.message}</AlertDescription>
                        <div className="mt-2 flex gap-2">
                          {autosave.error.kind === 'conflict' ? (
                            <UiButton type="button" size="sm" variant="outline" onClick={autosave.reload}>刷新</UiButton>
                          ) : (
                            <>
                              <UiButton type="button" size="sm" variant="outline" onClick={autosave.retry}>重试</UiButton>
                              <UiButton type="button" size="sm" variant="ghost" onClick={autosave.discard}>还原</UiButton>
                            </>
                          )}
                        </div>
                      </Alert>
                    ) : null}
                    <dl className="space-y-3 border-b border-border pb-4 text-sm">
                      <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">所属项目</dt><dd className="truncate text-right">{bug.project?.name ?? '未绑定项目'}</dd></div>
                      <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">所属工作区</dt><dd className="truncate text-right">{bug.workspace?.name ?? '未绑定工作区'}</dd></div>
                    </dl>
                    <div className="flex flex-col gap-2">
                      <label className="text-sm font-medium text-foreground">发布版本</label>
                      <PagedSelect
                        value={meta.versionId}
                        selectedLabel={bug.version?.id === meta.versionId ? bug.version.name : undefined}
                        label="发布版本"
                        placeholder="未挂版本"
                        allowClear
                        emptyLabel="未挂版本"
                        scopeKey={bug.projectId ?? bug.project?.id ?? ''}
                        loadPage={query => api.listProjectVersions(bug.projectId ?? bug.project?.id ?? '', query)}
                        onValueChange={value => autosave.update('versionId', value)}
                        disabled={!autosave.editable}
                      />
                    </div>
                    <div className="flex flex-col gap-2">
                      <label className="text-sm font-medium text-foreground">负责人</label>
                      <PagedSelect
                        value={meta.ownerUserId}
                        selectedLabel={bug.ownerUser?.id === meta.ownerUserId ? bug.ownerUser.displayName : undefined}
                        label="负责人"
                        placeholder="未指定负责人"
                        allowClear
                        emptyLabel="未指定负责人"
                        scopeKey={bug.workspaceId ?? bug.workspace?.id ?? ''}
                        loadPage={async query => {
                          const result = await api.getOrganizationMembers({ ...query, status: 'ACTIVE' });
                          return { ...result, items: result.items.map(member => ({ id: member.id, name: member.displayName ?? member.account ?? member.id })) };
                        }}
                        onValueChange={value => autosave.update('ownerUserId', value)}
                        disabled={!autosave.editable}
                      />
                    </div>
                    <BugVerifierField
                      value={meta.verifierUserId}
                      selected={getVerifier(bug)}
                      status={bug.status}
                      onChange={verifierUserId => autosave.update('verifierUserId', verifierUserId)}
                      disabled={!autosave.editable}
                    />
                    <div className="flex flex-col gap-2">
                      <label className="text-sm font-medium text-foreground">参与人</label>
                      <OrganizationMemberMultiSelect
                        value={meta.participantUserIds}
                        selectedMembers={(bug.members ?? []).filter(member => member.role === 'PARTICIPANT').map(member => ({ id: member.user.id, displayName: member.user.displayName }))}
                        onChange={autosave.holdParticipants}
                        onClose={autosave.commitParticipants}
                        disabled={!autosave.editable}
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
                      <div className="flex flex-col gap-2">
                        <label className="text-sm font-medium text-foreground">优先级</label>
                        <Select value={meta.priority} onValueChange={value => { if (value) autosave.update('priority', value); }} disabled={!autosave.editable}>
                          <SelectTrigger aria-label="优先级"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="LOW">{formatPriority('LOW')}</SelectItem>
                            <SelectItem value="MEDIUM">{formatPriority('MEDIUM')}</SelectItem>
                            <SelectItem value="HIGH">{formatPriority('HIGH')}</SelectItem>
                            <SelectItem value="URGENT">{formatPriority('URGENT')}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex flex-col gap-2">
                        <label className="text-sm font-medium text-foreground">严重级别</label>
                        <Select value={meta.severity || undefined} onValueChange={value => { if (value) autosave.update('severity', value); }} disabled={!autosave.editable}>
                          <SelectTrigger aria-label="严重级别"><SelectValue placeholder={formatSeverity(null)} /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="LOW">{formatSeverity('LOW')}</SelectItem>
                            <SelectItem value="MEDIUM">{formatSeverity('MEDIUM')}</SelectItem>
                            <SelectItem value="HIGH">{formatSeverity('HIGH')}</SelectItem>
                            <SelectItem value="CRITICAL">{formatSeverity('CRITICAL')}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">当前状态</span><Badge variant="secondary">{formatBugStatus(bug.status)}</Badge></div>
                    <div className="flex flex-col gap-2"><label className="text-sm font-medium text-foreground">标签</label><ProjectLabelSelect projectId={bug.projectId ?? bug.project?.id ?? ''} value={meta.labels} onChange={labels => autosave.update('labels', labels)} disabled={!autosave.editable} /></div>
                    <WorkItemAuditInfo item={bug} />
                  </CardContent>
                </Card>
              </aside>
            </div>
          </form>
        ) : (
          <Card><CardContent className="space-y-3 p-5"><p>缺陷详情加载失败。</p><UiButton variant="outline" onClick={() => void refresh()}>重新加载</UiButton></CardContent></Card>
        )}

        <Dialog open={Boolean(previewScreenshot)} onOpenChange={(open) => { if (!open) setPreviewScreenshot(null); }}>
          <DialogContent className="max-w-5xl">
            <DialogHeader>
              <DialogTitle>截图预览</DialogTitle>
              <DialogDescription>{previewScreenshot?.fileName ?? '缺陷截图'}</DialogDescription>
            </DialogHeader>
            {previewScreenshot && bug ? (
              <AuthenticatedImage
                src={getBugScreenshotUrl(bug.id, previewScreenshot.id)}
                alt={previewScreenshot.fileName}
                className="max-h-[75vh] w-full rounded-md border border-border bg-muted/20 object-contain"
              />
            ) : null}
          </DialogContent>
        </Dialog>

        {bug ? <Card>
          <CardHeader className="pb-4"><SectionHeader eyebrow="Collaboration" title="评论与附件" description="记录处理进展，并集中管理缺陷相关文件。" /></CardHeader>
          <CardContent className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.75fr)]">
            <div className="min-w-0 space-y-5">
                <div className="space-y-3">
                  {comments.length === 0 ? <p className="text-sm text-muted-foreground">还没有评论。</p> : comments.map(comment => {
                    const author = comment.createdByUser?.displayName ?? comment.createdByName;
                    const deleting = deletingCommentIds.includes(comment.id);
                    return (
                      <div key={comment.id} className="rounded-md border border-border bg-muted/30 p-3">
                        <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 text-xs text-muted-foreground">
                          <span className="min-w-0 break-words font-medium text-foreground">{author}</span>
                          <div className="ml-auto flex items-center gap-1">
                            <span>{new Date(comment.createdAt).toLocaleString()}</span>
                            {comment.canDelete ? <UiButton type="button" variant="ghost" size="sm" className="-my-2 -mr-2 px-2 text-xs" aria-label={`删除${author}的评论`} disabled={deleting} onClick={() => void deleteComment(comment)}>{deleting ? '删除中...' : '删除'}</UiButton> : null}
                          </div>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-sm leading-6">{comment.content}</p>
                      </div>
                    );
                  })}
                </div>
                <form className="space-y-2" onSubmit={(event) => void submitComment(event)}>
                  <Textarea value={commentDraft} onChange={event => setCommentDraft(event.target.value)} rows={3} placeholder="补充处理进展或验证结果" />
                  <UiButton type="submit" size="sm" disabled={commentSubmitting || !commentDraft.trim()}>{commentSubmitting ? '发送中...' : '发表评论'}</UiButton>
                </form>
            </div>
            <div className="space-y-2">
                  <div className="flex items-center justify-between"><span className="text-sm font-semibold">缺陷附件</span><label className="cursor-pointer text-sm text-primary hover:underline"><input type="file" className="hidden" disabled={attachmentUploading} onChange={(event) => void uploadAttachment(event)} />{attachmentUploading ? '上传中...' : '上传文件'}</label></div>
                  {attachments.length === 0 ? <p className="text-sm text-muted-foreground">还没有文件附件。</p> : attachments.map(attachment => <div key={attachment.id} className="flex items-center gap-2 rounded border border-border px-3 py-2 text-sm"><button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => void downloadAttachment(attachment)}>{attachment.fileName}</button><span className="shrink-0 text-xs text-muted-foreground">{Math.ceil(attachment.sizeBytes / 1024)} KB</span><UiButton type="button" variant="ghost" size="sm" onClick={() => void deleteAttachment(attachment)}>删除</UiButton></div>)}
            </div>
          </CardContent>
        </Card> : null}

        {bug ? <div className="grid items-start gap-5 lg:grid-cols-2">
          <ContextPanel
              eyebrow="Fix"
              title="修复上下文"
              description="查看由当前缺陷发起的修复工作流。"
            >
              <div className="space-y-4">
                <div className="rounded-lg border border-border bg-muted p-4">
                  <div className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    修复工作流
                  </div>
                  <div className="break-words text-sm font-medium text-foreground">
                    {bug?.fixWorkflowRun
                      ? `${formatBugStatus(bug.fixWorkflowRun.status)} · ${bug.fixWorkflowRun.id}`
                      : '尚未创建'}
                  </div>
                </div>
                {bug.fixWorkItem ? (
                  <div className="rounded-lg border border-border bg-muted p-4">
                    <div className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                      历史修复需求
                    </div>
                    <div className="break-words text-sm font-medium text-foreground">
                      {`${bug.fixWorkItem.displayCode ?? bug.fixWorkItem.id} · ${bug.fixWorkItem.title}`}
                    </div>
                  </div>
                ) : null}
              </div>
            </ContextPanel>

          <ContextPanel
              eyebrow="Source"
              title="来源上下文"
              description="回看当前缺陷对应的原始需求、分支以及 AI 审查结论。"
            >
              <div className="space-y-4">
                <div className="rounded-lg border border-border bg-muted p-4">
                  <div className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">来源需求</div>
                  <div className="break-words text-sm font-medium text-foreground">{bug?.workItem ? `${bug.workItem.displayCode ?? bug.workItem.id} · ${bug.workItem.title}` : '未关联工作项'}</div>
                </div>
                <div className="rounded-lg border border-border bg-muted p-4">
                  <div className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">来源分支</div>
                  <div className="break-all text-sm font-medium text-foreground">{bug?.branchName ?? '未记录分支'}</div>
                </div>
              {bug?.reviewFinding ? (
                <div className="rounded-lg border border-border bg-muted p-4">
                  <div className="mb-3 flex flex-wrap gap-2">
                    <Badge variant="default">{formatReviewFindingType(bug.reviewFinding.type)}</Badge>
                    <Badge variant="outline">{formatSeverity(bug.reviewFinding.severity)}</Badge>
                  </div>
                  <p className="break-words text-sm leading-6 text-muted-foreground">{bug.reviewFinding.description}</p>
                </div>
              ) : null}
              </div>
          </ContextPanel>
        </div> : null}
      </div>

      <Dialog open={fixModalOpen} onOpenChange={setFixModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>发起修复工作流</DialogTitle>
            <DialogDescription>
              将跳过构思、设计与技术方案阶段。仓库准备完成后停在待执行，可选择本地或云端执行。
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <label className="text-sm font-semibold text-foreground">AI 执行器</label>
              {onlineAi && !onlineAi.onlineAvailable ? <p role="status" className="text-sm text-muted-foreground">{LOCAL_ONLY_WORKFLOW_MESSAGE}</p> : <Select
                value={fixAiProvider ?? undefined}
                onValueChange={(value) => setFixAiProvider(value as 'codex' | 'cursor')}
                disabled={onlineAi !== null && !onlineAi.onlineAvailable}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(onlineAi?.providers.length ? onlineAi.providers : [
                    { id: 'codex' as const, label: 'Codex' },
                    { id: 'cursor' as const, label: 'Cursor CLI' },
                  ]).map((provider) => <SelectItem key={provider.id} value={provider.id}>{provider.label}</SelectItem>)}
                </SelectContent>
              </Select>}
            </div>
            <div className="flex flex-col gap-2">
              <label className="text-sm font-semibold text-foreground">目标仓库</label>
              <div className="flex flex-col gap-2">
                {availableRepositories.map((repository) => {
                  const checked = fixRepositoryIds.includes(repository.id);
                  return (
                    <label
                      key={repository.id}
                      className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setFixRepositoryIds((current) =>
                            checked
                              ? current.filter((id) => id !== repository.id)
                              : [...current, repository.id],
                          );
                        }}
                      />
                      <span>{repository.name}</span>
                    </label>
                  );
                })}
                {repositories.error ? <p role="alert">{repositories.error}</p> : null}
                <ListPagination {...repositories} label="修复仓库分页" />
              </div>
            </div>
            <UiButton
              disabled={fixSubmitting || fixRepositoryIds.length === 0}
              onClick={() => void handleStartFixWorkflow()}
            >
              {fixSubmitting ? '发起中...' : '确认启动'}
            </UiButton>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

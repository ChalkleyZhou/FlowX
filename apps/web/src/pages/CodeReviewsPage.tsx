import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { ListPagination } from '../components/ListPagination';
import { ResizableListColumnSettingsSlot, ResizableListTable, ResizableListTableCell, ResizableListTableHeaderRow, ResizableListWorkspace, type ResizableListColumn } from '../components/ResizableListTable';
import { PagedSelect } from '../components/PagedSelect';
import { useQualityPage } from './quality/use-quality-page';
import { useScopedProjectId } from '../project-scope-context';
import { EmptyState } from '../components/EmptyState';
import { ProjectRequiredState } from '../components/ProjectRequiredState';
import { MetricCard } from '../components/MetricCard';
import { PageHeader } from '../components/PageHeader';
import { SectionHeader } from '../components/SectionHeader';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Spinner } from '../components/ui/spinner';
import { useToast } from '../components/ui/toast';
import { formatBeijingDateTime } from '../utils/datetime';
import type { Project, ProjectFeed } from '../types';

const codeReviewColumns: ResizableListColumn[] = [
  { id: 'date', label: '日期', defaultWidth: 120, minWidth: 108 },
  { id: 'feed', label: '代码审查', defaultWidth: 180, minWidth: 120 },
  { id: 'status', label: '状态', defaultWidth: 120, minWidth: 96 },
  { id: 'units', label: '审查单元', defaultWidth: 100, minWidth: 88 },
  { id: 'generatedAt', label: '生成时间', defaultWidth: 180, minWidth: 140 },
  { id: 'sentAt', label: '发送时间', defaultWidth: 180, minWidth: 140 },
  { id: 'actions', label: '操作', defaultWidth: 120, minWidth: 108, sticky: true },
];

function today() {
  return new Date().toISOString().slice(0, 10);
}

export function CodeReviewsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
  const selectedProjectId = useScopedProjectId();
  const [projects, setProjects] = useState<Project[]>([]);
  const [feeds, setFeeds] = useState<ProjectFeed[]>([]);
  const [feedId, setFeedId] = useState('');
  const [date, setDate] = useState(today());
  const [generating, setGenerating] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();

  const selectedProject = projects.find((project) => project.id === selectedProjectId);

  const result = useQualityPage(`${selectedProjectId}:${page}`, () => api.listProjectDailyCodeReviews(selectedProjectId, { page, pageSize: 20 }), Boolean(selectedProjectId), nextPage => setSearchParams(current => { const next = new URLSearchParams(current); next.set('page', String(nextPage)); return next; }, { replace: true }));
  const { items: reviews, loading, total, summary = {} } = result;
  const refresh = (_projectId = selectedProjectId, options?: { silent?: boolean }) => result.refresh(options);

  useEffect(() => {
    if (!selectedProjectId) { setProjects([]); setFeeds([]); setFeedId(''); return; }
    let active = true;
    void Promise.all([api.getProject(selectedProjectId), api.listCodeReviewFeeds(selectedProjectId, { page: 1, pageSize: 1 })])
      .then(([project, feeds]) => { if (active) { setProjects([project]); setFeeds(feeds.items); setFeedId(feeds.items[0]?.id ?? ''); } })
      .catch(error => { if (active) toast.error(error instanceof Error ? error.message : '加载项目配置失败'); });
    return () => { active = false; };
  }, [selectedProjectId]);

  useEffect(() => {
    if (!selectedProjectId) {
      return;
    }
    const hasGenerating = reviews.some((review) => review.status === 'GENERATING');
    if (!hasGenerating) {
      return;
    }
    const timer = window.setInterval(() => {
      void refresh(selectedProjectId, { silent: true });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [selectedProjectId, reviews]);

  async function handleGenerate() {
    if (!selectedProjectId || !feedId) {
      toast.error(selectedProjectId ? '请先在项目设置中创建代码审查' : '请先选择项目');
      return;
    }
    setGenerating(true);
    try {
      const review = await api.generateCodeReviewFeed(feedId, {
        date,
        regenerate: true,
      });
      await refresh(selectedProjectId);
      toast.success(
        review.status === 'GENERATING'
          ? '每日代码审查已开始生成'
          : '每日代码审查已生成',
      );
      navigate(`/daily-code-reviews/${review.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '生成代码审查失败');
    } finally {
      setGenerating(false);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="代码审查"
        title="代码审查"
        description="按项目 review skill 驱动每日代码审查，查看历史记录并跟踪发送状态。"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link to="/settings/delivery-targets">投递目标</Link>
            </Button>
          </div>
        }
      />

      <div className="grid gap-5 md:grid-cols-2">
        <MetricCard label="代码审查" value={selectedProjectId ? total : 0} />
        <MetricCard label="已发送" value={selectedProjectId ? summary.sentCount ?? 0 : 0} />
      </div>

      <Card className="rounded-md border border-border bg-card">
        <CardHeader className="pb-4">
          <SectionHeader eyebrow="Generate" title="生成代码审查" />
        </CardHeader>
        <CardContent className="p-5 pt-0">
          <div className="rounded-md border border-border bg-muted/70 p-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex min-w-[220px] flex-1 flex-col gap-1.5 sm:max-w-xs">
                <span className="text-xs font-medium text-muted-foreground">项目</span>
                <p className="flex h-10 items-center text-sm font-medium">{selectedProject?.name ?? '未选择项目'}</p>
              </div>
              <div className="flex w-full flex-col gap-1.5 sm:w-[180px]">
                <label className="text-xs font-medium text-muted-foreground">代码审查</label>
                <PagedSelect value={feedId} onValueChange={setFeedId} disabled={!selectedProjectId}
                  selectedLabel={feeds.find(feed => feed.id === feedId)?.name} placeholder="选择代码审查"
                  loadPage={query => api.listCodeReviewFeeds(selectedProjectId, query)} />
              </div>
              <div className="flex w-full flex-col gap-1.5 sm:w-[168px]">
                <label className="text-xs font-medium text-muted-foreground">日期</label>
                <Input
                  type="date"
                  className="w-full"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="hidden text-xs font-medium text-muted-foreground sm:invisible sm:block" aria-hidden>
                  操作
                </span>
                <Button
                  className="h-10 w-full sm:w-auto"
                  onClick={handleGenerate}
                  disabled={!selectedProjectId || !feedId || generating}
                >
                  {generating ? '生成中...' : '生成代码审查'}
                </Button>
              </div>
            </div>
            {selectedProject ? (
              <p className="mt-3 text-sm text-muted-foreground">
                工作区：<span className="font-medium text-foreground">{selectedProject.workspace.name}</span>
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <ResizableListWorkspace>
      <Card className="rounded-md border border-border bg-card">
        <CardHeader className="pb-4">
          <SectionHeader eyebrow="History" title="代码审查历史" extra={<ResizableListColumnSettingsSlot />} />
        </CardHeader>
        <CardContent className="p-5 pt-0">
          {!selectedProjectId ? (
            <ProjectRequiredState />
          ) : loading ? (
            <div className="flex min-h-40 items-center justify-center">
              <Spinner className="h-7 w-7" />
            </div>
          ) : reviews.length > 0 ? (
            <div className="overflow-x-auto rounded-md border border-border">
              <ResizableListTable storageKey="code-reviews" columns={codeReviewColumns}>
                <ResizableListTableHeaderRow />
                <tbody>
                  {reviews.map((review) => (
                    <tr key={review.id} className="border-t border-border">
                      <ResizableListTableCell columnId="date">{review.date.slice(0, 10)}</ResizableListTableCell>
                      <ResizableListTableCell columnId="feed">{review.feed?.name ?? '未命名'}</ResizableListTableCell>
                      <ResizableListTableCell columnId="status"><Badge variant="secondary">{review.status}</Badge></ResizableListTableCell>
                      <ResizableListTableCell columnId="units">{review.unitsJson?.length ?? 0}</ResizableListTableCell>
                      <ResizableListTableCell columnId="generatedAt">{formatBeijingDateTime(review.generatedAt)}</ResizableListTableCell>
                      <ResizableListTableCell columnId="sentAt">
                        {review.sentAt ? formatBeijingDateTime(review.sentAt) : '未发送'}
                      </ResizableListTableCell>
                      <ResizableListTableCell columnId="actions">
                        <Button variant="outline" size="sm" asChild>
                          <Link to={`/daily-code-reviews/${review.id}`}>查看详情</Link>
                        </Button>
                      </ResizableListTableCell>
                    </tr>
                  ))}
                </tbody>
              </ResizableListTable>
            </div>
          ) : (
            <EmptyState
              title="暂无代码审查"
              description="在项目设置中创建代码审查并勾选仓库后，选择这一份再生成。"
            />
          )}
          {result.error ? <p role="alert">{result.error}<Button variant="outline" onClick={() => void result.refresh()}>重试</Button></p> : null}
          <ListPagination page={page} total={total} pageSize={20} loading={result.refreshing} onPageChange={nextPage => { const next = new URLSearchParams(searchParams); next.set('page', String(nextPage)); setSearchParams(next); }} />
        </CardContent>
      </Card>
      </ResizableListWorkspace>
    </>
  );
}

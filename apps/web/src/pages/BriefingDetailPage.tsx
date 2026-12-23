import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useListPage } from '../hooks/use-list-page';
import { ListPagination } from '../components/ListPagination';
import { ResizableListColumnSettingsSlot, ResizableListTable, ResizableListTableCell, ResizableListTableHeaderRow, ResizableListWorkspace, type ResizableListColumn } from '../components/ResizableListTable';
import { api } from '../api';
import { withCurrentProject } from '../project-scope';
import { useAdoptProject, useProjectScopeOptional } from '../project-scope-context';
import { BriefingMarkdownView } from '../components/BriefingMarkdownView';
import { PageHeader } from '../components/PageHeader';
import { SectionHeader } from '../components/SectionHeader';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { Spinner } from '../components/ui/spinner';
import { useToast } from '../components/ui/toast';
import { formatBeijingDateTime } from '../utils/datetime';
import type { Briefing } from '../types';

const deliveryLogColumns: ResizableListColumn[] = [
  { id: 'target', label: '目标', defaultWidth: 180, minWidth: 120 },
  { id: 'channel', label: '渠道', defaultWidth: 140, minWidth: 96 },
  { id: 'status', label: '状态', defaultWidth: 120, minWidth: 96 },
  { id: 'sentAt', label: '投递时间', defaultWidth: 180, minWidth: 140 },
  { id: 'error', label: '错误', defaultWidth: 240, minWidth: 120 },
];

export function BriefingDetailPage() {
  const { briefingId } = useParams();
  const logPage = useListPage(query => api.getBriefingDeliveryLogs(briefingId!,query), {q:briefingId}, {enabled:Boolean(briefingId),pageKey:'deliveryPage'});
  const scope = useProjectScopeOptional();
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  useAdoptProject(briefing?.projectId);
  const briefingListHref = withCurrentProject('/briefings', briefing?.projectId ?? scope?.projectId ?? null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const toast = useToast();

  async function refresh(options?: { silent?: boolean }) {
    if (!briefingId) {
      return;
    }
    if (!options?.silent) {
      setLoading(true);
    }
    try {
      setBriefing(await api.getBriefing(briefingId));
    } catch (error) {
      if (!options?.silent) {
        toast.error(error instanceof Error ? error.message : '加载简报失败');
      }
    } finally {
      if (!options?.silent) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    void refresh();
  }, [briefingId]);

  useEffect(() => {
    if (briefing?.status !== 'GENERATING') {
      return;
    }
    const timer = window.setInterval(() => {
      void refresh({ silent: true });
    }, 3000);
    return () => window.clearInterval(timer);
  }, [briefing?.status, briefingId]);

  async function resend() {
    if (!briefingId) {
      return;
    }
    setSending(true);
    try {
      await api.sendBriefing(briefingId);
      await refresh();
      logPage.refresh();
      toast.success('简报已重新发送');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '重新发送失败');
    } finally {
      setSending(false);
    }
  }

  if (loading && !briefing) {
    return (
      <div className="flex min-h-40 items-center justify-center">
        <Spinner className="h-7 w-7" />
      </div>
    );
  }

  if (!briefing) {
    return <p className="text-sm text-muted-foreground">简报不存在或无法加载。</p>;
  }

  const logs = logPage.items;
  const isGenerating = briefing.status === 'GENERATING';

  return (
    <>
      <PageHeader
        eyebrow="Briefing"
        title="简报详情"
        description={`${briefing.date.slice(0, 10)} · ${briefing.eventCount} 个事件`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button onClick={resend} disabled={sending || isGenerating}>
              {sending ? '发送中...' : '重新发送'}
            </Button>
            <Button variant="outline" asChild>
              <Link to={briefingListHref}>返回简报列表</Link>
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2">
        <Badge variant="secondary">{briefing.status}</Badge>
        <Badge variant="outline">事件 {briefing.eventCount}</Badge>
        <Badge variant={briefing.sentAt ? 'default' : 'outline'}>
          {briefing.sentAt ? '已发送' : '未发送'}
        </Badge>
      </div>

      <Card className="rounded-md border border-border bg-card">
        <CardContent className="grid gap-2 p-5 text-sm sm:grid-cols-2">
          <div>
            <span className="text-muted-foreground">生成时间（北京时间）</span>
            <p className="font-medium text-foreground">{formatBeijingDateTime(briefing.generatedAt)}</p>
          </div>
          <div>
            <span className="text-muted-foreground">发送时间（北京时间）</span>
            <p className="font-medium text-foreground">{formatBeijingDateTime(briefing.sentAt)}</p>
          </div>
          {briefing.errorMessage ? (
            <div className="sm:col-span-2">
              <span className="text-muted-foreground">最近错误</span>
              <p className="font-medium text-destructive">{briefing.errorMessage}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card className="rounded-md border border-border bg-card">
        <CardHeader className="pb-4">
          <SectionHeader eyebrow="Content" title="简报内容" />
        </CardHeader>
        <CardContent className="p-5 pt-0">
          <BriefingMarkdownView markdown={briefing.markdownContent} />
        </CardContent>
      </Card>

      <ResizableListWorkspace>
      <Card className="rounded-md border border-border bg-card">
        <CardHeader className="pb-4">
          <SectionHeader eyebrow="Delivery" title="投递记录" extra={<ResizableListColumnSettingsSlot />} />
        </CardHeader>
        <CardContent className="p-5 pt-0">
          {logs.length > 0 ? (
            <div className="overflow-x-auto rounded-md border border-border">
              <ResizableListTable storageKey="briefing-delivery-logs" columns={deliveryLogColumns}>
                <ResizableListTableHeaderRow />
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id} className="border-t border-border">
                      <ResizableListTableCell columnId="target">{log.deliveryTarget?.name ?? log.deliveryTargetId}</ResizableListTableCell>
                      <ResizableListTableCell columnId="channel">{log.channel}</ResizableListTableCell>
                      <ResizableListTableCell columnId="status"><Badge variant="secondary">{log.status}</Badge></ResizableListTableCell>
                      <ResizableListTableCell columnId="sentAt">{formatBeijingDateTime(log.sentAt ?? log.createdAt)}</ResizableListTableCell>
                      <ResizableListTableCell columnId="error" className="text-muted-foreground">{log.errorMessage ?? '-'}</ResizableListTableCell>
                    </tr>
                  ))}
                </tbody>
              </ResizableListTable>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">暂无投递记录。</p>
          )}
          {logPage.error ? <p role="alert">{logPage.error}</p> : null}
          <ListPagination {...logPage} label="投递记录分页" />
        </CardContent>
      </Card>
      </ResizableListWorkspace>
    </>
  );
}

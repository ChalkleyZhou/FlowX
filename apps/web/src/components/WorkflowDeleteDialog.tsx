import { useEffect, useState } from 'react';
import { api } from '../api';
import type { WorkflowDeletionPreview } from '../types';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Spinner } from './ui/spinner';
import { useToast } from './ui/toast';

const stageLabels: Record<string, string> = {
  REQUIREMENT_INTAKE: '需求录入',
  REPOSITORY_GROUNDING: '仓库 Grounding',
  BRAINSTORM: '产品构思',
  DESIGN: '设计方案',
  SPEC_PLAN: 'Spec & Plan',
  EXECUTION: '开发执行',
  AI_REVIEW: 'AI 审查',
  HUMAN_REVIEW: '人工评审',
};

const kindLabels: Record<WorkflowDeletionPreview['activeTasks'][number]['kind'], string> = {
  LOCAL: '本地任务',
  CLOUD: '云端任务',
  CODE_DELIVERY: '分支交付',
};

type WorkflowDeleteDialogProps = {
  workflow: { id: string; title: string } | null;
  onClose: () => void;
  onDeleted: (workflowRunId: string) => void;
};

export function WorkflowDeleteDialog({ workflow, onClose, onDeleted }: WorkflowDeleteDialogProps) {
  const workflowRunId = workflow?.id ?? null;
  const [preview, setPreview] = useState<WorkflowDeletionPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const toast = useToast();

  useEffect(() => {
    setPreview(null);
    setConfirmed(false);
    setError('');
    if (!workflowRunId) return;
    let cancelled = false;
    api.getWorkflowDeletionPreview(workflowRunId)
      .then((result) => { if (!cancelled) setPreview(result); })
      .catch((cause: unknown) => { if (!cancelled) setError(cause instanceof Error ? cause.message : '读取工作流状态失败'); });
    return () => { cancelled = true; };
  }, [workflowRunId, reloadKey]);

  const current = preview?.workflowRunId === workflowRunId ? preview : null;
  const terminating = current?.requiresTermination ?? false;
  const hasLocal = current?.activeTasks.some((task) => task.kind === 'LOCAL') ?? false;
  const hasCloud = current?.activeTasks.some((task) => task.kind === 'CLOUD') ?? false;
  const canSubmit = Boolean(current?.canDelete) && !deleting && (!terminating || confirmed);

  async function remove() {
    if (!workflowRunId || !canSubmit) return;
    setDeleting(true);
    setError('');
    try {
      await api.deleteWorkflowRun(workflowRunId, { terminate: terminating });
      toast.success('工作流已删除');
      onClose();
      onDeleted(workflowRunId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除工作流失败');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Dialog open={Boolean(workflow)} onOpenChange={(open) => { if (!open && !deleting) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{terminating ? '终止并删除工作流' : '删除工作流'}“{workflow?.title}”？</DialogTitle>
          <DialogDescription>删除后将清空这条工作流的阶段记录、审查结果、执行会话、证据和工作副本，且不可恢复。</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          {!current && !error ? <div className="flex items-center gap-2 text-muted-foreground"><Spinner className="h-4 w-4" />正在检查执行中的任务…</div> : null}
          {current && terminating ? (
            <>
              <p className="font-medium text-foreground">以下任务仍在执行中：</p>
              <ul className="max-h-48 space-y-2 overflow-y-auto">
                {current.activeTasks.map((task, index) => (
                  <li key={`${task.stage}-${index}`} className="rounded-md border border-border p-3">
                    <p className="font-medium text-foreground">{stageLabels[task.stage] ?? task.stage} · {kindLabels[task.kind]}</p>
                    <p className="text-muted-foreground">执行人：{task.executor ?? '未记录'}</p>
                    {task.description ? <p className="break-words text-muted-foreground">{task.description}</p> : null}
                  </li>
                ))}
              </ul>
              {current.resetExecutionItemCount > 0 ? <p className="text-muted-foreground">{current.resetExecutionItemCount} 个未完成的执行项将重置为待领取。</p> : null}
              {hasLocal ? <p className="text-warning">平台无法远程关闭 IDE，请先在执行设备上停止任务。删除后这些任务无法再回传。</p> : null}
              {hasCloud ? <p className="text-warning">已开始的云端调用会在后台结束后丢弃结果。</p> : null}
              {current.canDelete ? (
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} disabled={deleting} />
                  我确认终止以上任务并删除工作流
                </label>
              ) : null}
            </>
          ) : null}
          {current?.blockedReason ? <p role="alert" className="text-destructive">{current.blockedReason}</p> : null}
          {error ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
              <span>{error}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>重新检查</Button>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={deleting} onClick={onClose}>取消</Button>
          <Button type="button" variant="destructive" disabled={!canSubmit} onClick={() => void remove()}>
            {deleting ? '删除中…' : terminating ? '终止并删除' : '确认删除'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

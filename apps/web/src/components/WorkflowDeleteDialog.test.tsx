// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { WorkflowDeletionPreview } from '../types';
import { WorkflowDeleteDialog } from './WorkflowDeleteDialog';

vi.mock('../api', () => ({ api: { getWorkflowDeletionPreview: vi.fn(), deleteWorkflowRun: vi.fn() } }));
vi.mock('./ui/toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

const running: WorkflowDeletionPreview = {
  workflowRunId: 'run-1', requiresTermination: true, canDelete: true, blockedReason: null, resetExecutionItemCount: 1,
  activeTasks: [{ stage: 'EXECUTION', kind: 'LOCAL', executor: '张三', description: '等待本地开发完成' }],
};

describe('WorkflowDeleteDialog', () => {
  let root: Root;
  const onClose = vi.fn();
  const onDeleted = vi.fn();
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.clearAllMocks(); });

  async function render(preview: WorkflowDeletionPreview | Error) {
    if (preview instanceof Error) vi.mocked(api.getWorkflowDeletionPreview).mockRejectedValueOnce(preview);
    else vi.mocked(api.getWorkflowDeletionPreview).mockResolvedValue(preview);
    await act(async () => root.render(<WorkflowDeleteDialog workflow={{ id: 'run-1', title: '登录' }} onClose={onClose} onDeleted={onDeleted} />));
  }
  const button = (label: string) => Array.from(document.querySelectorAll('button')).find((item) => item.textContent === label)!;

  it('展示执行人，确认后终止并删除', async () => {
    vi.mocked(api.deleteWorkflowRun).mockResolvedValue({ success: true });
    await render(running);
    expect(document.body.textContent).toContain('执行人：张三');
    expect(document.body.textContent).toContain('1 个未完成的执行项');
    expect(button('终止并删除').disabled).toBe(true);
    await act(async () => document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    await act(async () => button('终止并删除').click());
    expect(api.deleteWorkflowRun).toHaveBeenCalledWith('run-1', { terminate: true });
    expect(onDeleted).toHaveBeenCalledWith('run-1');
  });

  it('无权限时显示原因并禁用删除', async () => {
    await render({ ...running, canDelete: false, blockedReason: '仅管理员可以删除' });
    expect(document.body.textContent).toContain('仅管理员可以删除');
    expect(document.querySelector('input[type="checkbox"]')).toBeNull();
    expect(button('终止并删除').disabled).toBe(true);
  });

  it('检查失败后可以重新检查', async () => {
    await render(new Error('网络错误'));
    expect(document.body.textContent).toContain('网络错误');
    vi.mocked(api.getWorkflowDeletionPreview).mockResolvedValue({ ...running, requiresTermination: false, activeTasks: [] });
    await act(async () => button('重新检查').click());
    expect(button('确认删除').disabled).toBe(false);
  });
});

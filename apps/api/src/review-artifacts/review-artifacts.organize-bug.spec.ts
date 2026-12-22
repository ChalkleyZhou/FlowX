import { describe, expect, it, vi } from 'vitest';
import { ReviewArtifactsService } from './review-artifacts.service';

describe('ReviewArtifactsService.organizeBug', () => {
  it('读取最新缺陷后把测试专家结果写回结构化字段，并保留原始描述', async () => {
    const service = new ReviewArtifactsService({} as never, {} as never);
    const bug = {
      id: 'bug-1',
      title: '原始标题',
      description: '设备：眼镜\n点击导出后页面空白',
      updatedAt: new Date('2026-12-22T00:00:00.000Z'),
      workspace: { organizationId: 'org-1' },
    };
    const draft = {
      title: '导出后页面空白',
      description: '导出功能出现空白页',
      expectedBehavior: '开始下载文件',
      actualBehavior: '页面空白',
      reproductionSteps: ['点击导出'],
      severity: 'HIGH' as const,
      priority: 'HIGH' as const,
      reasoning: '从原始描述提取',
    };
    vi.spyOn(service, 'getBug').mockResolvedValue(bug as never);
    vi.spyOn(service, 'assistBug').mockResolvedValue(draft);
    const updateBug = vi.spyOn(service, 'updateBug').mockResolvedValue({
      ...bug,
      title: draft.title,
      expectedBehavior: draft.expectedBehavior,
      actualBehavior: draft.actualBehavior,
      reproductionSteps: draft.reproductionSteps,
      severity: draft.severity,
      priority: draft.priority,
    } as never);

    const result = await service.organizeBug('bug-1', { description: bug.description }, 'org-1', 'user-1', '测试员');

    expect(updateBug).toHaveBeenCalledWith('bug-1', {
      updatedAt: bug.updatedAt.toISOString(),
      title: draft.title,
      expectedBehavior: draft.expectedBehavior,
      actualBehavior: draft.actualBehavior,
      reproductionSteps: draft.reproductionSteps,
      severity: draft.severity,
      priority: draft.priority,
    });
    expect(result).toMatchObject({ status: 'SUCCEEDED', draft, bug: { description: bug.description } });
  });

  it('把测试专家返回的别名归一化为平台枚举', async () => {
    const service = new ReviewArtifactsService({} as never, {} as never);
    const bug = { id: 'bug-2', title: '原始', description: '失败', updatedAt: new Date(), workspace: { organizationId: 'org-1' } };
    vi.spyOn(service, 'getBug').mockResolvedValue(bug as never);
    vi.spyOn(service, 'assistBug').mockResolvedValue({
      title: '失败', description: '失败', expectedBehavior: '', actualBehavior: '失败', reproductionSteps: [],
      severity: 'P0', priority: 'P1', reasoning: '',
    } as never);
    const updateBug = vi.spyOn(service, 'updateBug').mockResolvedValue(bug as never);

    await service.organizeBug('bug-2', { description: '失败' }, 'org-1', 'user-1', '测试员');

    expect(updateBug).toHaveBeenCalledWith('bug-2', expect.objectContaining({ severity: 'CRITICAL', priority: 'HIGH' }));
  });
});

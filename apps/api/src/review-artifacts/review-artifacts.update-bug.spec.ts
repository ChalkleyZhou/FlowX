import { describe, expect, it, vi } from 'vitest';
import { ReviewArtifactsService } from './review-artifacts.service';

describe('ReviewArtifactsService.updateBug', () => {
  it('连续保存同一缺陷时沿用服务端返回的更新时间，不会误报并发冲突', async () => {
    const firstUpdatedAt = new Date('2026-12-28T09:00:00.000Z');
    const secondUpdatedAt = new Date('2026-12-28T09:00:01.000Z');
    const initial = {
      id: 'bug-1', kind: 'BUG', title: '原始标题', description: '原始描述',
      projectId: 'project-1', ownerUserId: null, status: 'OPEN', screenshots: null,
      updatedAt: firstUpdatedAt, members: [], labels: [],
      workspace: { organizationId: 'org-1' },
      project: { workspace: { organizationId: 'org-1' } },
    };
    const afterFirstSave = { ...initial, title: '第一次保存', updatedAt: secondUpdatedAt };
    const afterSecondSave = { ...afterFirstSave, title: '第二次保存', updatedAt: new Date('2026-12-28T09:00:02.000Z') };
    const prisma = {
      projectVersion: { findFirst: vi.fn() },
      workItem: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn()
          .mockResolvedValueOnce(afterFirstSave)
          .mockResolvedValueOnce(afterSecondSave),
      },
      $transaction: async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma),
    };
    const service = new ReviewArtifactsService(prisma as never, {} as never);
    vi.spyOn(service, 'getBug')
      .mockResolvedValueOnce(initial as never)
      .mockResolvedValueOnce(afterFirstSave as never);

    const first = await service.updateBug('bug-1', { title: '第一次保存', updatedAt: firstUpdatedAt.toISOString() });
    const second = await service.updateBug('bug-1', { title: '第二次保存', updatedAt: first.updatedAt.toISOString() });

    expect(second).toEqual(expect.objectContaining({ title: '第二次保存', updatedAt: afterSecondSave.updatedAt }));
    expect(prisma.workItem.updateMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { id: 'bug-1', kind: 'BUG', updatedAt: secondUpdatedAt },
      data: expect.objectContaining({ title: '第二次保存', updatedAt: expect.any(Date) }),
    }));
  });
});

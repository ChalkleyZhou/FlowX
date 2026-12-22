import { describe, expect, it, vi } from 'vitest';
import { ReviewArtifactsService } from './review-artifacts.service';

describe('ReviewArtifactsService bug change notifications', () => {
  it('缺陷负责人变更时复用工作项通知服务通知新负责人', async () => {
    const existing = {
      id: 'bug-1', displayCode: 'BUG-001', title: '导出失败', status: 'OPEN',
      ownerUserId: 'user-1', ownerUser: { id: 'user-1', displayName: '张三' },
      projectId: 'project-1', workspaceId: 'workspace-1',
      project: { name: 'FlowX', workspace: { organizationId: 'org-1', organization: { providerOrganizationId: 'corp-1' } } },
      workspace: { id: 'workspace-1', organizationId: 'org-1' }, screenshots: null, labels: [],
    };
    const updated = { ...existing, ownerUserId: 'user-2', ownerUser: { id: 'user-2', displayName: '李四' } };
    const prisma = {
      projectVersion: { findFirst: vi.fn().mockResolvedValue({ id: 'version-1' }) },
      userOrganization: { findFirst: vi.fn().mockResolvedValue({ id: 'membership-1' }) },
      workItem: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn().mockResolvedValue(updated),
      },
      $transaction: async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma),
    };
    const notifications = { sendWorkItemChangeMarkdown: vi.fn().mockResolvedValue(undefined) };
    const service = new ReviewArtifactsService(prisma as never, {} as never, undefined, undefined, undefined, notifications as never);
    vi.spyOn(service, 'getBug').mockResolvedValue(existing as never);

    await service.updateBug('bug-1', { ownerUserId: 'user-2' }, { displayName: '产品甲' });
    await Promise.resolve();

    expect(notifications.sendWorkItemChangeMarkdown).toHaveBeenCalledWith(expect.objectContaining({
      recipient: expect.objectContaining({ flowxUserId: 'user-2', displayName: '李四', providerOrganizationId: 'corp-1' }),
      ownerChange: { from: '张三', to: '李四' },
    }));
  });
});

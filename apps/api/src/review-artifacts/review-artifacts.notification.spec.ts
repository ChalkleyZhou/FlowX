import { describe, expect, it, vi } from 'vitest';
import { WorkItemChangeNotificationService } from '../notifications/work-item-change-notification.service';
import { ReviewArtifactsController } from './review-artifacts.controller';
import { ReviewArtifactsService } from './review-artifacts.service';

describe('ReviewArtifactsService bug change notifications', () => {
  it.each(['FIXED', 'WONT_FIX', 'CLOSED', 'VERIFIED'])('快速切换到 %s 按状态通知验证者，重复提交和冲突不重复发送', async status => {
    const bug = {
      id: 'bug-1', title: '导出失败', kind: 'BUG', status: 'FIXING', resolution: '处理结论',
      project: { name: 'FlowX', workspace: { organization: { providerOrganizationId: 'corp-1' } } },
      members: [{ role: 'VERIFIER', user: { id: 'qa-1', displayName: '验证甲' } }],
    };
    const updated = { ...bug, status };
    const prisma = {
      project: { findMany: vi.fn().mockResolvedValue([]) },
      workItem: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      $transaction: async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma),
    };
    const sendWorkItemChangeMarkdown = vi.fn();
    const notifications = new WorkItemChangeNotificationService({ sendWorkItemChangeMarkdown } as never);
    const service = new ReviewArtifactsService(prisma as never, {} as never, undefined, undefined, undefined, notifications);
    vi.spyOn(service, 'getBug').mockResolvedValueOnce(bug as never).mockResolvedValue(updated as never);
    const actor = { id: 'dev-1', displayName: '开发甲' };
    const controller = new ReviewArtifactsController(service);
    await controller.updateBugStatus(bug.id, { status }, { authSession: { user: actor } });
    await service.updateBugStatus(bug.id, { status }, actor);
    prisma.workItem.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.updateBugStatus(bug.id, { status, updatedAt: '2026-12-25T00:00:00Z' }, actor)).rejects.toMatchObject({ status: 409 });
    expect(sendWorkItemChangeMarkdown).toHaveBeenCalledTimes(status === 'VERIFIED' ? 0 : 1);
    if (status !== 'VERIFIED') {
      expect(sendWorkItemChangeMarkdown).toHaveBeenCalledWith(expect.objectContaining({
        recipient: expect.objectContaining({ flowxUserId: 'qa-1' }),
        actorName: '开发甲', statusChange: { from: 'FIXING', to: status },
        verification: { status, resolution: '处理结论' },
      }));
    }
  });

  it('完整编辑仅通知当前验证者，验证者本人关闭时跳过', async () => {
    const verifier = { id: 'qa-1', displayName: '验证甲' };
    const bug = {
      id: 'bug-1', title: '导出失败', kind: 'BUG', status: 'FIXING', screenshots: null,
      workspace: { organizationId: 'org-1' },
      project: { name: 'FlowX', workspace: { organization: { providerOrganizationId: 'corp-1' } } },
      members: [{ role: 'VERIFIER', user: verifier }],
    };
    const fixed = { ...bug, status: 'FIXED', resolution: '修复导出' };
    const prisma = {
      project: { findMany: vi.fn().mockResolvedValue([]) },
      workItem: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValueOnce(fixed).mockResolvedValue({ ...fixed, status: 'CLOSED' }),
        update: vi.fn(),
      },
      $transaction: async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma),
    };
    const sendWorkItemChangeMarkdown = vi.fn();
    const notifications = new WorkItemChangeNotificationService({ sendWorkItemChangeMarkdown } as never);
    const service = new ReviewArtifactsService(prisma as never, {} as never, undefined, undefined, undefined, notifications);
    vi.spyOn(service, 'getBug').mockResolvedValueOnce(bug as never).mockResolvedValue(fixed as never);
    const controller = new ReviewArtifactsController(service);
    await controller.updateBug(bug.id, { status: 'FIXED', resolution: fixed.resolution }, { authSession: { user: verifier } });
    await controller.updateBug(bug.id, { status: 'CLOSED' }, { authSession: { user: verifier } });
    expect(sendWorkItemChangeMarkdown).toHaveBeenCalledTimes(1);
    expect(sendWorkItemChangeMarkdown).toHaveBeenCalledWith(expect.objectContaining({
      verification: { status: 'FIXED', resolution: fixed.resolution },
    }));
  });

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
      project: { findMany: vi.fn().mockResolvedValue([]) },
      projectVersion: { findFirst: vi.fn().mockResolvedValue({ id: 'version-1' }) },
      userOrganization: { findFirst: vi.fn().mockResolvedValue({ id: 'membership-1' }) },
      workItem: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(updated),
        update: vi.fn(),
      },
      $transaction: async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma),
    };
    const notifications = { schedule: vi.fn() };
    const service = new ReviewArtifactsService(prisma as never, {} as never, undefined, undefined, undefined, notifications as never);
    vi.spyOn(service, 'getBug').mockResolvedValue(existing as never);

    await service.updateBug('bug-1', { ownerUserId: 'user-2' }, { displayName: '产品甲' });
    await Promise.resolve();

    expect(notifications.schedule).toHaveBeenCalledWith(existing, updated, { ownerChanged: true, statusChanged: false }, '产品甲', undefined);
  });
});

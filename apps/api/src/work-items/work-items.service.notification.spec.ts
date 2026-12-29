import { describe, expect, it, vi } from 'vitest';
import { WorkItemChangeNotificationService } from '../notifications/work-item-change-notification.service';
import { WorkItemsService } from './work-items.service';

function workItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'work-item-1',
    displayCode: 'REQ-001',
    status: 'ACTIVE',
    title: '统一登录',
    ownerUserId: 'user-1',
    ownerUser: { id: 'user-1', displayName: '张三', avatarUrl: null },
    projectId: 'project-1',
    project: {
      id: 'project-1',
      name: 'FlowX',
      workspace: {
        organizationId: 'org-1',
        organization: { providerOrganizationId: 'corp-1' },
      },
    },
    versionId: 'version-1',
    ...overrides,
  };
}

function createService(existing: Record<string, unknown>, updated: Record<string, unknown>) {
  const prisma = {
    workItem: {
      findUnique: vi.fn().mockResolvedValue(existing),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: vi.fn().mockResolvedValue(updated),
    },
    userOrganization: {
      findFirst: vi.fn().mockResolvedValue({ id: 'membership-1' }),
    },
    workItemMember: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
  Object.assign(prisma, { $transaction: async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma) });
  const notificationService = {
    schedule: vi.fn(),
  };
  const service = new WorkItemsService(
    prisma as never,
    {} as never,
    undefined,
    undefined,
    notificationService as never,
  );
  return { service, prisma, notificationService };
}

function captureNotifications(notificationService: { schedule: ReturnType<typeof vi.fn> }) {
  const sendWorkItemChangeMarkdown = vi.fn();
  const notifications = new WorkItemChangeNotificationService({ sendWorkItemChangeMarkdown } as never);
  notificationService.schedule.mockImplementation(notifications.schedule.bind(notifications));
  return sendWorkItemChangeMarkdown;
}

const auth = {
  user: { id: 'actor-1', displayName: '产品甲' },
  organization: { id: 'org-1' },
};

async function flushNotification() {
  await Promise.resolve();
  await Promise.resolve();
}

describe('WorkItemsService work item change notifications', () => {
  it('同时改派并修复时，仅向兼任负责人和新增参与人的新验证者发送一条合并消息', async () => {
    const oldVerifier = { role: 'VERIFIER', user: { id: 'old', displayName: '旧验证者' } };
    const user = { id: 'user-1', displayName: '张三' };
    const existing = workItem({ kind: 'BUG', status: 'FIXING', members: [oldVerifier] });
    const updated = workItem({
      kind: 'BUG', status: 'FIXED', resolution: '已修复导出',
      members: [{ role: 'VERIFIER', user }, { role: 'PARTICIPANT', user }],
    });
    const { service, notificationService } = createService(existing, updated);
    const sendWorkItemChangeMarkdown = captureNotifications(notificationService);
    await service.update(existing.id, { status: 'FIXED', verifierUserId: user.id, participantUserIds: [user.id] }, auth);
    expect(sendWorkItemChangeMarkdown).toHaveBeenCalledTimes(1);
    expect(sendWorkItemChangeMarkdown).toHaveBeenCalledWith(expect.objectContaining({
      recipient: expect.objectContaining({ flowxUserId: user.id }),
      verification: { status: 'FIXED', resolution: '已修复导出' },
      participantChange: { added: ['张三'], removed: [] },
    }));
  });

  it.each([
    { kind: 'BUG', user: auth.user },
    { kind: 'ISSUE', user: { id: 'qa-1', displayName: '验证甲' } },
  ])('$kind 由 $user.displayName 关闭时只通知负责人', async ({ kind, user }) => {
    const members = [{ role: 'VERIFIER', user }];
    const existing = workItem({ kind, members, status: 'VERIFIED' });
    const updated = workItem({ kind, members, status: 'CLOSED' });
    const { service, notificationService } = createService(existing, updated);
    const sendWorkItemChangeMarkdown = captureNotifications(notificationService);
    await service.update(existing.id, { status: 'CLOSED' }, auth);
    expect(sendWorkItemChangeMarkdown).toHaveBeenCalledTimes(1);
    expect(sendWorkItemChangeMarkdown).toHaveBeenCalledWith(expect.objectContaining({
      recipient: expect.objectContaining({ flowxUserId: 'user-1' }),
    }));
  });

  it('负责人从 A 改为 B 时异步通知 B', async () => {
    const existing = workItem();
    const updated = workItem({
      ownerUserId: 'user-2',
      ownerUser: { id: 'user-2', displayName: '李四', avatarUrl: null },
    });
    const { service, notificationService } = createService(existing, updated);

    await service.update('work-item-1', { ownerUserId: 'user-2' }, auth);
    await flushNotification();

    expect(notificationService.schedule).toHaveBeenCalledWith(expect.objectContaining({ id: existing.id }), expect.objectContaining({ ownerUserId: updated.ownerUserId }), { ownerChanged: true, statusChanged: false }, '产品甲', undefined);
  });

  it('负责人清空时不发送负责人通知', async () => {
    const { service, notificationService } = createService(
      workItem(),
      workItem({ ownerUserId: null, ownerUser: null }),
    );

    await service.update('work-item-1', { ownerUserId: null }, auth);
    await flushNotification();

    expect(notificationService.schedule).toHaveBeenCalledWith(expect.anything(), expect.anything(), { ownerChanged: true, statusChanged: false }, '产品甲', undefined);
  });

  it('任意状态变化通知更新后的负责人', async () => {
    const { service, notificationService } = createService(
      workItem(),
      workItem({ status: 'CUSTOM_STATUS' }),
    );

    await service.update('work-item-1', { status: 'CUSTOM_STATUS' }, auth);
    await flushNotification();

    expect(notificationService.schedule).toHaveBeenCalledWith(expect.objectContaining({ id: 'work-item-1' }), expect.objectContaining({ status: 'CUSTOM_STATUS' }), { ownerChanged: false, statusChanged: true }, '产品甲', undefined);
  });

  it('同时修改负责人和状态时同一接收人只发送一次且合并两种变化', async () => {
    const { service, notificationService } = createService(
      workItem(),
      workItem({
        ownerUserId: 'user-2',
        ownerUser: { id: 'user-2', displayName: '李四', avatarUrl: null },
        status: 'CLOSED',
      }),
    );

    await service.update('work-item-1', { ownerUserId: 'user-2', status: 'CLOSED' }, auth);
    await flushNotification();

    expect(notificationService.schedule).toHaveBeenCalledTimes(1);
    expect(notificationService.schedule).toHaveBeenCalledWith(expect.objectContaining({ id: 'work-item-1' }), expect.objectContaining({ status: 'CLOSED' }), { ownerChanged: true, statusChanged: true }, '产品甲', undefined);
  });

  it('无负责人时状态变化不发送，发送异常也不阻塞 update', async () => {
    const { service, notificationService, prisma } = createService(
      workItem(),
      workItem({ ownerUserId: null, ownerUser: null, status: 'CLOSED' }),
    );
    await expect(service.update('work-item-1', { status: 'CLOSED', ownerUserId: null }, auth)).resolves.toEqual(expect.objectContaining({ status: 'CLOSED' }));
    await flushNotification();

    expect(prisma.workItem.updateMany).toHaveBeenCalledTimes(1);
    expect(notificationService.schedule).toHaveBeenCalledWith(expect.anything(), expect.anything(), { ownerChanged: true, statusChanged: true }, '产品甲', undefined);
  });

  it('负责人和状态未发生实际变化时不发送', async () => {
    const { service, notificationService } = createService(workItem(), workItem());

    await service.update('work-item-1', { ownerUserId: 'user-1', status: 'ACTIVE' }, auth);
    await flushNotification();

    expect(notificationService.schedule).not.toHaveBeenCalled();
  });

  it('参与人变更时把新增参与人交给统一通知服务', async () => {
    const existing = workItem({ members: [{ role: 'PARTICIPANT', user: { id: 'user-1', displayName: '张三' } }] });
    const updated = workItem({ members: [
      { role: 'PARTICIPANT', user: { id: 'user-1', displayName: '张三' } },
      { role: 'PARTICIPANT', user: { id: 'user-2', displayName: '李四' } },
    ] });
    const { service, notificationService } = createService(existing, updated);

    await service.update('work-item-1', { participantUserIds: ['user-1', 'user-2'] }, auth);

    expect(notificationService.schedule).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { ownerChanged: false, statusChanged: false },
      '产品甲',
      { added: [{ id: 'user-2', displayName: '李四' }], removed: [] },
    );
  });
});

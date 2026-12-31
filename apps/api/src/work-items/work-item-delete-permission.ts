import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { isOrganizationAdminRole } from '../auth/organization-role';

export type WorkItemDeleteActor = { user?: { id?: string } | null; organization?: { id?: string | null } | null };
type CreatorIds = { createdByUserId?: string | null; reportedByUserId?: string | null };
type MembershipReader = Pick<Prisma.TransactionClient, 'userOrganization'>;

/** 权限只认用户 ID，不按 createdByName 匹配。 */
function creatorId(item: CreatorIds) {
  return item.createdByUserId || item.reportedByUserId || null;
}

/** 返回针对某个组织的删除判定；角色以数据库中的成员关系为准。 */
export async function loadWorkItemDeletePermission(db: MembershipReader, organizationId: string | null | undefined, actor?: WorkItemDeleteActor) {
  const userId = actor?.user?.id;
  const sessionOrganizationId = actor?.organization?.id;
  if (!userId || !organizationId || (sessionOrganizationId && sessionOrganizationId !== organizationId)) return () => false;
  const membership = await db.userOrganization.findUnique({
    where: { userId_organizationId: { userId, organizationId } },
    select: { role: true },
  });
  if (!membership) return () => false;
  const admin = isOrganizationAdminRole(membership.role);
  return (item: CreatorIds) => admin || creatorId(item) === userId;
}

export async function assertCanDeleteWorkItem(db: MembershipReader, item: CreatorIds, organizationId: string, actor?: WorkItemDeleteActor) {
  const canDelete = await loadWorkItemDeletePermission(db, organizationId, actor);
  if (!canDelete(item)) throw new ForbiddenException('只有创建者或组织管理员可以删除工作项。');
}

/** 评论沿用同一判定，创建者只取评论作者。 */
export async function assertCanDeleteWorkItemComment(db: MembershipReader, comment: { createdByUserId: string | null }, organizationId: string, actor?: WorkItemDeleteActor) {
  const canDelete = await loadWorkItemDeletePermission(db, organizationId, actor);
  if (!canDelete({ createdByUserId: comment.createdByUserId })) throw new ForbiddenException('只有评论作者或组织管理员可以删除评论。');
}

/** 为接口响应补充 canDelete，组织归属与删除校验一致，取项目所在工作区。 */
export async function withWorkItemDeletePermission<T extends CreatorIds & { projectId: string }>(
  db: MembershipReader & Pick<Prisma.TransactionClient, 'project'>,
  items: T[],
  actor?: WorkItemDeleteActor,
): Promise<Array<T & { canDelete: boolean }>> {
  const checks = new Map<string, (item: CreatorIds) => boolean>();
  if (items.length && actor?.user?.id) {
    const projects = await db.project.findMany({
      where: { id: { in: Array.from(new Set(items.map(item => item.projectId))) } },
      select: { id: true, workspace: { select: { organizationId: true } } },
    });
    const byOrganization = new Map<string, (item: CreatorIds) => boolean>();
    for (const project of projects) {
      const organizationId = project.workspace.organizationId;
      const check = byOrganization.get(organizationId) ?? await loadWorkItemDeletePermission(db, organizationId, actor);
      byOrganization.set(organizationId, check);
      checks.set(project.id, check);
    }
  }
  return items.map(item => ({ ...item, canDelete: checks.get(item.projectId)?.(item) ?? false }));
}

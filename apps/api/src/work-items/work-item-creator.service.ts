import type { Prisma } from '@prisma/client';

type WorkItemCreatorSource = {
  createdByName?: string | null;
  createdByUserId?: string | null;
  reportedByUserId?: string | null;
};

type UserReader = Pick<Prisma.TransactionClient, 'user'>;

/** 批量解析工作项创建者名称：依次取 createdByName、createdByUserId 对应用户和报告人。 */
export async function loadWorkItemCreatorNames(db: UserReader, rows: WorkItemCreatorSource[]) {
  // createdByUserId 没有关联关系，与报告人一起批量查询。
  const userIds = Array.from(new Set(rows.flatMap(row => row.createdByName?.trim()
    ? []
    : [row.createdByUserId, row.reportedByUserId].filter((id): id is string => Boolean(id)))));
  const names = new Map<string, string | null>();
  for (let offset = 0; offset < userIds.length; offset += 500) {
    const users = await db.user.findMany({ where: { id: { in: userIds.slice(offset, offset + 500) } }, select: { id: true, displayName: true } });
    for (const user of users) names.set(user.id, user.displayName);
  }
  const nameOf = (id?: string | null) => id ? names.get(id) : null;
  return (row: WorkItemCreatorSource): string | null =>
    row.createdByName?.trim() || nameOf(row.createdByUserId) || nameOf(row.reportedByUserId) || null;
}

export async function resolveWorkItemCreatorName(db: UserReader, row: WorkItemCreatorSource) {
  return (await loadWorkItemCreatorNames(db, [row]))(row);
}

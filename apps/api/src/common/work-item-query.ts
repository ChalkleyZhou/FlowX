import { Prisma } from '@prisma/client';

export function workItemOrderBy(sortBy?: string, sortOrder?: string): Prisma.WorkItemOrderByWithRelationInput[] {
  const direction = sortOrder === 'asc' ? 'asc' : 'desc';
  switch (sortBy) {
    case 'title': return [{ title: direction }, { id: direction }];
    case 'updatedAt': return [{ updatedAt: direction }, { id: direction }];
    case 'priority': return [{ priority: direction }, { id: direction }];
    case 'status': return [{ status: direction }, { id: direction }];
    case 'severity': return [{ severity: direction }, { id: direction }];
    default: return [{ createdAt: direction }, { id: direction }];
  }
}

import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { WORK_ITEM_MEMBER_ROLES } from './dto/create-work-item.dto';

const [participant, verifier] = WORK_ITEM_MEMBER_ROLES;
export const verifierInclude = {
  where: { role: verifier },
  include: { user: { select: { id: true, displayName: true, avatarUrl: true } } },
} satisfies Prisma.WorkItem$membersArgs;

export async function prepareWorkItemMembers(
  db: Pick<Prisma.TransactionClient, 'userOrganization'>,
  organizationId: string,
  input: { participantUserIds?: string[]; verifierUserId?: string | null },
) {
  const roles = [];
  if (input.participantUserIds !== undefined) roles.push(participant);
  if (input.verifierUserId !== undefined) roles.push(verifier);
  const participants = new Set((input.participantUserIds ?? []).map(id => id.trim()).filter(Boolean));
  const verifierId = input.verifierUserId?.trim();
  const members = [
    ...Array.from(participants, userId => ({ userId, role: participant })),
    ...(verifierId ? [{ userId: verifierId, role: verifier }] : []),
  ];
  for (const userId of new Set(members.map(member => member.userId))) {
    const membership = await db.userOrganization.findFirst({ where: { userId, organizationId }, select: { id: true } });
    if (!membership) throw new BadRequestException(userId === verifierId ? '验证者不属于当前组织。' : '参与人不属于当前组织。');
  }
  return { roles, members };
}

export async function replaceWorkItemMembers(
  tx: Prisma.TransactionClient,
  workItemId: string,
  { roles, members }: Awaited<ReturnType<typeof prepareWorkItemMembers>>,
) {
  if (!roles.length) return;
  await tx.workItemMember.deleteMany({ where: { workItemId, role: { in: roles } } });
  if (members.length) {
    await tx.workItemMember.createMany({ data: members.map(member => ({ ...member, workItemId })) });
  }
}

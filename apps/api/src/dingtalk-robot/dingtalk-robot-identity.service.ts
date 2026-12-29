import { Injectable } from '@nestjs/common';
import { DingTalkNotificationService } from '../notifications/dingtalk-notification.service';
import { PrismaService } from '../prisma/prisma.service';

const UNION_ID_CACHE_MS = 60 * 60 * 1000;

export type DingTalkRobotCaller = {
  userId: string;
  displayName: string;
  organizationId: string;
  organizationName: string;
  corpId: string;
};

@Injectable()
export class DingTalkRobotIdentityService {
  private readonly unionIdCache = new Map<string, { unionId: string; expiresAt: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly dingTalk: DingTalkNotificationService,
  ) {}

  async resolve(corpId: string, staffId: string): Promise<DingTalkRobotCaller | null> {
    const organization = await this.prisma.organization.findUnique({
      where: { provider_providerOrganizationId: { provider: 'dingtalk', providerOrganizationId: corpId } },
      select: { id: true, name: true },
    });
    if (!organization) return null;

    // 登录会覆盖 providerRawProfile，因此以钉钉返回的 unionId 为准。
    const unionId = await this.resolveUnionId(corpId, staffId);
    const staffKey = `staff:${corpId}:${staffId}`;
    const identities = await this.prisma.authIdentity.findMany({
      where: {
        provider: 'dingtalk',
        OR: [
          { providerUserId: staffKey },
          ...(unionId ? [{ providerUnionId: unionId }, { providerUserId: unionId }] : []),
        ],
        user: { status: 'ACTIVE', memberships: { some: { organizationId: organization.id } } },
      },
      select: { user: { select: { id: true, displayName: true } } },
    });
    const users = new Map(identities.map(({ user }) => [user.id, user]));
    const [user] = users.values();
    if (!user || users.size !== 1) return null;
    return {
      userId: user.id,
      displayName: user.displayName,
      organizationId: organization.id,
      organizationName: organization.name,
      corpId,
    };
  }

  private async resolveUnionId(corpId: string, staffId: string) {
    const key = `${corpId}:${staffId}`;
    const cached = this.unionIdCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.unionId;
    const unionId = await this.dingTalk.fetchStaffUnionId(staffId, corpId);
    if (unionId) {
      if (this.unionIdCache.size >= 5000) this.unionIdCache.clear();
      this.unionIdCache.set(key, { unionId, expiresAt: Date.now() + UNION_ID_CACHE_MS });
    }
    return unionId;
  }
}

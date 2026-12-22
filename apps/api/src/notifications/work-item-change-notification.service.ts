import { Injectable } from '@nestjs/common';
import { DingTalkNotificationService, type WorkItemChangeNotificationInput } from './dingtalk-notification.service';

type WorkItemChangeRecord = {
  id: string;
  displayCode?: string | null;
  title: string;
  status: string;
  ownerUserId?: string | null;
  ownerUser?: { id?: string; displayName: string | null } | null;
  project?: {
    name: string;
    workspace?: { organization?: { providerOrganizationId: string | null } | null } | null;
  } | null;
};

@Injectable()
export class WorkItemChangeNotificationService {
  constructor(private readonly dingTalkNotificationService: DingTalkNotificationService) {}

  schedule(
    existing: WorkItemChangeRecord,
    updated: Pick<WorkItemChangeRecord, 'title' | 'status' | 'ownerUserId' | 'ownerUser'>,
    changes: { ownerChanged: boolean; statusChanged: boolean },
    actorName?: string | null,
  ) {
    if (!changes.ownerChanged && !changes.statusChanged) return;
    const providerOrganizationId = existing.project?.workspace?.organization?.providerOrganizationId?.trim();
    const owner = updated.ownerUser;
    if (!providerOrganizationId || !owner?.id || !owner.displayName) return;

    const notification: WorkItemChangeNotificationInput = {
      recipient: { flowxUserId: owner.id, displayName: owner.displayName, providerOrganizationId },
      item: {
        id: existing.id,
        displayCode: existing.displayCode?.trim() || existing.id,
        title: updated.title ?? existing.title,
        projectName: existing.project?.name ?? '未记录',
      },
      actorName: actorName?.trim() || '未记录',
    };
    if (changes.ownerChanged && updated.ownerUserId) {
      notification.ownerChange = { from: existing.ownerUser?.displayName ?? null, to: owner.displayName };
    }
    if (changes.statusChanged) {
      notification.statusChange = { from: existing.status, to: updated.status };
    }
    if (!notification.ownerChange && !notification.statusChange) return;
    void this.dingTalkNotificationService.sendWorkItemChangeMarkdown(notification);
  }
}

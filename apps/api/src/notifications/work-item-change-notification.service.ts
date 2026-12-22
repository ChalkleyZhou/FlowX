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
type Participant = { id: string; displayName: string };

@Injectable()
export class WorkItemChangeNotificationService {
  constructor(private readonly dingTalkNotificationService: DingTalkNotificationService) {}

  schedule(
    existing: WorkItemChangeRecord,
    updated: Pick<WorkItemChangeRecord, 'title' | 'status' | 'ownerUserId' | 'ownerUser'>,
    changes: { ownerChanged: boolean; statusChanged: boolean },
    actorName?: string | null,
    participantChange?: { added: Participant[]; removed: Participant[] },
  ) {
    if (!changes.ownerChanged && !changes.statusChanged && !participantChange?.added.length && !participantChange?.removed.length) return;
    const providerOrganizationId = existing.project?.workspace?.organization?.providerOrganizationId?.trim();
    const owner = updated.ownerUser;
    if (!providerOrganizationId || !owner?.id || !owner.displayName) return;

    const recipients = new Map<string, Participant>();
    if (owner?.id && owner.displayName && (changes.ownerChanged || changes.statusChanged || !participantChange?.added.length)) {
      recipients.set(owner.id, { id: owner.id, displayName: owner.displayName });
    }
    for (const participant of participantChange?.added ?? []) recipients.set(participant.id, participant);
    for (const recipient of recipients.values()) {
      const notification: WorkItemChangeNotificationInput = {
        recipient: { flowxUserId: recipient.id, displayName: recipient.displayName, providerOrganizationId },
        item: { id: existing.id, displayCode: existing.displayCode?.trim() || existing.id, title: updated.title ?? existing.title, projectName: existing.project?.name ?? '未记录' },
        actorName: actorName?.trim() || '未记录',
      };
      if (changes.ownerChanged && updated.ownerUserId) notification.ownerChange = { from: existing.ownerUser?.displayName ?? null, to: owner?.displayName ?? null };
      if (changes.statusChanged) notification.statusChange = { from: existing.status, to: updated.status };
      if (participantChange) notification.participantChange = { added: participantChange.added.map(item => item.displayName), removed: participantChange.removed.map(item => item.displayName) };
      if (notification.ownerChange || notification.statusChange || notification.participantChange) void this.dingTalkNotificationService.sendWorkItemChangeMarkdown(notification);
    }
  }
}

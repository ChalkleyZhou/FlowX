import { formatBugStatus, formatIssueStatus, formatPriority, formatSeverity, formatWorkItemStatus } from '../utils/label-utils';
import { Badge, badgeVariants, type BadgeProps } from './ui/badge';
import { cn } from '../lib/utils';

type BadgeTone = Exclude<NonNullable<BadgeProps['variant']>, null | undefined>;

export type WorkItemStatusKind = 'work-item' | 'issue' | 'bug';

export function statusBadgeVariant(status?: string | null): BadgeTone {
  if (status === 'CLOSED') return 'secondary';
  if (status === 'VERIFIED') return 'accent';
  if (['DONE', 'FIXED', 'RESOLVED'].includes(status ?? '')) return 'success';
  if (['ACTIVE', 'IN_PROGRESS', 'REPRODUCING', 'FIXING', 'PENDING', 'RUNNING', 'WAITING_CONFIRMATION'].includes(status ?? '')) return 'warning';
  if (status === 'FAILED') return 'destructive';
  if (['OPEN', 'CONFIRMED'].includes(status ?? '')) return 'accent';
  if (['WONT_FIX', 'CANCELLED', 'CANCELED', 'ARCHIVED'].includes(status ?? '')) return 'secondary';
  return 'outline';
}

export function priorityBadgeVariant(priority?: string | null): BadgeTone {
  if (priority === 'URGENT') return 'destructive';
  if (priority === 'HIGH') return 'warning';
  if (priority === 'MEDIUM') return 'accent';
  if (priority === 'LOW') return 'secondary';
  return 'outline';
}

export function severityBadgeVariant(severity?: string | null): BadgeTone {
  if (severity === 'CRITICAL') return 'destructive';
  if (severity === 'HIGH') return 'warning';
  if (severity === 'MEDIUM') return 'accent';
  if (severity === 'LOW') return 'secondary';
  return 'outline';
}

export function StatusBadge({ status, kind = 'work-item', className }: {
  status?: string | null;
  kind?: WorkItemStatusKind;
  className?: string;
}) {
  const label = kind === 'issue'
    ? formatIssueStatus(status)
    : kind === 'bug'
      ? formatBugStatus(status)
      : formatWorkItemStatus(status);
  return <Badge variant={statusBadgeVariant(status)} className={className}>{label}</Badge>;
}

export function PriorityBadge({ priority, className }: { priority?: string | null; className?: string }) {
  return <Badge variant={priorityBadgeVariant(priority)} className={className}>{formatPriority(priority)}</Badge>;
}

export function SeverityBadge({ severity, className }: { severity?: string | null; className?: string }) {
  return <Badge variant={severityBadgeVariant(severity)} className={className}>{formatSeverity(severity)}</Badge>;
}

export function statusSelectClassName(status?: string | null) {
  return cn(badgeVariants({ variant: statusBadgeVariant(status) }), 'h-8 w-full min-w-0 px-3 text-xs');
}

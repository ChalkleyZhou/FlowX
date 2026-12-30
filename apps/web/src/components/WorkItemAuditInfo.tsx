import type { ReactNode } from 'react';

const EMPTY = '未记录';
const pad = (value: number) => String(value).padStart(2, '0');

/** 工作项时间统一按本地时区展示到分钟。 */
export function formatWorkItemDateTime(value?: string | null) {
  if (!value) return EMPTY;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return EMPTY;
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function WorkItemDateTime({ value }: { value?: string | null }) {
  const text = formatWorkItemDateTime(value);
  return text === EMPTY ? <>{EMPTY}</> : <time dateTime={value!} className="tabular-nums">{text}</time>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right">{children}</dd>
    </div>
  );
}

/** 工作项详情底部的只读创建与更新信息。 */
export function WorkItemAuditInfo({ item }: {
  item: { creatorName?: string | null; createdAt?: string | null; updatedAt?: string | null };
}) {
  return (
    <dl className="space-y-3 border-t border-border pt-4 text-sm">
      <Row label="创建者">{item.creatorName?.trim() || EMPTY}</Row>
      <Row label="创建时间"><WorkItemDateTime value={item.createdAt} /></Row>
      <Row label="更新时间"><WorkItemDateTime value={item.updatedAt} /></Row>
    </dl>
  );
}

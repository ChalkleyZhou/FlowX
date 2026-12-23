export type ListColumnWidthMap = Record<string, number>;

export type ListColumnWidthDefinition = {
  id: string;
  defaultWidth: number;
  minWidth?: number;
  maxWidth?: number;
};

const STORAGE_PREFIX = 'flowx-list-column-widths:';
const DEFAULT_MIN_WIDTH = 72;
const DEFAULT_MAX_WIDTH = 960;

export function listColumnWidthStorageKey(tableKey: string, userId?: string | null, organizationId?: string | null) {
  return `${STORAGE_PREFIX}${userId || 'anonymous'}:${organizationId || 'none'}:${tableKey}`;
}

export function clampListColumnWidth(width: number, column: ListColumnWidthDefinition) {
  const minWidth = column.minWidth ?? DEFAULT_MIN_WIDTH;
  const maxWidth = column.maxWidth ?? DEFAULT_MAX_WIDTH;
  if (!Number.isFinite(width)) {
    return column.defaultWidth;
  }
  return Math.min(maxWidth, Math.max(minWidth, Math.round(width)));
}

export function defaultListColumnWidths(columns: readonly ListColumnWidthDefinition[]): ListColumnWidthMap {
  return Object.fromEntries(columns.map(column => [column.id, clampListColumnWidth(column.defaultWidth, column)]));
}

function readStoredWidthMap(tableKey: string, userId?: string | null, organizationId?: string | null): ListColumnWidthMap {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(listColumnWidthStorageKey(tableKey, userId, organizationId));
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const record = parsed as Record<string, unknown>;
    const source = record.widths && typeof record.widths === 'object' && !Array.isArray(record.widths)
      ? record.widths as Record<string, unknown>
      : record;
    const widths: ListColumnWidthMap = {};
    for (const [key, value] of Object.entries(source)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        widths[key] = value;
      }
    }
    return widths;
  } catch {
    return {};
  }
}

export function readListColumnWidths(
  tableKey: string,
  columns: readonly ListColumnWidthDefinition[],
  userId?: string | null,
  organizationId?: string | null,
): ListColumnWidthMap {
  const stored = readStoredWidthMap(tableKey, userId, organizationId);
  const widths = defaultListColumnWidths(columns);
  for (const column of columns) {
    if (stored[column.id] != null) {
      widths[column.id] = clampListColumnWidth(stored[column.id], column);
    }
  }
  return widths;
}

export function writeListColumnWidths(
  tableKey: string,
  widths: ListColumnWidthMap,
  userId?: string | null,
  organizationId?: string | null,
) {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(
      listColumnWidthStorageKey(tableKey, userId, organizationId),
      JSON.stringify({ widths }),
    );
  } catch {
    // 本机存储不可用时保留当前会话中的列宽。
  }
}

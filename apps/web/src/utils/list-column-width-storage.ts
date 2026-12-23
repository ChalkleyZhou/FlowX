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

type StoredListColumnPreferences = {
  widths: ListColumnWidthMap;
  hidden: string[];
};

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

function readStoredPreferences(tableKey: string, userId?: string | null, organizationId?: string | null): StoredListColumnPreferences {
  const empty = { widths: {}, hidden: [] };
  if (typeof window === 'undefined') {
    return empty;
  }
  try {
    const raw = window.localStorage.getItem(listColumnWidthStorageKey(tableKey, userId, organizationId));
    if (!raw) {
      return empty;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return empty;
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
    const hidden = Array.isArray(record.hidden)
      ? record.hidden.filter((value): value is string => typeof value === 'string')
      : [];
    return { widths, hidden };
  } catch {
    return empty;
  }
}

function writeStoredPreferences(
  tableKey: string,
  preferences: StoredListColumnPreferences,
  userId?: string | null,
  organizationId?: string | null,
) {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(
      listColumnWidthStorageKey(tableKey, userId, organizationId),
      JSON.stringify(preferences),
    );
  } catch {
    // 本机存储不可用时保留当前会话中的列宽和列显示。
  }
}

export function readListColumnWidths(
  tableKey: string,
  columns: readonly ListColumnWidthDefinition[],
  userId?: string | null,
  organizationId?: string | null,
): ListColumnWidthMap {
  const stored = readStoredPreferences(tableKey, userId, organizationId).widths;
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
  const current = readStoredPreferences(tableKey, userId, organizationId);
  writeStoredPreferences(tableKey, { widths, hidden: current.hidden }, userId, organizationId);
}

export function readListColumnHidden(
  tableKey: string,
  columnIds: readonly string[],
  userId?: string | null,
  organizationId?: string | null,
): string[] {
  const allowed = new Set(columnIds);
  return readStoredPreferences(tableKey, userId, organizationId).hidden.filter(id => allowed.has(id));
}

export function writeListColumnHidden(
  tableKey: string,
  hidden: readonly string[],
  userId?: string | null,
  organizationId?: string | null,
) {
  const current = readStoredPreferences(tableKey, userId, organizationId);
  writeStoredPreferences(
    tableKey,
    { widths: current.widths, hidden: [...new Set(hidden)] },
    userId,
    organizationId,
  );
}

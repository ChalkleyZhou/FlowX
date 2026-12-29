import * as XLSX from 'xlsx';

export interface ListExportField<T> {
  id: string;
  label: string;
  group: string;
  /** 对应的列表列；该列当前显示时默认勾选。未设置表示补充字段，默认不勾选。 */
  columnId?: string;
  width?: number;
  value: (item: T) => string | null | undefined;
}

const MAX_CELL_LENGTH = 32767;

export function defaultListExportFieldIds<T>(fields: readonly ListExportField<T>[], hiddenColumnIds: ReadonlySet<string>) {
  return fields.filter(field => field.columnId && !hiddenColumnIds.has(field.columnId)).map(field => field.id);
}

export function buildListExportWorkbook<T>(sheetName: string, items: readonly T[], fields: readonly ListExportField<T>[], selectedIds: readonly string[]) {
  const selected = new Set(selectedIds);
  const columns = fields.filter(field => selected.has(field.id));
  const rows = [
    columns.map(field => field.label),
    ...items.map(item => columns.map(field => (field.value(item) ?? '').slice(0, MAX_CELL_LENGTH))),
  ];
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = columns.map(field => ({ wch: field.width ?? 16 }));
  if (sheet['!ref']) sheet['!autofilter'] = { ref: sheet['!ref'] };
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  return workbook;
}

export function downloadListExportWorkbook(workbook: XLSX.WorkBook, fileName: string) {
  XLSX.writeFile(workbook, fileName, { compression: true });
}

const pad = (value: number) => String(value).padStart(2, '0');

export function formatListExportDateTime(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function buildListExportFileName(scopeName: string | null | undefined, objectName: string, date = new Date()) {
  const scope = (scopeName?.trim() || 'FlowX').replace(/[\\/:*?"<>|]/g, '_');
  return `${scope}-${objectName}-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}.xlsx`;
}

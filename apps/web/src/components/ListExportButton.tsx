import { useRef, useState } from 'react';
import {
  buildListExportFileName,
  buildListExportWorkbook,
  defaultListExportFieldIds,
  downloadListExportWorkbook,
  type ListExportField,
} from '../utils/list-export';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { useToast } from './ui/toast';

interface ListExportButtonProps<T> {
  objectName: string;
  total: number;
  maxRows: number;
  disabled?: boolean;
  fields: readonly ListExportField<T>[];
  getHiddenColumnIds: () => readonly string[];
  loadItems: () => Promise<T[]>;
  getScopeName: (items: readonly T[]) => string | null | undefined;
}

/** 列表「导出全部」入口：选择导出属性后生成 Excel。 */
export function ListExportButton<T>({ objectName, total, maxRows, disabled, fields, getHiddenColumnIds, loadItems, getScopeName }: ListExportButtonProps<T>) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [defaults, setDefaults] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const groups = Array.from(new Set(fields.map(field => field.group)));
  const overLimit = total > maxRows;

  function openDialog() {
    const next = defaultListExportFieldIds(fields, new Set(getHiddenColumnIds()));
    setDefaults(next);
    setSelected(next);
    setError('');
    setOpen(true);
  }

  async function startExport() {
    if (busy.current || !selected.length || overLimit) return;
    busy.current = true;
    setExporting(true);
    setError('');
    try {
      const items = await loadItems();
      if (!items.length) throw new Error(`当前筛选条件下没有可导出的${objectName}。`);
      downloadListExportWorkbook(buildListExportWorkbook(objectName, items, fields, selected), buildListExportFileName(getScopeName(items), objectName));
      toast.success(`已导出 ${items.length} 条${objectName}`);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '导出失败，请重试');
    } finally {
      busy.current = false;
      setExporting(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" disabled={disabled || total === 0} onClick={openDialog}>导出全部</Button>
      <Dialog open={open} onOpenChange={next => { if (!busy.current) setOpen(next); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>选择导出属性</DialogTitle>
            <DialogDescription>将按当前筛选条件和排序导出全部 {total} 条{objectName}，文件格式为 Excel（.xlsx）。</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground">已选 {selected.length} / {fields.length} 个字段</span>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" disabled={exporting} onClick={() => setSelected(fields.map(field => field.id))}>全选</Button>
                <Button type="button" variant="ghost" size="sm" disabled={exporting} onClick={() => setSelected(defaults)}>恢复默认</Button>
              </div>
            </div>
            {groups.map(group => (
              <div key={group} role="group" aria-label={group} className="space-y-2">
                <div className="text-sm font-semibold text-foreground">{group}</div>
                <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                  {fields.filter(field => field.group === group).map(field => (
                    <label key={field.id} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-muted">
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0 accent-primary"
                        aria-label={`导出${field.label}`}
                        checked={selected.includes(field.id)}
                        disabled={exporting}
                        onChange={event => {
                          const checked = event.target.checked;
                          setSelected(current => checked ? [...current, field.id] : current.filter(id => id !== field.id));
                        }}
                      />
                      <span className="truncate">{field.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <DialogFooter className="flex-col gap-3 sm:items-center sm:space-x-0">
            {overLimit || error ? <p role="alert" className="text-sm text-destructive sm:mr-auto">{overLimit ? `单次最多导出 ${maxRows} 条${objectName}，请缩小筛选范围后重试。` : error}</p> : null}
            <div className="flex shrink-0 justify-end gap-2">
              <Button type="button" variant="outline" disabled={exporting} onClick={() => setOpen(false)}>取消</Button>
              <Button type="button" disabled={exporting || overLimit || !selected.length} onClick={() => void startExport()}>{exporting ? '导出中...' : '开始导出'}</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type ThHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useOptionalAuth } from '../auth';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import {
  clampListColumnWidth,
  defaultListColumnWidths,
  readListColumnHidden,
  readListColumnWidths,
  writeListColumnHidden,
  writeListColumnWidths,
  type ListColumnWidthMap,
} from '../utils/list-column-width-storage';

export type ResizableListColumn = {
  id: string;
  label: string;
  defaultWidth: number;
  minWidth?: number;
  maxWidth?: number;
  sortField?: string;
  sticky?: boolean;
  resizable?: boolean;
  hideable?: boolean;
  align?: 'left' | 'right';
};

type ResizableListTableContextValue = {
  columns: readonly ResizableListColumn[];
  visibleColumns: readonly ResizableListColumn[];
  columnsById: Record<string, ResizableListColumn>;
  hiddenColumnIds: ReadonlySet<string>;
  widths: ListColumnWidthMap;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSort?: (field: string) => void;
  resizeColumn: (columnId: string, width: number) => void;
  commitColumnWidths: () => void;
  resetColumn: (columnId: string) => void;
};

const ResizableListTableContext = createContext<ResizableListTableContextValue | null>(null);
const ListWorkspaceContext = createContext<{
  slot: HTMLElement | null;
  setSlot: (node: HTMLElement | null) => void;
} | null>(null);
const RESIZE_STEP = 16;

export function ResizableListWorkspace({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const value = useMemo(() => ({ slot, setSlot }), [slot]);
  return <ListWorkspaceContext.Provider value={value}>{children}</ListWorkspaceContext.Provider>;
}

export function ResizableListColumnSettingsSlot() {
  const workspace = useContext(ListWorkspaceContext);
  return <span ref={workspace?.setSlot} className="contents" data-list-column-settings="" />;
}

function useResizableListTableContext() {
  const context = useContext(ResizableListTableContext);
  if (!context) {
    throw new Error('ResizableListTable 子组件必须放在 ResizableListTable 内。');
  }
  return context;
}

export function isListColumnHideable(column: ResizableListColumn, index: number) {
  if (column.hideable != null) {
    return column.hideable;
  }
  if (column.sticky) {
    return false;
  }
  return index > 0;
}

function columnsSignature(columns: readonly ResizableListColumn[]) {
  return columns.map(column => `${column.id}:${column.label}:${column.defaultWidth}:${column.minWidth ?? ''}:${column.maxWidth ?? ''}:${column.sortField ?? ''}:${column.sticky ? 1 : 0}:${column.hideable == null ? '' : column.hideable ? 1 : 0}`).join('|');
}

function ListColumnSettings({
  columns,
  hiddenColumnIds,
  onToggle,
}: {
  columns: readonly ResizableListColumn[];
  hiddenColumnIds: ReadonlySet<string>;
  onToggle: (columnId: string, visible: boolean) => void;
}) {
  const workspace = useContext(ListWorkspaceContext);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelStyle, setPanelStyle] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  useEffect(() => {
    if (!open) {
      return;
    }
    function updatePosition() {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) {
        return;
      }
      setPanelStyle({
        top: rect.bottom + 4,
        left: Math.max(8, rect.right - 208),
      });
    }
    updatePosition();
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!buttonRef.current?.contains(target) && !panelRef.current?.contains(target)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const settings = (
    <>
      <Button
        ref={buttonRef}
        type="button"
        variant="outline"
        size="sm"
        aria-label="列设置"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(current => !current)}
      >
        列设置
      </Button>
      {open && typeof document !== 'undefined' ? createPortal(
        <div
          ref={panelRef}
          role="group"
          aria-label="显示列"
          className="fixed z-[60] w-52 rounded-md border border-border bg-card p-2 shadow-sm"
          style={panelStyle}
        >
          <p className="px-2 pb-2 text-xs text-muted-foreground">勾选要显示的列</p>
          <div className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {columns.map((column, index) => {
              const hideable = isListColumnHideable(column, index);
              const checked = !hiddenColumnIds.has(column.id);
              return (
                <label
                  key={column.id}
                  className={cn(
                    'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm',
                    hideable ? 'hover:bg-muted' : 'text-muted-foreground',
                  )}
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-primary"
                    aria-label={`显示${column.label}列`}
                    checked={checked}
                    disabled={!hideable}
                    onChange={event => onToggle(column.id, event.target.checked)}
                  />
                  <span className="truncate">{column.label}</span>
                </label>
              );
            })}
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );

  if (workspace) {
    return workspace.slot ? createPortal(settings, workspace.slot) : null;
  }
  return settings;
}

export function ResizableListTable({
  storageKey,
  columns,
  sortBy,
  sortOrder = 'desc',
  onSort,
  className,
  children,
}: {
  storageKey: string;
  columns: readonly ResizableListColumn[];
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSort?: (field: string) => void;
  className?: string;
  children: ReactNode;
}) {
  const auth = useOptionalAuth();
  const userId = auth?.session?.user?.id;
  const organizationId = auth?.session?.organization?.id;
  const signature = columnsSignature(columns);
  const hideableIds = useMemo(
    () => columns.filter((column, index) => isListColumnHideable(column, index)).map(column => column.id),
    [signature],
  );
  const [widths, setWidths] = useState<ListColumnWidthMap>(() => readListColumnWidths(storageKey, columns, userId, organizationId));
  const [hiddenColumnIds, setHiddenColumnIds] = useState<string[]>(() => readListColumnHidden(storageKey, hideableIds, userId, organizationId));
  const widthsRef = useRef(widths);
  const hiddenRef = useRef(hiddenColumnIds);

  useEffect(() => {
    const nextWidths = readListColumnWidths(storageKey, columns, userId, organizationId);
    const nextHidden = readListColumnHidden(storageKey, hideableIds, userId, organizationId);
    widthsRef.current = nextWidths;
    hiddenRef.current = nextHidden;
    setWidths(nextWidths);
    setHiddenColumnIds(nextHidden);
  }, [storageKey, signature, userId, organizationId, hideableIds]);

  const columnsById = useMemo(
    () => Object.fromEntries(columns.map(column => [column.id, column])),
    [signature],
  );
  const hiddenSet = useMemo(() => new Set(hiddenColumnIds), [hiddenColumnIds]);
  const visibleColumns = useMemo(
    () => columns.filter(column => !hiddenSet.has(column.id)),
    [columns, hiddenSet],
  );

  const persistWidths = useCallback((next: ListColumnWidthMap) => {
    writeListColumnWidths(storageKey, next, userId, organizationId);
  }, [storageKey, userId, organizationId]);

  const persistHidden = useCallback((next: string[]) => {
    writeListColumnHidden(storageKey, next, userId, organizationId);
  }, [storageKey, userId, organizationId]);

  const resizeColumn = useCallback((columnId: string, width: number) => {
    const column = columnsById[columnId];
    if (!column || column.resizable === false) {
      return;
    }
    const next = { ...widthsRef.current, [columnId]: clampListColumnWidth(width, column) };
    widthsRef.current = next;
    setWidths(next);
  }, [columnsById]);

  const commitColumnWidths = useCallback(() => {
    persistWidths(widthsRef.current);
  }, [persistWidths]);

  const resetColumn = useCallback((columnId: string) => {
    const column = columnsById[columnId];
    if (!column) {
      return;
    }
    const next = { ...widthsRef.current, [columnId]: clampListColumnWidth(column.defaultWidth, column) };
    widthsRef.current = next;
    setWidths(next);
    persistWidths(next);
  }, [columnsById, persistWidths]);

  const toggleColumn = useCallback((columnId: string, visible: boolean) => {
    const index = columns.findIndex(column => column.id === columnId);
    const column = columns[index];
    if (!column || !isListColumnHideable(column, index)) {
      return;
    }
    const next = visible
      ? hiddenRef.current.filter(id => id !== columnId)
      : [...hiddenRef.current.filter(id => id !== columnId), columnId];
    hiddenRef.current = next;
    setHiddenColumnIds(next);
    persistHidden(next);
  }, [columns, persistHidden]);

  const tableWidth = visibleColumns.reduce((sum, column) => sum + (widths[column.id] ?? column.defaultWidth), 0);
  const workspace = useContext(ListWorkspaceContext);
  const value = useMemo<ResizableListTableContextValue>(() => ({
    columns,
    visibleColumns,
    columnsById,
    hiddenColumnIds: hiddenSet,
    widths,
    sortBy,
    sortOrder,
    onSort,
    resizeColumn,
    commitColumnWidths,
    resetColumn,
  }), [columns, visibleColumns, columnsById, hiddenSet, widths, sortBy, sortOrder, onSort, resizeColumn, commitColumnWidths, resetColumn]);

  return (
    <ResizableListTableContext.Provider value={value}>
      {workspace ? (
        <ListColumnSettings columns={columns} hiddenColumnIds={hiddenSet} onToggle={toggleColumn} />
      ) : (
        <div className="mb-2 flex justify-end">
          <ListColumnSettings columns={columns} hiddenColumnIds={hiddenSet} onToggle={toggleColumn} />
        </div>
      )}
      <table className={cn('min-w-full table-fixed text-sm', className)} style={{ width: tableWidth }}>
        <colgroup>
          {visibleColumns.map(column => (
            <col key={column.id} style={{ width: widths[column.id] ?? column.defaultWidth }} />
          ))}
        </colgroup>
        {children}
      </table>
    </ResizableListTableContext.Provider>
  );
}

export function ResizableListTableHeaderRow({ className }: { className?: string }) {
  const { visibleColumns, sortBy, sortOrder, onSort } = useResizableListTableContext();
  return (
    <thead className={cn('bg-muted/40 text-left text-muted-foreground', className)}>
      <tr>
        {visibleColumns.map(column => (
          <ResizableListTableHeader
            key={column.id}
            columnId={column.id}
            sortBy={sortBy}
            sortOrder={sortOrder}
            onSort={onSort}
          />
        ))}
      </tr>
    </thead>
  );
}

export function ResizableListTableHeader({
  columnId,
  sortBy,
  sortOrder = 'desc',
  onSort,
  className,
  ...props
}: {
  columnId: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSort?: (field: string) => void;
} & ThHTMLAttributes<HTMLTableCellElement>) {
  const { columnsById, widths, resizeColumn, commitColumnWidths, resetColumn } = useResizableListTableContext();
  const column = columnsById[columnId];
  const width = widths[columnId] ?? column?.defaultWidth ?? 0;
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    function handleMove(event: PointerEvent) {
      if (!dragRef.current) {
        return;
      }
      resizeColumn(columnId, dragRef.current.startWidth + event.clientX - dragRef.current.startX);
    }
    function handleUp() {
      if (!dragRef.current) {
        return;
      }
      dragRef.current = null;
      document.body.style.removeProperty('cursor');
      document.body.style.removeProperty('user-select');
      commitColumnWidths();
    }
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [columnId, resizeColumn, commitColumnWidths]);

  if (!column) {
    return null;
  }

  const active = Boolean(column.sortField && sortBy === column.sortField);
  const resizable = column.resizable !== false;

  function onHandlePointerDown(event: ReactPointerEvent<HTMLSpanElement>) {
    if (!resizable) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = { startX: event.clientX, startWidth: width };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }

  function onHandleKeyDown(event: KeyboardEvent<HTMLSpanElement>) {
    if (!resizable) {
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      resizeColumn(columnId, width + (event.key === 'ArrowRight' ? RESIZE_STEP : -RESIZE_STEP));
      commitColumnWidths();
    }
    if (event.key === 'Home') {
      event.preventDefault();
      resetColumn(columnId);
    }
  }

  return (
    <th
      {...props}
      className={cn(
        'relative whitespace-nowrap border-r border-border/80 px-4 py-3 font-medium last:border-r-0',
        column.align === 'right' && 'text-right',
        column.sticky && 'sticky right-0 z-20 border-l border-border bg-muted',
        className,
      )}
      style={{ width }}
    >
      {column.sortField && onSort ? (
        <button
          type="button"
          className="inline-flex max-w-full items-center gap-1 hover:text-foreground"
          aria-label={`按${column.label}排序`}
          onClick={() => onSort(column.sortField!)}
        >
          <span className="truncate">{column.label}</span>
          {active ? (
            sortOrder === 'asc' ? <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ArrowUpDown className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
          )}
        </button>
      ) : (
        <span className="block truncate">{column.label}</span>
      )}
      {resizable ? (
        <span
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={`调整${column.label}列宽`}
          aria-valuemin={column.minWidth ?? 72}
          aria-valuemax={column.maxWidth ?? 960}
          aria-valuenow={width}
          className="absolute inset-y-0 -right-1.5 z-10 flex w-3 cursor-col-resize touch-none items-center justify-center outline-none hover:bg-primary/10 focus-visible:bg-primary/15 focus-visible:ring-0 focus-visible:ring-offset-0"
          onPointerDown={onHandlePointerDown}
          onDoubleClick={() => resetColumn(columnId)}
          onKeyDown={onHandleKeyDown}
        >
          <span data-resize-grip="true" aria-hidden="true" className="h-4 w-0.5 rounded-full bg-muted-foreground/70" />
        </span>
      ) : null}
    </th>
  );
}

export function ResizableListTableCell({
  columnId,
  className,
  children,
}: {
  columnId: string;
  className?: string;
  children: ReactNode;
}) {
  const { columnsById, hiddenColumnIds } = useResizableListTableContext();
  if (hiddenColumnIds.has(columnId)) {
    return null;
  }
  const column = columnsById[columnId];
  return (
    <td
      className={cn(
        'overflow-hidden px-4 py-3',
        column?.align === 'right' && 'text-right',
        column?.sticky && 'sticky right-0 z-10 border-l border-t border-border bg-card',
        className,
      )}
    >
      {children}
    </td>
  );
}

export function defaultResizableColumnWidths(columns: readonly ResizableListColumn[]) {
  return defaultListColumnWidths(columns);
}

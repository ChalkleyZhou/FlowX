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
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useOptionalAuth } from '../auth';
import { cn } from '../lib/utils';
import {
  clampListColumnWidth,
  defaultListColumnWidths,
  readListColumnWidths,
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
  align?: 'left' | 'right';
};

type ResizableListTableContextValue = {
  columns: readonly ResizableListColumn[];
  columnsById: Record<string, ResizableListColumn>;
  widths: ListColumnWidthMap;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSort?: (field: string) => void;
  resizeColumn: (columnId: string, width: number) => void;
  commitColumnWidths: () => void;
  resetColumn: (columnId: string) => void;
};

const ResizableListTableContext = createContext<ResizableListTableContextValue | null>(null);
const RESIZE_STEP = 16;

function useResizableListTableContext() {
  const context = useContext(ResizableListTableContext);
  if (!context) {
    throw new Error('ResizableListTable 子组件必须放在 ResizableListTable 内。');
  }
  return context;
}

function columnsSignature(columns: readonly ResizableListColumn[]) {
  return columns.map(column => `${column.id}:${column.label}:${column.defaultWidth}:${column.minWidth ?? ''}:${column.maxWidth ?? ''}:${column.sortField ?? ''}:${column.sticky ? 1 : 0}`).join('|');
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
  const [widths, setWidths] = useState<ListColumnWidthMap>(() => readListColumnWidths(storageKey, columns, userId, organizationId));
  const widthsRef = useRef(widths);

  useEffect(() => {
    const next = readListColumnWidths(storageKey, columns, userId, organizationId);
    widthsRef.current = next;
    setWidths(next);
  }, [storageKey, signature, userId, organizationId]);

  const columnsById = useMemo(
    () => Object.fromEntries(columns.map(column => [column.id, column])),
    [signature],
  );

  const persist = useCallback((next: ListColumnWidthMap) => {
    writeListColumnWidths(storageKey, next, userId, organizationId);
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
    persist(widthsRef.current);
  }, [persist]);

  const resetColumn = useCallback((columnId: string) => {
    const column = columnsById[columnId];
    if (!column) {
      return;
    }
    const next = { ...widthsRef.current, [columnId]: clampListColumnWidth(column.defaultWidth, column) };
    widthsRef.current = next;
    setWidths(next);
    persist(next);
  }, [columnsById, persist]);

  const tableWidth = columns.reduce((sum, column) => sum + (widths[column.id] ?? column.defaultWidth), 0);
  const value = useMemo<ResizableListTableContextValue>(() => ({
    columns,
    columnsById,
    widths,
    sortBy,
    sortOrder,
    onSort,
    resizeColumn,
    commitColumnWidths,
    resetColumn,
  }), [columns, columnsById, widths, sortBy, sortOrder, onSort, resizeColumn, commitColumnWidths, resetColumn]);

  return (
    <ResizableListTableContext.Provider value={value}>
      <table className={cn('min-w-full table-fixed text-sm', className)} style={{ width: tableWidth }}>
        <colgroup>
          {columns.map(column => (
            <col key={column.id} style={{ width: widths[column.id] ?? column.defaultWidth }} />
          ))}
        </colgroup>
        {children}
      </table>
    </ResizableListTableContext.Provider>
  );
}

export function ResizableListTableHeaderRow({ className }: { className?: string }) {
  const { columns, sortBy, sortOrder, onSort } = useResizableListTableContext();
  return (
    <thead className={cn('bg-muted/40 text-left text-muted-foreground', className)}>
      <tr>
        {columns.map(column => (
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
        'relative whitespace-nowrap px-4 py-3 font-medium',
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
          className="absolute inset-y-0 right-0 z-10 w-2 cursor-col-resize touch-none hover:bg-border"
          onPointerDown={onHandlePointerDown}
          onDoubleClick={() => resetColumn(columnId)}
          onKeyDown={onHandleKeyDown}
        />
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
  const { columnsById } = useResizableListTableContext();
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

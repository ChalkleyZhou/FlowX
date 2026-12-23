import type { ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { cn } from '../lib/utils';
import { FilterBar } from './FilterBar';

interface ListToolbarProps {
  search?: ReactNode;
  filters?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function ListToolbar({ search, filters, actions, className }: ListToolbarProps) {
  return (
    <div
      role="search"
      aria-label="列表查询"
      data-list-toolbar
      className={cn('mb-4 min-w-0 overflow-hidden rounded-lg border border-border bg-card', className)}
    >
      <div className="flex min-w-0 flex-col">
        {search || actions ? (
          <div className="flex min-w-0 flex-col gap-3 p-3 sm:flex-row sm:items-center">
            {search ? <div data-list-toolbar-search className="min-w-0 flex-1 sm:min-w-[240px]">{search}</div> : null}
            {actions ? <div data-list-toolbar-actions className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{actions}</div> : null}
          </div>
        ) : null}
        {filters ? (
          <div data-list-toolbar-filters className="flex min-w-0 flex-col gap-2 border-t border-border/70 bg-surface-subtle px-3 py-3 sm:flex-row sm:items-start">
            <div className="flex h-10 shrink-0 items-center gap-2 text-xs font-medium text-muted-foreground sm:w-24 sm:pt-0">
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              <span>筛选条件</span>
            </div>
            <FilterBar className="flex-1 border-0 bg-transparent p-0">
              {filters}
            </FilterBar>
          </div>
        ) : null}
      </div>
    </div>
  );
}

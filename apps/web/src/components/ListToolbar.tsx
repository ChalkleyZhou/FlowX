import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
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
      className={cn('mb-5 min-w-0', className)}
    >
      {search || actions ? (
        <div data-list-toolbar-search-row className={cn('flex min-w-0 flex-col gap-2.5 sm:flex-row sm:items-center', filters && 'border-b border-border pb-3')}>
          {search ? (
            <div data-list-toolbar-search className="relative min-w-0 flex-1 [&_input]:h-11 [&_input]:pl-10">
              <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              {search}
            </div>
          ) : null}
          {actions ? <div data-list-toolbar-actions className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{actions}</div> : null}
        </div>
      ) : null}
      {filters ? (
        <div data-list-toolbar-filters className="flex min-w-0 flex-col gap-2 pt-3 sm:flex-row sm:items-start">
          <span className="shrink-0 px-1 pt-2 text-xs font-medium text-muted-foreground sm:w-14">筛选</span>
          <FilterBar className="flex-1">
            {filters}
          </FilterBar>
        </div>
      ) : null}
    </div>
  );
}

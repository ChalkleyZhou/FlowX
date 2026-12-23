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
      {actions ? <div data-list-toolbar-actions className="mb-3 flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{actions}</div> : null}
      {search || filters ? (
        <div data-list-toolbar-filters className="min-w-0">
          <FilterBar>
            {search ? (
              <div data-list-toolbar-search className="relative min-w-0 w-full [&_input]:pl-10">
                <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                {search}
              </div>
            ) : null}
            {filters}
          </FilterBar>
        </div>
      ) : null}
    </div>
  );
}

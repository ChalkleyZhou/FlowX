import type { ReactNode } from 'react';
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
    <div className={cn('mb-4 min-w-0 rounded-md border border-border bg-surface-subtle p-2', className)}>
      <div className="flex min-w-0 flex-col gap-2">
        {search || actions ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {search ? <div className="w-[min(100%,440px)] min-w-0">{search}</div> : null}
            {actions}
          </div>
        ) : null}
        {filters ? (
          <FilterBar className="border-0 bg-transparent p-0">
            {filters}
          </FilterBar>
        ) : null}
      </div>
    </div>
  );
}

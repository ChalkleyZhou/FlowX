import type { ReactNode } from 'react';
import { cn } from '../lib/utils';

interface FilterBarProps {
  children: ReactNode;
  className?: string;
}

export function FilterBar({ children, className }: FilterBarProps) {
  return (
    <div
      className={cn(
        'grid w-full min-w-0 grid-cols-1 items-center gap-2 sm:grid-cols-[repeat(auto-fit,minmax(184px,1fr))]',
        '[&>*:not(button)]:min-w-0 [&>*:not(button)]:w-full',
        '[&>[data-list-query-actions]]:min-w-[184px]',
        '[&>button[role=combobox]]:w-full [&>button[role=combobox]]:min-w-0',
        '[&>button:not([role=combobox])]:w-auto [&>button:not([role=combobox])]:justify-self-start',
        className,
      )}
    >
      {children}
    </div>
  );
}

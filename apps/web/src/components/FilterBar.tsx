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
        'grid w-full min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,180px),1fr))] items-center gap-2 rounded-md border border-border bg-muted/60 p-2',
        '[&>*:not(button)]:min-w-0 [&>*:not(button)]:w-full',
        '[&>button[role=combobox]]:w-full [&>button[role=combobox]]:min-w-0',
        '[&>button:not([role=combobox])]:w-auto [&>button:not([role=combobox])]:justify-self-start',
        className,
      )}
    >
      {children}
    </div>
  );
}

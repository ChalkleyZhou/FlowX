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
        'flex w-full min-w-0 flex-wrap items-center gap-2 rounded-md border border-border bg-muted/60 p-2',
        '[&>*:not(button)]:min-w-0 [&>*:not(button)]:w-full [&>*:not(button)]:max-w-[320px] [&>*:not(button)]:flex-[1_1_220px]',
        '[&>button[role=combobox]]:w-full [&>button[role=combobox]]:min-w-0 [&>button[role=combobox]]:flex-[1_1_220px] [&>button[role=combobox]]:max-w-[320px]',
        '[&>button:not([role=combobox])]:w-auto [&>button:not([role=combobox])]:justify-self-start',
        className,
      )}
    >
      {children}
    </div>
  );
}

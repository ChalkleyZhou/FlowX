import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/utils';

export interface MultiSelectFilterOption {
  value: string;
  label: string;
}

export function MultiSelectFilter({ label, value, options, onChange, className, disabled = false }: {
  label: string;
  value: string[];
  options: MultiSelectFilterOption[];
  onChange: (value: string[]) => void;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape); };
  }, [open]);
  const selectedLabels = value.map(item => options.find(option => option.value === item)?.label ?? item);
  return <div ref={rootRef} className={cn('relative min-w-[160px]', className)}>
    <button type="button" className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-card px-3 py-2 text-left text-sm" aria-label={label} aria-expanded={open} aria-haspopup="dialog" disabled={disabled} onClick={() => setOpen(current => !current)}>
      <span className={cn('flex min-w-0 flex-1 items-center gap-1 overflow-hidden', value.length === 0 && 'text-muted-foreground')}>
        {value.length === 0 ? <span className="truncate">{label}</span> : <>{selectedLabels.slice(0, 2).map((item, index) => <span key={`${item}-${index}`} className="max-w-[9rem] truncate rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">{item}</span>)}{selectedLabels.length > 2 ? <span className="shrink-0 text-xs text-muted-foreground">+{selectedLabels.length - 2}</span> : null}</>}
      </span><ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
    </button>
    {open ? <div role="dialog" aria-label={label} className="absolute left-0 top-full z-50 mt-1 min-w-full overflow-hidden rounded-md border border-border bg-popover p-2 text-popover-foreground shadow-md">
      <div className="flex items-center justify-between border-b border-border px-2 pb-2 text-xs text-muted-foreground"><span>可多选</span>{value.length ? <button type="button" className="text-primary hover:underline" onClick={() => onChange([])}>清空</button> : null}</div>
      <div role="group" aria-label={`${label}选项`} className="max-h-64 overflow-y-auto pt-1">
        {options.map(option => { const checked = value.includes(option.value); return <button key={option.value} type="button" role="checkbox" aria-checked={checked} className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-accent" onClick={() => onChange(checked ? value.filter(item => item !== option.value) : [...value, option.value])}><span className="flex h-4 w-4 items-center justify-center rounded border border-input">{checked ? <Check className="h-3 w-3" aria-hidden="true" /> : null}</span><span>{option.label}</span></button>; })}
      </div>
    </div> : null}
  </div>;
}

import { ChevronDown, Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PageQuery, PageResult } from '../types';
import { cn } from '../lib/utils';
import { Spinner } from './ui/spinner';

type Option = { id: string; name: string };

export function PagedMultiSelect({ values, onValuesChange, loadPage, label, placeholder = '全部', disabled = false, className = '', scopeKey = '' }: {
  values: string[];
  onValuesChange: (values: string[]) => void;
  loadPage: (query: Required<Pick<PageQuery, 'page' | 'pageSize'>> & Pick<PageQuery, 'q'>) => Promise<PageResult<Option>>;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  scopeKey?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<Option[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [selectedOptions, setSelectedOptions] = useState<Option[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const loadRef = useRef(loadPage);
  loadRef.current = loadPage;
  const valuesKey = values.join(',');

  useEffect(() => { setItems([]); setPage(1); setQuery(''); setSelectedOptions([]); setOpen(false); }, [scopeKey]);
  useEffect(() => {
    const known = items.filter(item => values.includes(item.id));
    setSelectedOptions(current => [...current.filter(item => values.includes(item.id)), ...known.filter(item => !current.some(old => old.id === item.id))]);
  }, [items, valuesKey]);
  useEffect(() => {
    if (!values.length) return;
    let cancelled = false;
    void loadRef.current({ page: 1, pageSize: 100, q: undefined }).then(result => {
      if (cancelled) return;
      const known = result.items.filter(item => values.includes(item.id));
      setSelectedOptions(current => [...current.filter(item => values.includes(item.id)), ...known.filter(item => !current.some(old => old.id === item.id))]);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [scopeKey, valuesKey]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true); setError('');
    const timer = window.setTimeout(() => {
      void loadRef.current({ page, pageSize: 20, q: query.trim() || undefined }).then(result => {
        if (cancelled) return;
        setItems(current => page === 1 ? result.items : [...current, ...result.items.filter(item => !current.some(old => old.id === item.id))]);
        setTotalPages(result.totalPages);
      }).catch(cause => { if (!cancelled) setError(cause instanceof Error ? cause.message : '加载选项失败'); })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, query ? 250 : 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open, page, query, retry, scopeKey]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape); };
  }, [open]);
  function toggle(item: Option) {
    const next = values.includes(item.id) ? values.filter(value => value !== item.id) : [...values, item.id];
    if (!values.includes(item.id)) setSelectedOptions(current => current.some(old => old.id === item.id) ? current : [...current, item]);
    onValuesChange(next);
  }
  const labels = values.map(id => selectedOptions.find(item => item.id === id)?.name ?? id);
  return <div ref={rootRef} className={cn('relative min-w-[180px]', className)}>
    <button type="button" aria-label={label} aria-expanded={open} aria-haspopup="dialog" disabled={disabled} onClick={() => setOpen(value => !value)} className="flex h-10 w-full items-center gap-2 rounded-md border border-input bg-card px-3 py-2 text-left text-sm">
      <span className={cn('flex min-w-0 flex-1 items-center gap-1 overflow-hidden', values.length === 0 && 'text-muted-foreground')}>
        {values.length === 0 ? <span className="truncate">{placeholder}</span> : <>{labels.slice(0, 2).map((item, index) => <span key={`${item}-${index}`} className="max-w-[9rem] truncate rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">{item}</span>)}{labels.length > 2 ? <span className="shrink-0 text-xs text-muted-foreground">+{labels.length - 2}</span> : null}</>}
      </span><ChevronDown className={cn('h-4 w-4 shrink-0 opacity-50', open && 'rotate-180')} aria-hidden="true" />
    </button>
    {open ? <div role="dialog" aria-label={label} className="absolute left-0 top-full z-50 mt-1 w-full min-w-[16rem] overflow-hidden rounded-md border border-border bg-popover p-2 text-popover-foreground shadow-md">
      <input autoFocus aria-label={`${label}搜索`} value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} placeholder="搜索" className="mb-2 h-9 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-ring" />
      <div className="flex items-center justify-between border-b border-border px-2 pb-2 text-xs text-muted-foreground"><span>已选 {values.length} 个</span>{values.length ? <button type="button" className="text-primary hover:underline" onClick={() => onValuesChange([])}>清空</button> : null}</div>
      <div className="max-h-64 overflow-y-auto pt-1">
        {items.map(item => { const checked = values.includes(item.id); return <button key={item.id} type="button" role="checkbox" aria-checked={checked} className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-accent" onClick={() => toggle(item)}><span className="flex h-4 w-4 items-center justify-center rounded border border-input">{checked ? <Check className="h-3 w-3" aria-hidden="true" /> : null}</span><span className="truncate">{item.name}</span></button>; })}
        {loading ? <div role="status" className="flex justify-center py-4"><Spinner className="h-4 w-4" /></div> : null}
        {!loading && !error && !items.length ? <p className="px-2 py-4 text-center text-sm text-muted-foreground">没有匹配记录</p> : null}
        {error ? <p role="alert" className="px-2 py-2 text-sm text-destructive">{error}<button type="button" className="ml-2 underline" onClick={() => setRetry(value => value + 1)}>重试</button></p> : null}
      </div>
      {totalPages > 1 ? <div className="flex items-center justify-between border-t border-border pt-2 text-xs"><button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}>上一页</button><span>{page} / {totalPages}</span><button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={loading || page >= totalPages} onClick={() => setPage(value => value + 1)}>下一页</button></div> : null}
    </div> : null}
  </div>;
}

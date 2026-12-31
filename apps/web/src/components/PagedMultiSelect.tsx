import { ChevronDown, Check } from 'lucide-react';
import { useEffect, useRef, useState, type UIEvent, type WheelEvent } from 'react';
import type { PageQuery, PageResult } from '../types';
import { cn } from '../lib/utils';
import { Spinner } from './ui/spinner';

type Option = { id: string; name: string };

/** 搜索和后续页均按用户操作读取；已选项单独保留名称，便于连续勾选。 */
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
  const listRef = useRef<HTMLDivElement>(null);
  const loadRef = useRef(loadPage);
  loadRef.current = loadPage;
  const epoch = useRef(0);
  const pageRef = useRef(1);
  const pagesRef = useRef(1);
  const loadingRef = useRef(false);
  const valuesKey = values.join(',');
  pageRef.current = page;
  pagesRef.current = totalPages;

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
    if (!open) {
      loadingRef.current = false;
      return;
    }
    const version = ++epoch.current;
    loadingRef.current = true;
    setLoading(true); setError('');
    const timer = window.setTimeout(() => {
      void loadRef.current({ page, pageSize: 20, q: query.trim() || undefined }).then(result => {
        if (version !== epoch.current) return;
        setItems(current => page === 1 ? result.items : [...current, ...result.items.filter(item => !current.some(old => old.id === item.id))]);
        setTotalPages(result.totalPages);
      }).catch(cause => { if (version === epoch.current) setError(cause instanceof Error ? cause.message : '加载选项失败'); })
        .finally(() => { if (version === epoch.current) { loadingRef.current = false; setLoading(false); } });
    }, query ? 250 : 0);
    return () => { window.clearTimeout(timer); ++epoch.current; };
  }, [open, page, query, retry, scopeKey]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape); };
  }, [open]);

  function openMenu() {
    if (disabled) return;
    setQuery('');
    setPage(1);
    setItems([]);
    setOpen(true);
  }

  function toggle(item: Option) {
    const next = values.includes(item.id) ? values.filter(value => value !== item.id) : [...values, item.id];
    if (!values.includes(item.id)) setSelectedOptions(current => current.some(old => old.id === item.id) ? current : [...current, item]);
    onValuesChange(next);
  }

  function requestNextPage() {
    if (loadingRef.current || pageRef.current >= pagesRef.current) return;
    const next = pageRef.current + 1;
    loadingRef.current = true;
    pageRef.current = next;
    setPage(next);
  }

  function onListWheel(event: WheelEvent<HTMLDivElement>) {
    if (event.deltaY <= 0) return;
    const el = event.currentTarget;
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (el.scrollHeight <= el.clientHeight + 1 || remaining <= 24) requestNextPage();
  }

  function onListScroll(event: UIEvent<HTMLDivElement>) {
    const el = event.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight <= 24) requestNextPage();
  }

  const labels = values.map(id => selectedOptions.find(item => item.id === id)?.name ?? id);
  return <div ref={rootRef} className={cn('relative min-w-0 w-full', className)}>
    <button type="button" aria-label={label} aria-expanded={open} aria-haspopup="dialog" disabled={disabled} title={values.length ? labels.join('、') : placeholder} onClick={() => { if (open) setOpen(false); else openMenu(); }} className="flex h-10 w-full min-w-0 items-center gap-2 overflow-hidden rounded-md border border-input bg-card px-3 py-2 text-left text-sm">
      <span className={cn('min-w-0 flex-1 truncate', values.length === 0 && 'text-muted-foreground')}>
        {values.length === 0 ? placeholder : labels.join('、')}
      </span><ChevronDown className={cn('h-4 w-4 shrink-0 opacity-50', open && 'rotate-180')} aria-hidden="true" />
    </button>
    {open ? <div role="dialog" aria-label={label} className="absolute left-0 top-full z-50 mt-1 w-full min-w-[16rem] overflow-hidden rounded-md border border-border bg-popover p-2 text-popover-foreground shadow-md">
      <input autoFocus aria-label={`${label}搜索`} value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} placeholder="搜索" className="mb-2 h-9 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-ring" />
      <div className="flex items-center justify-between border-b border-border px-2 pb-2 text-xs text-muted-foreground"><span>已选 {values.length} 个</span>{values.length ? <button type="button" className="text-primary hover:underline" onClick={() => onValuesChange([])}>清空</button> : null}</div>
      <div ref={listRef} aria-label={`${label}选项`} className="max-h-64 overflow-y-auto pt-1" onWheel={onListWheel} onScroll={onListScroll}>
        {items.map(item => { const checked = values.includes(item.id); return <button key={item.id} type="button" role="checkbox" aria-checked={checked} className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-accent" onClick={() => toggle(item)}><span className="flex h-4 w-4 items-center justify-center rounded border border-input">{checked ? <Check className="h-3 w-3" aria-hidden="true" /> : null}</span><span className="truncate">{item.name}</span></button>; })}
        {loading && items.length > 0 ? <div role="status" className="flex justify-center py-2"><Spinner className="h-3.5 w-3.5" /><span className="sr-only">加载中</span></div> : null}
        {loading && items.length === 0 ? <div role="status" className="flex justify-center py-4"><Spinner className="h-4 w-4" /><span className="sr-only">加载中</span></div> : null}
        {!loading && !error && !items.length ? <p className="px-2 py-4 text-center text-sm text-muted-foreground">没有匹配记录</p> : null}
        {error ? <p role="alert" className="px-2 py-2 text-sm text-destructive">{error}<button type="button" className="ml-2 underline" onClick={() => setRetry(value => value + 1)}>重试</button></p> : null}
      </div>
    </div> : null}
  </div>;
}

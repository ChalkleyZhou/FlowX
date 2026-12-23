import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export function SortableTableHeader({ label, field, sortBy, sortOrder, onSort, className = '' }: {
  label: string;
  field: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  onSort: (field: string) => void;
  className?: string;
}) {
  const active = sortBy === field;
  return <th className={`whitespace-nowrap px-4 py-3 font-medium ${className}`}><button type="button" className="inline-flex items-center gap-1 hover:text-foreground" aria-label={`按${label}排序`} onClick={() => onSort(field)}><span>{label}</span>{active ? (sortOrder === 'asc' ? <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />) : <ArrowUpDown className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />}</button></th>;
}

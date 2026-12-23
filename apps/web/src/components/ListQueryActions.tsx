import { Button } from './ui/button';

export function ListQueryActions({
  onQuery,
  onClear,
  showClear = false,
}: {
  onQuery: () => void;
  onClear?: () => void;
  showClear?: boolean;
}) {
  return (
    <div className="flex min-w-[184px] flex-wrap items-center justify-end gap-2" data-list-query-actions>
      <Button type="button" variant="outline" onClick={onQuery}>查询</Button>
      {showClear && onClear ? <Button type="button" variant="outline" onClick={onClear}>清除筛选</Button> : null}
    </div>
  );
}

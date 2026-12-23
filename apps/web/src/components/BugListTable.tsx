import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ProjectLabelBadges } from './ProjectLabelBadges';
import { Badge } from './ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import type { Bug } from '../types';
import { formatBugStatus, formatPriority, formatSeverity } from '../utils/label-utils';
import { SortableTableHeader } from './SortableTableHeader';

const statusOptions = ['OPEN', 'CONFIRMED', 'REPRODUCING', 'FIXING', 'FIXED', 'VERIFIED', 'CLOSED', 'WONT_FIX'] as const;

function formatCreatedAt(value?: string) {
  if (!value) return '未记录';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '未记录';
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

export function BugListTable({
  items,
  returnTo,
  renderActions,
  onStatusChange,
  statusUpdatingId,
  sortBy = 'createdAt',
  sortOrder = 'desc',
  onSort,
}: {
  items: Bug[];
  returnTo: string;
  renderActions: (item: Bug) => ReactNode;
  onStatusChange: (item: Bug, status: string) => void;
  statusUpdatingId?: string | null;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSort?: (field: string) => void;
}) {
  const sort = onSort ?? (() => {});
  return (
    <table className="w-max min-w-full text-sm">
      <thead className="bg-muted/40 text-left text-muted-foreground">
        <tr>
          <SortableTableHeader label="缺陷" field="title" sortBy={sortBy} sortOrder={sortOrder} onSort={sort} />
          {['缺陷描述', '标签'].map(label => <th key={label} className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>)}
          <SortableTableHeader label="严重级别" field="severity" sortBy={sortBy} sortOrder={sortOrder} onSort={sort} />
          <SortableTableHeader label="优先级" field="priority" sortBy={sortBy} sortOrder={sortOrder} onSort={sort} />
          <SortableTableHeader label="状态" field="status" sortBy={sortBy} sortOrder={sortOrder} onSort={sort} />
          {['发布版本', '负责人', '工作区', '来源工作流'].map(label => <th key={label} className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>)}
          <SortableTableHeader label="创建时间" field="createdAt" sortBy={sortBy} sortOrder={sortOrder} onSort={sort} />
          <th className="sticky right-0 z-20 whitespace-nowrap border-l border-border bg-muted px-4 py-3 font-medium">操作</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => {
          const description = item.description.trim() || '未填写';
          const sourceWorkflow = item.workflowRun?.id ?? '未关联';
          return (
            <tr key={item.id} className="border-t border-border">
              <td className="whitespace-nowrap px-4 py-3 font-medium">
                <div className="flex min-w-[220px] flex-col gap-1">
                  <Link
                    to={`/bugs/${item.id}`}
                    state={{ returnTo }}
                    title={item.title}
                    className="block w-[240px] truncate text-foreground no-underline hover:text-primary"
                  >
                    {item.title}
                  </Link>
                  <span title={item.displayCode ?? item.id} className="block w-[240px] truncate text-xs font-normal text-muted-foreground">
                    {item.displayCode ?? item.id}
                  </span>
                </div>
              </td>
              <td className="px-4 py-3 text-muted-foreground"><span className="block w-[320px] truncate" title={description}>{description}</span></td>
              <td className="max-w-80 px-4 py-3"><ProjectLabelBadges labels={item.labels} /></td>
              <td className="whitespace-nowrap px-4 py-3"><Badge variant="destructive">{formatSeverity(item.severity)}</Badge></td>
              <td className="whitespace-nowrap px-4 py-3">{formatPriority(item.priority)}</td>
              <td className="whitespace-nowrap px-4 py-3">
                <Select value={item.status} onValueChange={(value) => onStatusChange(item, value)} disabled={statusUpdatingId === item.id}>
                  <SelectTrigger className="h-8 w-[112px] px-3 text-xs" aria-label={`修改缺陷状态：${item.title}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((status) => <SelectItem key={status} value={status}>{formatBugStatus(status)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </td>
              <td className="whitespace-nowrap px-4 py-3"><span className="block max-w-[180px] truncate" title={item.version?.name ?? '未挂版本'}>{item.version?.name ?? '未挂版本'}</span></td>
              <td className="whitespace-nowrap px-4 py-3"><span className="block max-w-[120px] truncate" title={item.ownerUser?.displayName ?? '未指定'}>{item.ownerUser?.displayName ?? '未指定'}</span></td>
              <td className="whitespace-nowrap px-4 py-3"><span className="block max-w-[140px] truncate" title={item.workspace?.name ?? '未绑定工作区'}>{item.workspace?.name ?? '未绑定工作区'}</span></td>
              <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                {item.workflowRun?.id ? <Link className="text-primary hover:underline" to={`/workflow-runs/${item.workflowRun.id}`}>查看来源流程</Link> : sourceWorkflow}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-muted-foreground"><time dateTime={item.createdAt}>{formatCreatedAt(item.createdAt)}</time></td>
              <td className="sticky right-0 z-10 whitespace-nowrap border-l border-t border-border bg-card px-4 py-3"><div className="flex flex-nowrap gap-2">{renderActions(item)}</div></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

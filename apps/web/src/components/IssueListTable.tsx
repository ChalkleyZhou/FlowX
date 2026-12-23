import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ProjectLabelBadges } from './ProjectLabelBadges';
import { SortableTableHeader } from './SortableTableHeader';
import { Badge } from './ui/badge';
import type { Issue } from '../types';
import { formatIssueStatus, formatPriority } from '../utils/label-utils';

function statusVariant(status: string) {
  if (['RESOLVED', 'CLOSED'].includes(status)) return 'success' as const;
  if (status === 'IN_PROGRESS') return 'warning' as const;
  return 'default' as const;
}

function formatCreatedAt(value?: string | null) {
  if (!value) return '未记录';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '未记录' : date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

export function IssueListTable({ items, returnTo, renderActions, sortBy = 'createdAt', sortOrder = 'desc', onSort }: {
  items: Issue[];
  returnTo: string;
  renderActions: (item: Issue) => ReactNode;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSort?: (field: string) => void;
}) {
  const sort = onSort ?? (() => {});
  return <table className="w-max min-w-full text-sm">
    <thead className="bg-muted/40 text-left text-muted-foreground"><tr>
      <SortableTableHeader label="问题" field="title" sortBy={sortBy} sortOrder={sortOrder} onSort={sort} />
      {['问题描述', '标签'].map(label => <th key={label} className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>)}
      <SortableTableHeader label="优先级" field="priority" sortBy={sortBy} sortOrder={sortOrder} onSort={sort} />
      <SortableTableHeader label="状态" field="status" sortBy={sortBy} sortOrder={sortOrder} onSort={sort} />
      {['负责人', '工作区', '来源工作流'].map(label => <th key={label} className="whitespace-nowrap px-4 py-3 font-medium">{label}</th>)}
      <SortableTableHeader label="创建时间" field="createdAt" sortBy={sortBy} sortOrder={sortOrder} onSort={sort} />
      <th className="sticky right-0 z-20 whitespace-nowrap border-l border-border bg-muted px-4 py-3 font-medium">操作</th>
    </tr></thead>
    <tbody>{items.map(item => <tr key={item.id} className="border-t border-border">
      <td className="whitespace-nowrap px-4 py-3 font-medium"><div className="flex min-w-[220px] flex-col gap-1"><Link to={`/work-items/${item.id}`} state={{ returnTo }} title={item.title} className="block w-[240px] truncate text-foreground no-underline hover:text-primary">{item.title}</Link><span className="block w-[240px] truncate text-xs font-normal text-muted-foreground">{item.displayCode ?? item.id}</span></div></td>
      <td className="px-4 py-3 text-muted-foreground"><span className="block w-[320px] truncate" title={item.description}>{item.description.trim() || '未填写'}</span></td>
      <td className="max-w-80 px-4 py-3"><ProjectLabelBadges labels={item.labels} /></td>
      <td className="whitespace-nowrap px-4 py-3">{formatPriority(item.priority)}</td>
      <td className="whitespace-nowrap px-4 py-3"><Badge variant={statusVariant(item.status)}>{formatIssueStatus(item.status)}</Badge></td>
      <td className="whitespace-nowrap px-4 py-3">{item.ownerUser?.displayName ?? '未指定'}</td>
      <td className="whitespace-nowrap px-4 py-3">{item.workspace?.name ?? '未绑定工作区'}</td>
      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{item.sourceWorkflowRun?.id ? <Link className="text-primary hover:underline" to={`/workflow-runs/${item.sourceWorkflowRun.id}`}>查看来源流程</Link> : '未关联'}</td>
      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground"><time dateTime={item.createdAt}>{formatCreatedAt(item.createdAt)}</time></td>
      <td className="sticky right-0 z-10 whitespace-nowrap border-l border-t border-border bg-card px-4 py-3"><div className="flex flex-nowrap gap-2">{renderActions(item)}</div></td>
    </tr>)}</tbody>
  </table>;
}

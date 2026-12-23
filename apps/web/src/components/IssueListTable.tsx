import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ProjectLabelBadges } from './ProjectLabelBadges';
import { Badge } from './ui/badge';
import type { Issue } from '../types';
import { formatIssueStatus, formatPriority } from '../utils/label-utils';
import {
  ResizableListTable,
  ResizableListTableCell,
  ResizableListTableHeaderRow,
  type ResizableListColumn,
} from './ResizableListTable';

const issueListColumns: ResizableListColumn[] = [
  { id: 'title', label: '问题', defaultWidth: 272, minWidth: 160, sortField: 'title' },
  { id: 'description', label: '问题描述', defaultWidth: 352, minWidth: 140 },
  { id: 'labels', label: '标签', defaultWidth: 200, minWidth: 120 },
  { id: 'priority', label: '优先级', defaultWidth: 96, minWidth: 88, sortField: 'priority' },
  { id: 'status', label: '状态', defaultWidth: 112, minWidth: 96, sortField: 'status' },
  { id: 'owner', label: '负责人', defaultWidth: 120, minWidth: 96 },
  { id: 'workspace', label: '工作区', defaultWidth: 140, minWidth: 112 },
  { id: 'workflow', label: '来源工作流', defaultWidth: 148, minWidth: 120 },
  { id: 'createdAt', label: '创建时间', defaultWidth: 120, minWidth: 108, sortField: 'createdAt' },
  { id: 'actions', label: '操作', defaultWidth: 120, minWidth: 96, sticky: true },
];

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
  return (
    <ResizableListTable storageKey="issues" columns={issueListColumns} sortBy={sortBy} sortOrder={sortOrder} onSort={sort}>
      <ResizableListTableHeaderRow />
      <tbody>
        {items.map(item => (
          <tr key={item.id} className="border-t border-border">
            <ResizableListTableCell columnId="title" className="font-medium">
              <div className="flex min-w-0 flex-col gap-1">
                <Link to={`/work-items/${item.id}`} state={{ returnTo }} title={item.title} className="block min-w-0 truncate text-foreground no-underline hover:text-primary">{item.title}</Link>
                <span className="block min-w-0 truncate text-xs font-normal text-muted-foreground">{item.displayCode ?? item.id}</span>
              </div>
            </ResizableListTableCell>
            <ResizableListTableCell columnId="description" className="text-muted-foreground">
              <span className="block min-w-0 truncate" title={item.description}>{item.description.trim() || '未填写'}</span>
            </ResizableListTableCell>
            <ResizableListTableCell columnId="labels"><ProjectLabelBadges labels={item.labels} /></ResizableListTableCell>
            <ResizableListTableCell columnId="priority">{formatPriority(item.priority)}</ResizableListTableCell>
            <ResizableListTableCell columnId="status"><Badge variant={statusVariant(item.status)}>{formatIssueStatus(item.status)}</Badge></ResizableListTableCell>
            <ResizableListTableCell columnId="owner">{item.ownerUser?.displayName ?? '未指定'}</ResizableListTableCell>
            <ResizableListTableCell columnId="workspace">{item.workspace?.name ?? '未绑定工作区'}</ResizableListTableCell>
            <ResizableListTableCell columnId="workflow" className="text-muted-foreground">{item.sourceWorkflowRun?.id ? <Link className="text-primary hover:underline" to={`/workflow-runs/${item.sourceWorkflowRun.id}`}>查看来源流程</Link> : '未关联'}</ResizableListTableCell>
            <ResizableListTableCell columnId="createdAt" className="text-muted-foreground"><time dateTime={item.createdAt}>{formatCreatedAt(item.createdAt)}</time></ResizableListTableCell>
            <ResizableListTableCell columnId="actions"><div className="flex flex-nowrap gap-2">{renderActions(item)}</div></ResizableListTableCell>
          </tr>
        ))}
      </tbody>
    </ResizableListTable>
  );
}

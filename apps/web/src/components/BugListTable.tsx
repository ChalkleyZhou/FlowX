import { VerifierCell, verifierColumn } from './BugVerifier';
import { WorkItemDateTime } from './WorkItemAuditInfo';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ProjectLabelBadges } from './ProjectLabelBadges';
import { PriorityBadge, SeverityBadge, statusSelectClassName } from './WorkItemBadges';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import type { Bug } from '../types';
import { formatBugStatus } from '../utils/label-utils';
import {
  ResizableListTable,
  ResizableListTableCell,
  ResizableListTableHeaderRow,
  type ResizableListColumn,
} from './ResizableListTable';

const statusOptions = ['OPEN', 'CONFIRMED', 'REPRODUCING', 'FIXING', 'FIXED', 'VERIFIED', 'CLOSED', 'WONT_FIX'] as const;

export const BUG_LIST_STORAGE_KEY = 'bugs';

export const bugListColumns: ResizableListColumn[] = [
  { id: 'title', label: '缺陷', defaultWidth: 272, minWidth: 160, sortField: 'title' },
  { id: 'description', label: '缺陷描述', defaultWidth: 352, minWidth: 140 },
  { id: 'labels', label: '标签', defaultWidth: 200, minWidth: 120 },
  { id: 'severity', label: '严重级别', defaultWidth: 112, minWidth: 96, sortField: 'severity' },
  { id: 'priority', label: '优先级', defaultWidth: 96, minWidth: 88, sortField: 'priority' },
  { id: 'status', label: '状态', defaultWidth: 148, minWidth: 128, sortField: 'status' },
  { id: 'version', label: '发布版本', defaultWidth: 160, minWidth: 112 },
  { id: 'owner', label: '负责人', defaultWidth: 120, minWidth: 96 },
  verifierColumn,
  { id: 'workspace', label: '工作区', defaultWidth: 140, minWidth: 112 },
  { id: 'workflow', label: '来源工作流', defaultWidth: 148, minWidth: 120 },
  { id: 'createdAt', label: '创建时间', defaultWidth: 120, minWidth: 108, sortField: 'createdAt' },
  { id: 'updatedAt', label: '更新时间', defaultWidth: 168, minWidth: 112, sortField: 'updatedAt' },
  { id: 'actions', label: '操作', defaultWidth: 200, minWidth: 148, sticky: true },
];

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
    <ResizableListTable storageKey={BUG_LIST_STORAGE_KEY} columns={bugListColumns} sortBy={sortBy} sortOrder={sortOrder} onSort={sort}>
      <ResizableListTableHeaderRow />
      <tbody>
        {items.map((item) => {
          const description = item.description.trim() || '未填写';
          const sourceWorkflow = item.workflowRun?.id ?? '未关联';
          return (
            <tr key={item.id} className="border-t border-border">
              <ResizableListTableCell columnId="title" className="font-medium">
                <div className="flex min-w-0 flex-col gap-1">
                  <Link
                    to={`/bugs/${item.id}`}
                    state={{ returnTo }}
                    title={item.title}
                    className="block min-w-0 truncate text-foreground no-underline hover:text-primary"
                  >
                    {item.title}
                  </Link>
                  <span title={item.displayCode ?? item.id} className="block min-w-0 truncate text-xs font-normal text-muted-foreground">
                    {item.displayCode ?? item.id}
                  </span>
                </div>
              </ResizableListTableCell>
              <ResizableListTableCell columnId="description" className="text-muted-foreground">
                <span className="block min-w-0 truncate" title={description}>{description}</span>
              </ResizableListTableCell>
              <ResizableListTableCell columnId="labels"><ProjectLabelBadges labels={item.labels} /></ResizableListTableCell>
              <ResizableListTableCell columnId="severity"><SeverityBadge severity={item.severity} /></ResizableListTableCell>
              <ResizableListTableCell columnId="priority"><PriorityBadge priority={item.priority} /></ResizableListTableCell>
              <ResizableListTableCell columnId="status">
                <Select value={item.status} onValueChange={(value) => onStatusChange(item, value)} disabled={statusUpdatingId === item.id}>
                  <SelectTrigger className={statusSelectClassName(item.status)} aria-label={`修改缺陷状态：${item.title}`}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((status) => <SelectItem key={status} value={status}>{formatBugStatus(status)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </ResizableListTableCell>
              <ResizableListTableCell columnId="version"><span className="block min-w-0 truncate" title={item.version?.name ?? '未挂版本'}>{item.version?.name ?? '未挂版本'}</span></ResizableListTableCell>
              <ResizableListTableCell columnId="owner"><span className="block min-w-0 truncate" title={item.ownerUser?.displayName ?? '未指定'}>{item.ownerUser?.displayName ?? '未指定'}</span></ResizableListTableCell>
              <VerifierCell item={item} />
              <ResizableListTableCell columnId="workspace"><span className="block min-w-0 truncate" title={item.workspace?.name ?? '未绑定工作区'}>{item.workspace?.name ?? '未绑定工作区'}</span></ResizableListTableCell>
              <ResizableListTableCell columnId="workflow" className="text-muted-foreground">
                {item.workflowRun?.id ? <Link className="text-primary hover:underline" to={`/workflow-runs/${item.workflowRun.id}`}>查看来源流程</Link> : sourceWorkflow}
              </ResizableListTableCell>
              <ResizableListTableCell columnId="createdAt" className="text-muted-foreground"><time dateTime={item.createdAt}>{formatCreatedAt(item.createdAt)}</time></ResizableListTableCell>
              <ResizableListTableCell columnId="updatedAt" className="text-muted-foreground"><WorkItemDateTime value={item.updatedAt} /></ResizableListTableCell>
              <ResizableListTableCell columnId="actions"><div className="flex flex-nowrap gap-2">{renderActions(item)}</div></ResizableListTableCell>
            </tr>
          );
        })}
      </tbody>
    </ResizableListTable>
  );
}

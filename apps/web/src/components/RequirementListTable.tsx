import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ProjectLabelBadges } from './ProjectLabelBadges';
import { Badge } from './ui/badge';
import type { Requirement } from '../types';
import { formatPriority, formatWorkItemStatus } from '../utils/label-utils';
import {
  ResizableListTable,
  ResizableListTableCell,
  ResizableListTableHeaderRow,
  type ResizableListColumn,
} from './ResizableListTable';

function formatCreatedAt(value?: string | null) {
  if (!value) return '未记录';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '未记录';
  return date.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

function statusVariant(status?: string | null) {
  if (['DONE', 'FIXED', 'RESOLVED', 'VERIFIED'].includes(status ?? '')) return 'success' as const;
  if (['IN_PROGRESS', 'FIXING'].includes(status ?? '')) return 'warning' as const;
  if (['OPEN', 'CONFIRMED'].includes(status ?? '')) return 'default' as const;
  return 'secondary' as const;
}

export function RequirementListTable({
  items,
  renderActions,
  onOpen,
  returnTo,
  personColumn = 'creator',
  sortBy = 'createdAt',
  sortOrder = 'desc',
  onSort,
}: {
  items: Requirement[];
  renderActions: (item: Requirement) => ReactNode;
  onOpen?: (item: Requirement) => void;
  returnTo?: string;
  personColumn?: 'creator' | 'owner';
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSort?: (field: string) => void;
}) {
  const personLabel = personColumn === 'owner' ? '负责人' : '创建人';
  const columns: ResizableListColumn[] = [
    { id: 'title', label: '需求', defaultWidth: 272, minWidth: 160, sortField: 'title' },
    { id: 'description', label: '需求描述', defaultWidth: 352, minWidth: 140 },
    { id: 'labels', label: '标签', defaultWidth: 200, minWidth: 120 },
    { id: 'priority', label: '优先级', defaultWidth: 96, minWidth: 88, sortField: 'priority' },
    { id: 'status', label: '状态', defaultWidth: 112, minWidth: 96, sortField: 'status' },
    { id: 'version', label: '规划版本', defaultWidth: 160, minWidth: 112 },
    { id: 'person', label: personLabel, defaultWidth: 120, minWidth: 96 },
    { id: 'createdAt', label: '创建时间', defaultWidth: 120, minWidth: 108, sortField: 'createdAt' },
    { id: 'actions', label: '操作', defaultWidth: 220, minWidth: 148, sticky: true },
  ];
  return (
    <ResizableListTable storageKey="requirements" columns={columns} sortBy={sortBy} sortOrder={sortOrder} onSort={onSort ?? (() => {})}>
      <ResizableListTableHeaderRow />
      <tbody>
        {items.map((item) => {
          const description = item.description.trim() || '未填写';
          const version = item.version?.name ?? '未分配';
          const person = personColumn === 'owner'
            ? item.ownerUser?.displayName?.trim() || '未指定'
            : item.createdByName?.trim() || '未记录';
          return (
            <tr key={item.id} className="border-t border-border">
              <ResizableListTableCell columnId="title" className="font-medium">
                <div className="flex min-w-0 flex-col gap-1">
                  {onOpen ? (
                    <button type="button" title={item.title} className="block min-w-0 truncate text-left text-foreground hover:text-primary" onClick={() => onOpen(item)}>{item.title}</button>
                  ) : (
                    <Link to={`/work-items/${item.id}`} state={returnTo ? { returnTo } : undefined} title={item.title} className="block min-w-0 truncate text-foreground no-underline hover:text-primary">{item.title}</Link>
                  )}
                  <span title={item.displayCode ?? item.id} className="block min-w-0 truncate text-xs font-normal text-muted-foreground">{item.displayCode ?? item.id}</span>
                  {item.prototypeImport && item.prototypeImport.status !== 'CONFIRMED' ? (
                    <Badge variant="warning">{item.prototypeImport.status === 'FAILED' ? '导入失败' : '原型导入中'}</Badge>
                  ) : null}
                </div>
              </ResizableListTableCell>
              <ResizableListTableCell columnId="description" className="text-muted-foreground">
                <span className="block min-w-0 truncate" title={description}>{description}</span>
              </ResizableListTableCell>
              <ResizableListTableCell columnId="labels"><ProjectLabelBadges labels={item.labels} /></ResizableListTableCell>
              <ResizableListTableCell columnId="priority">{formatPriority(item.priority)}</ResizableListTableCell>
              <ResizableListTableCell columnId="status"><Badge variant={statusVariant(item.status)}>{formatWorkItemStatus(item.status)}</Badge></ResizableListTableCell>
              <ResizableListTableCell columnId="version"><span className="block min-w-0 truncate" title={version}>{version}</span></ResizableListTableCell>
              <ResizableListTableCell columnId="person"><span className="block min-w-0 truncate" title={person}>{person}</span></ResizableListTableCell>
              <ResizableListTableCell columnId="createdAt" className="text-muted-foreground"><time dateTime={item.createdAt ?? undefined}>{formatCreatedAt(item.createdAt)}</time></ResizableListTableCell>
              <ResizableListTableCell columnId="actions">
                <div className="flex flex-nowrap gap-2">{renderActions(item)}</div>
              </ResizableListTableCell>
            </tr>
          );
        })}
      </tbody>
    </ResizableListTable>
  );
}

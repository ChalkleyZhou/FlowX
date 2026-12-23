import { useEffect, useState } from 'react';
import { api } from '../api';
import { useListPage } from '../hooks/use-list-page';
import { ListPagination } from './ListPagination';
import { ResizableListColumnSettingsSlot, ResizableListTable, ResizableListTableCell, ResizableListTableHeaderRow, ResizableListWorkspace, type ResizableListColumn } from './ResizableListTable';
import { PagedSelect } from './PagedSelect';
import { ScheduleAssignmentDialog } from './ScheduleAssignmentDialog';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader } from './ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { SectionHeading } from './ui/section-heading';
import { Spinner } from './ui/spinner';
import { useToast } from './ui/toast';
import type { Requirement, RequirementAssignment } from '../types';
import { displayEstimatedDays } from '../utils/business-days';
import { formatAssignmentRole, formatPlanningStatus, formatPriority } from '../utils/label-utils';

const scheduleColumns: ResizableListColumn[] = [
  { id: 'member', label: '成员', defaultWidth: 160, minWidth: 112 },
  { id: 'role', label: '角色', defaultWidth: 120, minWidth: 96 },
  { id: 'period', label: '计划周期', defaultWidth: 240, minWidth: 160 },
  { id: 'days', label: '人天', defaultWidth: 88, minWidth: 72 },
  { id: 'actions', label: '操作', defaultWidth: 160, minWidth: 140, sticky: true },
];
const PRIORITY_OPTIONS = ['LOW', 'MEDIUM', 'HIGH'] as const;
const PLANNING_OPTIONS = ['UNSCHEDULED', 'SCHEDULED', 'IN_PROGRESS', 'DONE'] as const;
const UNVERSIONED = '';

interface RequirementSchedulingPanelProps {
  requirement: Requirement;
  onChanged: () => Promise<void> | void;
}

export function RequirementSchedulingPanel({ requirement, onChanged }: RequirementSchedulingPanelProps) {
  const toast = useToast();
  const list = useListPage(query => api.getRequirementAssignments(requirement.id, query), { requirementId: requirement.id }, { pageKey: 'assignmentsPage' });
  const assignments = list.items;
  const loading = list.loading;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RequirementAssignment | null>(null);
  const [priority, setPriority] = useState(requirement.priority ?? 'MEDIUM');
  const [planningStatus, setPlanningStatus] = useState(requirement.planningStatus ?? 'UNSCHEDULED');
  const [versionId, setVersionId] = useState(requirement.versionId ?? UNVERSIONED);
  const totalEstimatedDays = list.summary?.estimatedDays ?? 0;
  const refreshAssignments = list.refresh;

  useEffect(() => {
    setPriority(requirement.priority ?? 'MEDIUM');
    setPlanningStatus(requirement.planningStatus ?? 'UNSCHEDULED');
    setVersionId(requirement.versionId ?? UNVERSIONED);
  }, [requirement]);

  function openCreateDialog() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEditDialog(assignment: RequirementAssignment) {
    setEditing(assignment);
    setDialogOpen(true);
  }

  async function savePlanningMeta(
    nextPriority = priority,
    nextPlanningStatus = planningStatus,
    nextVersionId = versionId,
  ) {
    await api.updateRequirement(requirement.id, {
      priority: nextPriority,
      planningStatus: nextPlanningStatus,
      versionId: nextVersionId === UNVERSIONED ? null : nextVersionId,
    });
    await onChanged();
  }

  async function handleAssignmentSaved() {
    await refreshAssignments();
    await onChanged();
  }

  async function handleDelete(assignmentId: string) {
    try {
      await api.deleteRequirementAssignment(requirement.id, assignmentId);
      await refreshAssignments();
      await onChanged();
      toast.success('排期已删除');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除排期失败');
    }
  }

  return (
    <ResizableListWorkspace>
    <Card id="scheduling" className="rounded-md border border-border bg-card scroll-mt-6">
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionHeading
            eyebrow="Scheduling"
            title="人员排期"
            description="按成员配置计划周期，工时将按工作日从起止日期自动推算。"
          />
          <div className="flex items-center gap-2">
            <ResizableListColumnSettingsSlot />
            <Button onClick={openCreateDialog}>添加排期</Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5 p-5 pt-0">
        <div className="grid gap-4 md:grid-cols-4">
          <div className="space-y-2">
            <label className="text-sm font-semibold text-foreground">优先级</label>
            <Select
              value={priority}
              onValueChange={(value) => {
                setPriority(value);
                void savePlanningMeta(value, planningStatus);
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITY_OPTIONS.map((item) => (
                  <SelectItem key={item} value={item}>
                    {formatPriority(item)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-semibold text-foreground">排期状态</label>
            <Select
              value={planningStatus}
              onValueChange={(value) => {
                setPlanningStatus(value);
                void savePlanningMeta(priority, value);
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PLANNING_OPTIONS.map((item) => (
                  <SelectItem key={item} value={item}>
                    {formatPlanningStatus(item)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-semibold text-foreground">发布版本</label>
            <PagedSelect value={versionId} selectedLabel={versionId === requirement.versionId ? requirement.version?.name : undefined}
              label="发布版本" placeholder="不挂版本" allowClear emptyLabel="不挂版本" scopeKey={requirement.project.id}
              loadPage={query => api.listProjectVersions(requirement.project.id, query)}
              onValueChange={value => { setVersionId(value); void savePlanningMeta(priority, planningStatus, value); }} />
          </div>
          <div className="flex flex-col justify-end">
            <p className="text-sm text-muted-foreground">
              合计预估 <span className="font-semibold text-foreground">{totalEstimatedDays}</span> 人天
            </p>
          </div>
        </div>

        {list.error ? <div role="alert">{list.error}<Button variant="outline" onClick={list.refresh}>重试排期</Button></div> : null}
        {loading && assignments.length === 0 ? (
          <div className="flex min-h-24 items-center justify-center">
            <Spinner className="h-6 w-6" />
          </div>
        ) : assignments.length > 0 ? (
          <div className="overflow-x-auto rounded-md border border-border">
            <ResizableListTable storageKey="requirement-schedule" columns={scheduleColumns}>
              <ResizableListTableHeaderRow />
              <tbody>
                {assignments.map((assignment) => (
                  <tr key={assignment.id} className="border-t border-border">
                    <ResizableListTableCell columnId="member" className="text-foreground">{assignment.user?.displayName ?? assignment.userId}</ResizableListTableCell>
                    <ResizableListTableCell columnId="role">
                      <Badge variant="outline">{formatAssignmentRole(assignment.role)}</Badge>
                    </ResizableListTableCell>
                    <ResizableListTableCell columnId="period" className="text-muted-foreground">
                      {assignment.plannedStartDate} ~ {assignment.plannedEndDate}
                    </ResizableListTableCell>
                    <ResizableListTableCell columnId="days" className="text-foreground">{displayEstimatedDays(assignment)}</ResizableListTableCell>
                    <ResizableListTableCell columnId="actions">
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => openEditDialog(assignment)}>
                          编辑
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => void handleDelete(assignment.id)}>
                          删除
                        </Button>
                      </div>
                    </ResizableListTableCell>
                  </tr>
                ))}
              </tbody>
            </ResizableListTable>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">还没有配置人员排期，添加后会自动标记为已排期。</p>
        )}
        <ListPagination page={list.page} pageSize={list.pageSize} total={list.total} loading={loading} onPageChange={list.onPageChange} />
      </CardContent>

      <ScheduleAssignmentDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        fixedRequirementId={requirement.id}
        fixedRequirementTitle={requirement.title}
        onSaved={handleAssignmentSaved}
      />
    </Card>
    </ResizableListWorkspace>
  );
}

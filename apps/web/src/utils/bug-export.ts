import type { BugExportItem } from '../types';
import { formatBugStatus, formatPriority, formatSeverity } from './label-utils';
import { formatListExportDateTime, type ListExportField } from './list-export';

export const MAX_BUG_EXPORT_ROWS = 10000;

const LIST_GROUP = '列表字段';
const EXTRA_GROUP = '补充字段';

function memberNames(item: BugExportItem, role: string) {
  return item.members.filter(member => member.role === role).map(member => member.user.displayName || member.user.id).join('、');
}

function reproductionSteps(value: unknown) {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return '';
  return value.filter((step): step is string => typeof step === 'string' && Boolean(step.trim())).map((step, index) => `${index + 1}. ${step}`).join('\n');
}

export function createBugExportFields(origin: string): ListExportField<BugExportItem>[] {
  const link = (path: string, id?: string | null) => id ? `${origin}${path}/${encodeURIComponent(id)}` : '';
  const list = (id: string, label: string, value: ListExportField<BugExportItem>['value'], width?: number, columnId = id): ListExportField<BugExportItem> => ({ id, label, group: LIST_GROUP, columnId, width, value });
  const extra = (id: string, label: string, value: ListExportField<BugExportItem>['value'], width?: number): ListExportField<BugExportItem> => ({ id, label, group: EXTRA_GROUP, width, value });
  return [
    list('displayCode', '编号', item => item.displayCode || item.id, 12, 'title'),
    list('title', '标题', item => item.title, 40),
    list('description', '缺陷描述', item => item.description, 60),
    list('labels', '标签', item => item.labels.map(label => label.name).join('、'), 20),
    list('severity', '严重级别', item => item.severity ? formatSeverity(item.severity) : '', 10),
    list('priority', '优先级', item => item.priority ? formatPriority(item.priority) : '', 10),
    list('status', '状态', item => formatBugStatus(item.status), 10),
    list('version', '发布版本', item => item.version?.name),
    list('owner', '负责人', item => item.ownerUser ? item.ownerUser.displayName || item.ownerUser.id : '', 12),
    list('verifier', '验证者', item => memberNames(item, 'VERIFIER'), 12),
    list('workspace', '工作区', item => item.workspace?.name),
    list('workflow', '来源工作流', item => link('/workflow-runs', item.workflowRun?.id), 40),
    list('createdAt', '创建时间', item => formatListExportDateTime(item.createdAt), 20),
    extra('project', '所属项目', item => item.project?.name),
    extra('participants', '参与人', item => memberNames(item, 'PARTICIPANT'), 20),
    extra('creator', '创建者', item => item.creatorName, 12),
    extra('updatedAt', '更新时间', item => formatListExportDateTime(item.updatedAt), 20),
    extra('branchName', '分支', item => item.branchName, 20),
    extra('expectedBehavior', '预期行为', item => item.expectedBehavior, 40),
    extra('actualBehavior', '实际行为', item => item.actualBehavior, 40),
    extra('reproductionSteps', '复现步骤', item => reproductionSteps(item.reproductionSteps), 40),
    extra('resolution', '处理结论', item => item.resolution, 40),
    extra('remark', '备注', item => item.remark, 30),
    extra('sourceUrl', '外部来源链接', item => item.sourceUrl, 40),
    extra('fixWorkflow', '修复工作流', item => link('/workflow-runs', item.fixWorkflowRun?.id), 40),
    extra('link', '缺陷链接', item => link('/bugs', item.id), 40),
  ];
}

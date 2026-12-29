import type { ProjectLabelSummary } from './project-labels.js';
export const WORK_ITEM_KINDS = ['REQUIREMENT', 'ISSUE', 'BUG'] as const;
export type WorkItemKind = (typeof WORK_ITEM_KINDS)[number];

export interface WorkItemRef {
  id: string;
  projectId: string;
  versionId: string | null;
  kind: WorkItemKind;
  title: string;
  status: string;
  labels?: ProjectLabelSummary[];
}

export interface ExecutionItemRef {
  id: string;
  executionPlanId: string;
  title: string;
  target: string;
  status: string;
  ownerUserId: string | null;
  required?: boolean;
  dependsOnIds?: string[];
  blockedReason?: string | null;
  cancelReason?: string | null;
  completionEvidence?: Record<string, unknown> | null;
  executionSessionId?: string | null;
}

export interface ClaimExecutionItemInput {
  claimKey: string;
}

export interface CompleteExecutionItemInput {
  claimKey: string;
  summary?: string;
  evidence?: Record<string, unknown>;
}

export interface WorkflowPositionExecutionItemRef {
  id: string;
  title: string;
  status: string;
  target: string;
  ownerUserId: string | null;
}

export interface WorkflowPositionRepositoryRef {
  workflowRepositoryId: string;
  repositoryId: string | null;
  name: string;
  url: string;
  baseBranch: string;
  workingBranch: string;
}

/** 领取执行项或读取本人执行上下文时返回的本地交接信息。 */
export interface ExecutionItemHandoff {
  workflowRunId: string;
  status: string;
  executionSessionId: string;
  workItem: { id: string; kind: string; title: string; description: string; acceptanceCriteria: string };
  executionItem: { id: string; title: string; description: string };
  repositories: Array<WorkflowPositionRepositoryRef & {
    checkout: { fetch: string; checkout: string; push: string };
    suggestedCommitMessage: string;
  }>;
}

export interface ClaimExecutionItemResult extends ExecutionItemRef {
  executionSessionId: string;
  handoff?: ExecutionItemHandoff;
}

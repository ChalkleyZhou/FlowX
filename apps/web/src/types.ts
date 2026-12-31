import type { ProjectLabelColor, ProjectLabelSummary } from '@flowx-ai/protocol';
export type { ProjectLabelColor, ProjectLabelSummary } from '@flowx-ai/protocol';

export interface ProjectLabel extends ProjectLabelSummary { projectId: string; updatedAt: string; workItemCount: number; }

export type { PageQuery, PageResult } from '@flowx-ai/protocol';
export interface RequirementScheduleSummary {
  assignmentCount: number;
  scheduleStart: string | null;
  scheduleEnd: string | null;
  totalEstimatedDays: number;
}

export interface RequirementAssignment {
  id: string;
  userId: string;
  role: string;
  plannedStartDate: string;
  plannedEndDate: string;
  sortOrder: number;
  colorToken?: string | null;
  note?: string | null;
  estimatedDays?: number;
  estimatedHours?: number;
  user?: {
    id: string;
    displayName: string;
    avatarUrl?: string | null;
  };
}

export type OrganizationRole = 'admin' | 'sub_admin' | 'member';

export interface OrganizationMember {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
  account?: string | null;
  email?: string | null;
  role?: OrganizationRole;
  status?: string;
  joinedAt?: string;
}

export interface GanttLane {
  id: string;
  kind: 'requirement' | 'member';
  parentLaneId?: string;
  label: string;
  meta: Record<string, string | undefined>;
}

export interface GanttBar {
  id: string;
  laneId: string;
  label: string;
  start: string;
  end: string;
  estimatedDays: number;
  estimatedHours: number;
  color?: string;
  meta: {
    projectId: string;
    workItemId: string;
    userId: string;
    role: string;
  };
}

export interface GanttPayload {
  pagination?: {total:number;page:number;pageSize:number;totalPages:number};
  view: 'requirement' | 'member';
  range: { from: string; to: string };
  lanes: GanttLane[];
  bars: GanttBar[];
}

export interface ProjectVersionSummary {
  id: string;
  name: string;
}

export interface Project {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  currentVersionId?: string | null;
  currentVersion?: ProjectVersionSummary | null;
  versions?: ProjectVersionSummary[];
  workspace: Workspace;
  workItems?: Array<
    Requirement & {
      scheduleSummary?: RequirementScheduleSummary;
    }
  >;
  _count?: {
    versions?: number;
    workItems: number;
  };
}

export interface BriefingSource {
  id: string;
  workspaceId: string;
  repositoryId: string;
  provider: 'github' | 'gitlab';
  externalPath: string;
  externalId?: string | null;
  webhookSecret?: string;
  isActive: boolean;
  workspace?: Workspace;
  repository?: Repository;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProjectFeed {
  id: string;
  projectId: string;
  name: string;
  enabled: boolean;
  dailyHour: number;
  timezone: string;
  autoSend: boolean;
  lastSchedulerSlot?: string | null;
  lastSchedulerRunAt?: string | null;
  lastSchedulerMessage?: string | null;
  repositoryIds: string[];
  deliveryTargetIds: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface DailyCodeReviewUnit {
  repositoryName: string;
  repositoryId: string | null;
  ref: string;
  commits: Array<{ id: string; message: string; author?: string }>;
  status: string;
  skillHint?: string;
  errorMessage?: string;
  findings?: {
    issues: string[];
    bugs: string[];
    missingTests: string[];
    suggestions: string[];
    impactScope: string[];
  };
}

export interface DailyCodeReview {
  id: string;
  feedId?: string;
  feed?: { id: string; name: string };
  projectId: string;
  workspaceId: string;
  date: string;
  scopeKey: string;
  scope: Record<string, unknown>;
  status: string;
  unitsJson: DailyCodeReviewUnit[];
  markdownContent: string;
  htmlContent: string;
  generatedAt?: string | null;
  sentAt?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
  deliveryLogs?: DeliveryLog[];
}

export interface DeliveryTarget {
  project?: Pick<Project,'id'|'name'>;
  id: string;
  projectId: string;
  type: 'EMAIL' | 'DINGTALK_ROBOT' | 'DINGTALK_APP' | string;
  name: string;
  userId?: string | null;
  organizationId?: string | null;
  emailAddress?: string | null;
  dingtalkWebhookUrl?: string | null;
  dingtalkSecret?: string | null;
  isActive: boolean;
  forBriefing: boolean;
  forCodeReview: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface DeliveryLog {
  id: string;
  briefingId?: string | null;
  dailyCodeReviewId?: string | null;
  deliveryTargetId: string;
  channel: string;
  status: string;
  errorMessage?: string | null;
  providerResponse?: unknown;
  sentAt?: string | null;
  createdAt: string;
  deliveryTarget?: DeliveryTarget;
}

export type BriefingPeriod = 'DAILY' | 'WEEKLY';

export interface Briefing {
  id: string;
  feedId?: string;
  feed?: { id: string; name: string };
  projectId: string;
  workspaceId: string;
  date: string;
  period: BriefingPeriod;
  periodStart?: string | null;
  periodEnd?: string | null;
  scopeKey: string;
  scope: {
    period?: BriefingPeriod;
    date?: string;
    rangeLabel?: string;
    periodStart?: string;
    periodEnd?: string;
    projectId?: string;
    workspaceId?: string;
    repositoryIds?: string[];
    briefingSourceIds?: string[];
  } | Record<string, unknown>;
  status: string;
  markdownContent: string;
  htmlContent: string;
  eventCount: number;
  generatedAt?: string | null;
  sentAt?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
  project?: Project;
  workspace?: Workspace;
  deliveryLogs?: DeliveryLog[];
}

export interface LocalDevDetectResponse {
  repositoryId: string;
  localPath: string;
  cwd: string;
  packageManager: 'pnpm' | 'npm' | 'yarn';
  scriptName: string;
  shellCommand: string;
}

export interface LocalDevPreviewStatus {
  repositoryId: string;
  running: boolean;
  status: 'idle' | 'starting' | 'running' | 'failed' | 'stopped';
  previewUrl?: string;
  port?: number;
  cwd?: string;
  shellCommand?: string;
  logTail?: string;
  lastError?: string;
}

export interface RequirementChange {
  id: string;
  workItemId: string;
  revision: number;
  content: string;
  reason?: string;
  mode: 'SUPPLEMENT' | 'RESTART';
  createdByName: string;
  createdAt: string;
  sourceWorkflowRunId: string | null;
  restartWorkflowRunId: string | null;
  prototype?: { name: string; aiProvider: 'codex' | 'cursor' } | null;
  restartStatus: 'NOT_REQUESTED' | 'PENDING' | 'STARTING' | 'STARTED' | 'FAILED';
  errorMessage: string | null;
}

export interface RequirementChanges {
  aiProvider?: 'codex' | 'cursor';
  revision: number;
  changes: RequirementChange[];
  contextRevision?: number;
  hasPendingChanges?: boolean;
}

export interface RequirementChangePayload {
  content: string;
  reason?: string;
  mode: RequirementChange['mode'];
  requestId: string;
  versionId?: string;
  sourceWorkflowRunId?: string;
}

export interface Requirement {
  /** 当前用户是否有删除权限，仅创建者和组织管理员为 true。 */
  canDelete?: boolean;
  updatedAt?: string;
  labels?: ProjectLabelSummary[];
  _count?: { workflowRuns?: number; assignments?: number; requirementRepositories?: number; ideationSessions?: number; ideationArtifacts?: number };
  id: string;
  displayCode?: string | null;
  title: string;
  description: string;
  acceptanceCriteria: string;
  functionalModule?: string | null;
  riskImpact?: string | null;
  productRequirementDocument?: string | null;
  remark?: string | null;
  priority?: string;
  status?: string;
  planningStatus?: string;
  ideationStatus: string;
  prototypeImport?: { id: string; status: string } | null;
  project: Project;
  assignments?: RequirementAssignment[];
  workspace?: Workspace | null;
  ideationSessions?: IdeationSession[];
  ideationArtifacts?: IdeationArtifact[];
  workflowRuns?: Array<{
    id: string;
    status: string;
    supersededByChangeId?: string | null;
    workflowRepositories?: Array<{
      id: string;
      name: string;
      repositoryId?: string | null;
      status: string;
    }>;
  }>;
  requirementRepositories?: Array<{
    id: string;
    repository: Repository;
  }>;
  versionId?: string | null;
  version?: ProjectVersionSummary | null;
  ownerUserId?: string | null;
  ownerUser?: { id: string; displayName: string; avatarUrl?: string | null } | null;
  members?: Array<{ role: string; user: { id: string; displayName: string; avatarUrl?: string | null } }>;
  createdByName?: string | null;
  createdAt?: string | null;
  latestChangeAt?: string | null;
  latestChangeContent?: string | null;
  executionPlans?: ExecutionPlan[];
}

export interface WorkItem {
  labels?: ProjectLabelSummary[];
  id: string;
  displayCode?: string | null;
  projectId: string;
  versionId?: string | null;
  workspaceId: string;
  kind: 'REQUIREMENT' | 'ISSUE' | 'BUG';
  title: string;
  description: string;
  remark: string;
  status: string;
  priority: string;
  ownerUserId?: string | null;
  ownerUser?: { id: string; displayName: string; avatarUrl?: string | null } | null;
  members?: Array<{ role: string; user: { id: string; displayName: string; avatarUrl?: string | null } }>;
  acceptanceCriteria: string;
  functionalModule: string;
  riskImpact: string;
  productRequirementDocument: string;
  planningStatus: string;
  ideationStatus: string;
  revision: number;
  resolution?: string | null;
  severity?: string | null;
  expectedBehavior?: string | null;
  actualBehavior?: string | null;
  branchName?: string | null;
  version?: ProjectVersionSummary | null;
  project?: Project | null;
  workspace?: { id: string; name: string } | null;
  sourceWorkflowRun?: { id: string; status: string } | null;
  reviewFinding?: { id: string; type: string; severity: string; title: string; description: string } | null;
  assignments?: RequirementAssignment[];
  executionPlans?: ExecutionPlan[];
  /** 服务端解析的创建者名称，仅详情、创建和更新接口返回。 */
  creatorName?: string | null;
  /** 当前用户是否有删除权限，仅创建者和组织管理员为 true。 */
  canDelete?: boolean;
  updatedAt: string;
  createdAt: string;
}

export type WorkItemReference = Pick<WorkItem, 'id' | 'displayCode' | 'title' | 'kind'>;

export interface WorkflowRunWorkItem {
  id: string;
  displayCode?: string | null;
  kind?: 'REQUIREMENT' | 'ISSUE' | 'BUG';
  title: string;
  description: string;
  acceptanceCriteria: string;
  expectedBehavior?: string | null;
  actualBehavior?: string | null;
  reproductionSteps?: string[] | null;
  ideationStatus?: string;
  versionId?: string | null;
  project: Project;
  workspace?: Workspace | null;
}

export interface ExecutionPlan {
  id: string;
  workItemId: string;
  workflowRunId?: string | null;
  status: string;
  strategy: string;
  items: ExecutionItem[];
}

export interface ExecutionItem {
  id: string;
  executionPlanId: string;
  title: string;
  description: string;
  target: string;
  ownerHint?: string | null;
  ownerUserId?: string | null;
  required?: boolean;
  status: string;
  sortOrder: number;
  dependsOnIds?: string[];
  blockedReason?: string | null;
  cancelReason?: string | null;
  completionSummary?: string | null;
  completionEvidence?: Record<string, unknown> | null;
  verification?: string;
  executionSessionId?: string | null;
}

export interface WorkItemsPage {
  items: WorkItem[];
  nextCursor: string | null;
}

export interface Repository {
  id: string;
  name: string;
  url: string;
  defaultBranch?: string | null;
  currentBranch?: string | null;
  localPath?: string | null;
  syncStatus?: string;
  syncError?: string | null;
  lastSyncedAt?: string | null;
}

export interface Workspace {
  id: string;
  name: string;
  description?: string | null;
  repositories: Repository[];
  _count?: {
    projects: number;
    workItems: number;
    repositories?: number;
  };
}

export interface StageExecution {
  id: string;
  stage: string;
  status: string;
  statusMessage?: string | null;
  attempt: number;
  input?: unknown;
  output: unknown;
}

export interface DesignPageRef {
  id: string;
  title?: string;
  relPath: string;
  bytes: number;
  generatedAt: string;
}

export interface DesignSurfaceInventory {
  id: string;
  pages: DesignPageRef[];
}

export interface WorkflowDesignArtifactsList {
  surfaces: DesignSurfaceInventory[];
}

export interface WorkflowDesignArtifactPage {
  exists: boolean;
  html: string | null;
  surfaceId?: string;
  pageId?: string;
  generatedAt?: string;
}

export interface WorkflowDeletionPreview {
  workflowRunId: string;
  requiresTermination: boolean;
  canDelete: boolean;
  blockedReason: string | null;
  activeTasks: Array<{
    stage: string;
    kind: 'LOCAL' | 'CLOUD' | 'CODE_DELIVERY';
    executor: string | null;
    description: string | null;
  }>;
  resetExecutionItemCount: number;
}

export interface WorkflowRun {
  _count?: { workflowRepositories?: number; reviewFindings?: number };
  id: string;
  status: string;
  supersededByChangeId?: string | null;
  sourceChangeId?: string | null;
  currentStage?: string | null;
  runType?: string;
  aiProvider: 'codex' | 'cursor';
  fixForBug?: { id: string; title: string; status: string } | null;
  workItem: WorkflowRunWorkItem;
  workflowRepositories: Array<{
    id: string;
    repositoryId?: string | null;
    name: string;
    url: string;
    baseBranch: string;
    workingBranch: string;
    localPath?: string | null;
    status: string;
    syncError?: string | null;
    preparedAt?: string | null;
  }>;
  codeExecution?: {
    patchSummary: string;
    changedFiles: string[];
    codeChanges: unknown[];
    diffArtifacts?: Array<{
      repository: string;
      branch: string;
      localPath: string;
      diffStat: string;
      diffText: string;
      untrackedFiles: string[];
    }>;
    status: string;
  };
  reviewReport?: {
    id: string;
    issues: string[];
    bugs: string[];
    missingTests: string[];
    suggestions: string[];
    impactScope: string[];
    status: string;
  };
  reviewFindings: ReviewFinding[];
  stageExecutions: StageExecution[];
}

export interface LocalHandoffCheckoutHints {
  fetch: string;
  checkout: string;
  push: string;
}

export interface LocalHandoffRepository {
  workflowRepositoryId: string;
  repositoryId: string | null;
  name: string;
  url: string;
  baseBranch: string;
  workingBranch: string;
  checkout: LocalHandoffCheckoutHints;
  suggestedCommitMessage: string;
}

export interface LocalHandoffPayload {
  workflowRunId: string;
  executionSessionId?: string | null;
  status: string;
  executor: 'LOCAL';
  workItem: {
    id: string;
    title: string;
    description: string;
    acceptanceCriteria: string;
  };
  specPlan: SpecPlanOutput;
  repositories: LocalHandoffRepository[];
  artifacts: {
    planMetaPath: string | null;
    planHtmlPath: string | null;
  };
}

export interface LocalExecutionClaimResponse {
  workflow: WorkflowRun;
  handoff: LocalHandoffPayload;
}

export interface LocalSpecPlanHandoff {
  protocolVersion: string;
  workflowRunId: string;
  executionSessionId: string;
  traceId: string;
  contextPackage: {
    protocolVersion: string;
    generatedAt: string;
    sourceTool: 'cursor' | 'codex';
    stage: 'SPEC_PLAN';
    workflowRunId: string;
    executionSessionId: string;
    traceId: string;
    sourceFingerprint: string;
    workItem: {
      id: string;
      title: string;
      description: string;
      acceptanceCriteria: string;
    };
    repositories: Array<{
      repositoryId: string;
      workflowRepositoryId: string;
      name: string;
      url: string | null;
      baseBranch: string;
      workingBranch: string;
    }>;
    outputContract: {
      resultFileName: 'spec-plan.json';
      specFileName: 'spec.md';
      planFileName: 'plan.md';
      format: 'flowx-spec-plan-v1';
    };
  };
  completionEndpoint: string;
}

export interface LocalSpecPlanClaimResponse {
  workflow: WorkflowRun;
  handoff: LocalSpecPlanHandoff;
}

export interface OpenDesignHandoff {
  protocolVersion: string;
  workflowRunId: string;
  executionSessionId: string;
  traceId: string;
  completionEndpoint: string;
  contextPackage: {
    protocolVersion: string;
    generatedAt: string;
    sourceTool: 'opendesign';
    workflowRunId: string;
    executionSessionId: string;
    traceId: string;
    workItem: {
      id: string;
      title: string;
      description: string;
      acceptanceCriteria: string;
    };
    repositories: Array<{
      repositoryId: string;
      workflowRepositoryId?: string;
      name: string;
      url: string | null;
      baseBranch?: string;
      workingBranch?: string;
    }>;
    outputContract: {
      resultFileName: string;
      format: 'flowx-design-result-v2';
      requiredFields: readonly string[];
    };
  };
}

export interface OpenDesignHandoffResponse {
  workflow: WorkflowRun;
  handoff: OpenDesignHandoff;
  ticket: string;
  loopbackPort: number;
}

export interface CompleteLocalRepositoryReport {
  workflowRepositoryId: string;
  headSha: string;
  changedFiles: string[];
  patchSummary?: string;
}

export interface ReviewFinding {
  id: string;
  status: string;
  type: string;
  sourceType: string;
  sourceIndex: number;
  severity: string;
  title: string;
  description: string;
  recommendation?: string | null;
  impactScope?: string[] | null;
  convertedWorkItemId?: string | null;
  convertedBugId?: string | null;
}

export type Issue = WorkItem;

export interface BugScreenshot {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface WorkItemAttachment {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  category: 'FILE' | 'SCREENSHOT' | string;
  createdByUserId?: string | null;
  createdAt: string;
}

export interface WorkItemComment {
  id: string;
  content: string;
  createdByUserId?: string | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  createdByUser?: { id: string; displayName: string; avatarUrl?: string | null } | null;
  attachments?: WorkItemAttachment[];
  /** 当前用户是否有删除权限，仅评论作者和组织管理员为 true。 */
  canDelete?: boolean;
}

export interface Bug {
  updatedAt?: string;
  /** 服务端解析的创建者名称，仅详情、编辑和状态切换接口返回。 */
  creatorName?: string | null;
  /** 当前用户是否有删除权限，仅创建者和组织管理员为 true。 */
  canDelete?: boolean;
  labels?: ProjectLabelSummary[];
  id: string;
  displayCode?: string | null;
  kind?: 'BUG';
  status: string;
  severity?: string | null;
  priority: string;
  title: string;
  description: string;
  screenshots?: BugScreenshot[] | null;
  workspace?: { id: string; name: string } | null;
  project?: { id: string; name: string } | null;
  projectId?: string | null;
  workspaceId?: string;
  versionId?: string | null;
  version?: ProjectVersionSummary | null;
  ownerUserId?: string | null;
  ownerUser?: { id: string; displayName: string; avatarUrl?: string | null } | null;
  members?: Array<{ role: string; user: { id: string; displayName: string; avatarUrl?: string | null } }>;
  workItem?: WorkItemReference | null;
  workflowRun?: { id: string; status: string } | null;
  fixWorkflowRun?: { id: string; status: string } | null;
  fixWorkItem?: WorkItemReference | null;
  workflowRunId?: string | null;
  fixWorkflowRunId?: string | null;
  workItemId?: string | null;
  branchName?: string | null;
  createdAt?: string;
  expectedBehavior?: string | null;
  actualBehavior?: string | null;
  reproductionSteps?: string[] | null;
  resolution?: string | null;
  comments?: WorkItemComment[];
  attachments?: WorkItemAttachment[];
  reviewFinding?: {
    id: string;
    type: string;
    severity: string;
    title: string;
    description: string;
  } | null;
}

/** GET /bugs/export 返回的缺陷导出数据。 */
export interface BugExportItem {
  id: string;
  displayCode: string | null;
  title: string;
  description: string;
  status: string;
  severity: string | null;
  priority: string;
  branchName: string | null;
  expectedBehavior: string | null;
  actualBehavior: string | null;
  reproductionSteps: unknown;
  resolution: string | null;
  remark: string;
  sourceUrl: string | null;
  creatorName: string | null;
  createdAt: string;
  updatedAt: string;
  labels: ProjectLabelSummary[];
  project: { id: string; name: string };
  workspace: { id: string; name: string };
  version: { id: string; name: string } | null;
  ownerUser: { id: string; displayName: string | null } | null;
  members: Array<{ role: string; user: { id: string; displayName: string | null } }>;
  workflowRun: { id: string; status: string } | null;
  fixWorkflowRun: { id: string; status: string } | null;
}

export interface BugExportResult {
  items: BugExportItem[];
  total: number;
}

/* @deprecated 缺陷已统一由 WorkItem(kind=BUG) 承载，保留字段形状供旧质量页面消费。 */
export interface LegacyBug {
  id: string;
  status: string;
  severity: string;
  priority: string;
  title: string;
  description: string;
  screenshots?: BugScreenshot[] | null;
  workspace?: { id: string; name: string } | null;
  project?: { id: string; name: string } | null;
  projectId?: string | null;
  workItem?: WorkItemReference | null;
  workflowRun?: { id: string; status: string } | null;
  fixWorkflowRun?: { id: string; status: string } | null;
  fixWorkItem?: WorkItemReference | null;
  workflowRunId?: string | null;
  fixWorkflowRunId?: string | null;
  workItemId?: string | null;
  branchName?: string | null;
  createdAt?: string;
  expectedBehavior?: string | null;
  actualBehavior?: string | null;
  reproductionSteps?: string[] | null;
  resolution?: string | null;
  reviewFinding?: {
    id: string;
    type: string;
    severity: string;
    title: string;
    description: string;
  } | null;
}

export type TestRequestStatus =
  | 'DRAFT'
  | 'READY'
  | 'IN_TEST'
  | 'PASSED'
  | 'FAILED'
  | 'BLOCKED'
  | 'CANCELLED';

export interface TestCaseLibrary {
  id: string;
  workspaceId: string;
  projectId?: string | null;
  scope: 'WORKSPACE' | 'PROJECT';
  name: string;
  status: string;
  _count?: { definitions: number; modules: number };
}

export interface TestCaseModule {
  id: string;
  libraryId: string;
  parentId?: string | null;
  name: string;
  sortOrder: number;
  _count?: { cases: number; children: number };
  scopeSummary?: TestRequestScopeModuleSummary;
}

export interface TestRequestScopeModuleSummary {
  moduleId: string;
  libraryId: string;
  moduleName: string;
  totalCount: number;
  includedCount: number;
  aiRecommendedCount: number;
  exceptionCount: number;
  status: 'ALL' | 'PARTIAL' | 'NONE';
}

export interface QualityCaseSelection {
  libraryIds: string[];
  moduleIds?: string[];
  priorities?: string[];
  tags?: string[];
  targetKeys?: string[];
}

export interface QualityRetrievalSummary {
  eligibleCount: number;
  matchedCount: number;
  suppliedCount: number;
  truncated: boolean;
}

export interface TestCaseProfileFields {
  scenarioType?: string | null;
  caseType?: string | null;
  deviceModels?: string[] | null;
  applicableEnds?: string[] | null;
  traceId?: string | null;
  purpose?: string | null;
  passCriteria?: string | null;
  failCriteria?: string | null;
  automationStatus?: string | null;
  remark?: string | null;
}

export interface TestCaseDefinition extends TestCaseProfileFields {
  id: string;
  libraryId: string;
  moduleId?: string | null;
  externalId?: string | null;
  status: string;
  version: number;
  title: string;
  priority: 'P0' | 'P1' | 'P2' | 'P3';
  precondition?: string | null;
  testData?: string | null;
  targetKeys?: string[];
  steps: string[];
  expected: string;
  tags?: string[] | null;
  library?: TestCaseLibrary;
  module?: { id: string; name: string } | null;
  coverageLinks?: Array<{
    id: string;
    targetType: string;
    targetKey: string;
    source: string;
    confidence?: number | null;
  }>;
}

export interface TestCasePage {
  items: TestCaseDefinition[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    p0Count: number;
    linkedCount: number;
  };
}

export interface TestCaseImportRow extends TestCaseProfileFields {
  externalId?: string;
  title: string;
  priority?: 'P0' | 'P1' | 'P2' | 'P3';
  moduleName?: string;
  parentModuleName?: string;
  precondition?: string;
  testData?: string;
  targetKeys?: string[];
  steps: string[];
  expected: string;
  tags?: string[];
}

export interface TestCaseSnapshot extends TestCaseProfileFields {
  id: string;
  sourceDefinitionId?: string | null;
  sourceVersion?: number | null;
  title: string;
  priority: string;
  precondition?: string | null;
  testData?: string | null;
  targetKeys?: string[];
  steps: string[];
  expected: string;
  selectedBy: string;
  selectionReason?: string | null;
  impactLevel?: string | null;
  kind?: 'FUNCTIONAL' | 'SMOKE';
  origin?: 'LIBRARY' | 'GENERATED';
}

export interface TestRun {
  summary?: Record<string, number>;
  id: string;
  name: string;
  runType: 'INITIAL' | 'SMOKE' | 'REGRESSION' | 'LOCAL_SMOKE';
  executionMode?: 'LOCAL' | 'MANUAL';
  revision?: number;
  testPlan?: { testRequest: { id: string; title: string; projectId: string; workspaceId: string } };
  status: string;
  sourceFingerprint?: string | null;
  reportRevision?: number;
  startedAt?: string | null;
  completedAt?: string | null;
  sourceBug?: QualityBugReference | null;
  cases?: Array<{
    id: string;
    targetId?: string | null;
    target?: Pick<TestRunTarget,'id'|'key'|'name'> | null;
    required?: boolean;
    blocking?: boolean;
    snapshot: TestCaseSnapshot;
    assignedToUser?: { id: string; displayName: string } | null;
    activeLease?: { leaseExpiresAt: string; testExecutionId: string } | null;
    result?: {
      id: string; result: string; actualResult?: string | null; remark?: string | null;
      evidence?: { artifactIds?: string[] } | null; executedAt?: string | null;
      bugId?: string | null; bug?: QualityBugReference | null;
    } | null;
  }>;
  targets?: TestRunTarget[];
  executions?: TestExecution[];
}

export interface QualityBugReference {
  id: string;
  displayCode?: string | null;
  title: string;
  fixWorkflowRun?: { id?: string; status: string } | null;
}

export interface CreateLocalTestRunInput {
  name: string;
  runType: 'INITIAL' | 'REGRESSION';
  sourceBugId?: string;
  targets: Array<{ key: string; name: string; required?: boolean; expectedRevisions: TestedRepositoryRevision[] }>;
  cases: Array<{ snapshotId: string; targetKeys: string[] }>;
}

export interface CreateManualTestRunInput {
  name: string;
  runType: 'INITIAL' | 'REGRESSION';
  sourceBugId?: string;
  cases: Array<{ snapshotId: string; assignedToUserId?: string }>;
}

export interface QualityReportSummary {
  total: number; passed: number; failed: number; blocked: number; skipped: number; pending: number;
  completionRate: number | null; passRate: number | null;
  conclusion: 'PASSED' | 'FAILED' | 'BLOCKED';
}

export interface QualitySupersession {
  previousRunId: string;
  regressionRunId: string;
  testRunCaseIds: string[];
}

export interface QualityTestReport {
  id: string;
  requestId: string;
  runId?: string | null;
  kind: 'RUN' | 'REQUEST';
  revision: number;
  artifactId: string;
  createdAt: string;
  artifact?: ArtifactSummary;
  mode?: 'PROGRESS' | 'FINAL';
  summary?: QualityReportSummary;
  supersessionCount?: number;
  snapshot?: {
    mode: 'PROGRESS' | 'FINAL';
    summary: QualityReportSummary;
    baseline?: TestedRepositoryRevision[];
    supersessions?: QualitySupersession[];
    runs: Array<{ id: string; name: string; targets: Array<{ key: string; name: string; expectedRevisions: TestedRepositoryRevision[] }> }>;
  };
}

export interface QualityReportInput { idempotencyKey: string; mode: 'PROGRESS' | 'FINAL' }
export interface QualityRequestReportInput extends QualityReportInput {
  runIds: string[];
  baseline: TestedRepositoryRevision[];
  supersessions?: QualitySupersession[];
}

export interface TestedRepositoryRevision {
  workflowRepositoryId: string;
  branch: string;
  headSha: string;
}

export interface TestRunTarget {
  id: string;
  key: string;
  name: string;
  required: boolean;
  expectedRevisions: TestedRepositoryRevision[];
  status: string;
}

export interface TestExecution {
  target?: Pick<TestRunTarget,'id'|'key'|'name'> | null;
  id: string;
  executionSessionId?: string | null;
  environment?: Record<string, unknown> | null;
  testedRevisions?: TestedRepositoryRevision[] | null;
  claimedCaseIds?: string[];
  leaseExpiresAt?: string | null;
  status: string;
  targetId: string;
  deviceId?: string | null;
  claimedByUser?: { id?: string; displayName: string } | null;
  summary?: string | null;
  startedAt: string;
  completedAt?: string | null;
}

export interface ArtifactSummary {
  id: string;
  name: string;
  artifactType: string;
  version: string;
  mimeType?: string | null;
  byteSize?: number | null;
  createdAt: string;
}

export interface TestRequest {
  id: string;
  workspaceId: string;
  projectId: string;
  projectVersionId: string;
  title: string;
  description?: string | null;
  testDesignId?: string | null;
  testDesign?: TestDesign | null;
  status: TestRequestStatus;
  scopeGenerationStatus: string;
  scopeSummary?: string | null;
  scopeRevision: number;
  traceId: string;
  createdAt: string;
  project: { id: string; name: string };
  projectVersion: { id: string; name: string };
  workItemLinks: Array<{ workItem: WorkItemReference }>;
  workflowLinks: Array<{ workflowRun: { id: string; status: string } }>;
  artifactLinks: Array<{ artifact: { id: string; name?: string; artifactType?: string } }>;
  _count?: { workItemLinks?: number; workflowLinks?: number; artifactLinks?: number };
  testPlan?: {
    id: string;
    status: string;
    snapshots: TestCaseSnapshot[];
    runs: TestRun[];
    _count?: {snapshots:number;runs:number};
  } | null;
}

export interface TestRequestScopeDraft {
  designStatus?: string;
  testRequestId?: string;
  scopeRevision: number;
  status: string;
  summary?: {
    included?: number;
    matchingIncluded?: number;
    available?: number;
    aiRecommended?: number;
    exceptionCount?: number;
    [key: string]: number | undefined;
  };
  items: TestDesignCandidate[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface TestRequestAssignmentSummary {
  id: string;
  title: string;
  moduleId?: string | null;
  moduleName?: string | null;
  assignedToUserId?: string | null;
  assignedToUser?: { id: string; displayName: string } | null;
}

export interface TestRequestAssignmentsPage {
  items: TestRequestAssignmentSummary[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  scopeRevision: number;
  summary: { total: number; assigned: number; unassigned: number };
}

export type TestDesignStatus =
  | 'NOT_STARTED'
  | 'GENERATING'
  | 'WAITING_REVIEW'
  | 'WAITING_CONFIRMATION'
  | 'CONFIRMED'
  | 'STALE'
  | 'GENERATION_FAILED';

export interface TestDesignCandidate {
  id: string;
  action: 'REUSE' | 'OPTIMIZE' | 'CREATE' | 'EXCLUDE';
  resolution: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  sourceDefinitionId?: string | null;
  sourceVersion?: number | null;
  matchScore?: number | null;
  matchReason?: string | null;
  coverageKeys: string[];
  proposedCase: TestCaseProfileFields & {
    title: string;
    priority: string;
    precondition?: string | null;
    testData?: string | null;
    targetKeys?: string[];
    steps: string[];
    expected: string;
    tags?: string[];
  };
  sourceDefinition?: (TestCaseDefinition & { library: TestCaseLibrary }) | null;
  decisionNote?: string | null;
  exceptionReason?: 'AI_NEW_CASE' | 'PENDING_REVIEW' | 'AI_EXCLUDED' | null;
}

export interface TestDesignSmokeCase {
  id: string;
  title: string;
  priority: string;
  precondition?: string | null;
  steps: string[];
  expected: string;
  blocking: boolean;
  coverageKeys: string[];
  resolution: 'PENDING' | 'ACCEPTED' | 'REJECTED';
}

export interface TestDesign {
  summary?: {pendingCount:number;acceptedCount:number;smokePendingCount:number;candidateCount:number;smokeCount:number};
  id: string;
  workspaceId: string;
  projectId: string;
  projectVersionId: string;
  status: TestDesignStatus;
  revision: number;
  sourceFingerprint: string;
  sourceSummary: Record<string, unknown>;
  caseSelection?: QualityCaseSelection | null;
  retrievalSummary?: QualityRetrievalSummary | null;
  coverageSummary?: Record<string, unknown> | null;
  coverageChecks?: Array<{ key: string; passed: boolean; detail?: string }> | null;
  uncoveredItems?: string[] | null;
  noCaseReason?: string | null;
  noSmokeReason?: string | null;
  staleReason?: string | null;
  generationError?: string | null;
  confirmedByUserId?: string | null;
  confirmedAt?: string | null;
  candidates: TestDesignCandidate[];
  smokeCases: TestDesignSmokeCase[];
  testRequest?: { id: string; title: string } | null;
  workItems?: Array<{ workItem: WorkItemReference }>;
  workflowRuns?: Array<{ workflowRun: { id: string; status: string } }>;
}

export interface AuthOrganization {
  id: string;
  name: string;
  provider?: string;
  providerOrganizationId?: string;
  logoUrl?: string;
  role?: OrganizationRole | null;
}

export interface DingTalkUserSyncResult {
  total: number;
  created: number;
  updated: number;
  addedToOrganization: number;
  removedFromOrganization: number;
}

export interface AuthUser {
  id: string;
  email?: string;
  displayName: string;
  avatarUrl?: string;
}

export interface AuthSession {
  token: string;
  expiresAt: string | null;
  user: AuthUser;
  organization: AuthOrganization | null;
}

export interface YunxiaoIntegrationStatus {
  provider: 'YUNXIAO';
  enabled: boolean;
  configured: boolean;
  openApiConfigured: boolean;
  webhookPath: string;
  yunxiaoOrganizationIdentifier: string | null;
}

export interface YunxiaoUnmatchedRecipient {
  id: string;
  eventId: string;
  workItemId: string;
  projectId: string | null;
  yunxiaoUserIdentifier: string | null;
  yunxiaoDisplayName: string;
  roles: string[];
  status: string;
  reason: string | null;
  dingTalkId: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface YunxiaoProjectMember {
  identifier?: string | null;
  memberId: string | null;
  userId: string | null;
  aliyunAccountId: string | null;
  dingTalkId: string | null;
  displayName: string;
  displayRealName: string | null;
  stamp: string | null;
  roleName: string | null;
  roleId: string | null;
  flowxUserId: string | null;
  flowxUserDisplayName?: string | null;
}

export interface YunxiaoProjectMembersResponse {
  projectId: string;
  yunxiaoOrganizationIdentifier: string;
  members: YunxiaoProjectMember[];
  identityScope?: 'organization' | 'project';
}

export interface YunxiaoBugImportResult {
  yunxiaoProjectId: string;
  projectId: string;
  versionId: string;
  fetchedCount: number;
  importedCount: number;
  skippedCount: number;
  cloudFetchedCount?: number;
  cloudEligibleCount?: number;
  cloudExcludedByTimeCount?: number;
  cloudExcludedByStatusCount?: number;
  cloudMissingCreatedAtCount?: number;
  cloudDescriptionCount?: number;
  cloudDescriptionSampleLengths?: number[];
  items: Array<{ id: string; sourceId: string; title: string }>;
}

export interface AiCredentialStatus {
  provider: 'cursor' | 'codex';
  configured: boolean;
  updatedAt?: string;
}

export interface OnlineAiProviders {
  defaultProvider: 'codex' | 'cursor' | null;
  onlineAvailable: boolean;
  providers: Array<{ id: 'codex' | 'cursor'; label: string }>;
}

export interface OnlineAiPolicy {
  preferredProvider: 'codex' | 'cursor' | null;
  defaultProvider: 'codex' | 'cursor' | null;
  onlineAvailable: boolean;
  providers: Array<{
    id: 'codex' | 'cursor';
    label: string;
    configured: boolean;
    updatedAt?: string;
  }>;
}

export interface PersonalApiTokenMeta {
  id: string;
  name: string;
  tokenPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface PersonalApiTokenCreated {
  id: string;
  name: string;
  tokenPrefix: string;
  token: string;
  createdAt: string;
}

export interface GitCredentialStatus {
  provider: 'github' | 'gitlab';
  configured: boolean;
  updatedAt?: string;
}

export type ExecutionCommandType = 'CANCEL' | 'RESUME' | 'REQUEST_SYNC';
export interface ExecutionCommand {
  id: string;
  commandType: ExecutionCommandType;
  status: 'CREATED' | 'DELIVERED' | 'ACKED' | 'FAILED' | 'EXPIRED';
  issuedAt: string;
  errorMessage?: string | null;
}

export type ExecutionSessionStatus =
  | 'CREATED'
  | 'CLAIMED'
  | 'BLOCKED'
  | 'RUNNING'
  | 'COMPLETING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export type ExecutorType = 'LOCAL' | 'CLOUD' | 'CI';

export type SourceTool =
  | 'cursor'
  | 'codex'
  | 'opendesign'
  | 'shell'
  | 'test-runner'
  | 'flowx-worker';

export interface ExecutionSessionDetail {
  latestProgress?: ExecutionSessionSyncEvent | null;
  project?: { name: string } | null;
  stageExecution?: { stage: string; statusMessage?: string | null } | null;
  controlMode?: 'NONE' | 'COOPERATIVE';
  health?: 'UNKNOWN' | 'ONLINE' | 'STALE' | 'TERMINAL';
  canControl?: boolean;
  blockedReason?: string | null;
  cancelRequestedAt?: string | null;
  commands?: ExecutionCommand[];
  workflowRun?: { workItem: { title: string } } | null;
  claimedByUser?: { displayName: string } | null;
  id: string;
  workflowRunId: string;
  stageExecutionId?: string | null;
  organizationId?: string | null;
  workspaceId?: string | null;
  projectId?: string | null;
  deviceId?: string | null;
  status: ExecutionSessionStatus;
  executorType: ExecutorType;
  sourceTool: SourceTool;
  protocolVersion: string;
  traceId: string;
  idempotencyKey?: string | null;
  claimedByUserId?: string | null;
  startedAt?: string | null;
  lastHeartbeatAt?: string | null;
  completedAt?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  summary?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  syncEvents?: ExecutionSessionSyncEvent[];
  artifacts?: ExecutionSessionArtifact[];
  evidence?: ExecutionSessionEvidence[];
}

export type ExecutionSessionView = 'active' | 'attention' | 'completed' | 'all';

export interface ExecutionSessionsPage {
  items: ExecutionSessionDetail[];
  nextCursor: string | null;
  counts?: Record<ExecutionSessionView, number>;
  // 旧游标模式不返回页码元数据。
  total?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
}

export type EvidenceType =
  | 'GIT_COMMIT'
  | 'REMOTE_BRANCH_VERIFICATION'
  | 'CHANGED_FILES'
  | 'TEST_RESULT'
  | 'BUILD_RESULT'
  | 'USER_CONFIRMATION'
  | 'AGENT_SUMMARY';

export type EvidenceStatus = 'REPORTED' | 'VERIFIED' | 'REJECTED';

export interface ExecutionSessionArtifact {
  id: string;
  workspaceId: string;
  projectId?: string | null;
  workflowRunId?: string | null;
  executionSessionId?: string | null;
  artifactType: string;
  name: string;
  version: string;
  storageProvider: string;
  storageKey?: string | null;
  externalUrl?: string | null;
  mimeType?: string | null;
  byteSize?: number | null;
  sha256?: string | null;
  status: string;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionSessionEvidence {
  id: string;
  executionSessionId: string;
  artifactId?: string | null;
  evidenceType: EvidenceType;
  sourceTool: SourceTool;
  title: string;
  summary?: string | null;
  status: EvidenceStatus;
  occurredAt: string;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  artifact?: ExecutionSessionArtifact | null;
}

export interface ExecutionSessionSyncEvent {
  id: string;
  eventId: string;
  executionSessionId: string;
  schemaVersion: string;
  sequence?: number | null;
  eventType: string;
  sourceTool: SourceTool;
  actorId?: string | null;
  deviceId?: string | null;
  traceId: string;
  occurredAt: string;
  receivedAt: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
}

export interface ExecutionSessionEventsPage {
  items: ExecutionSessionSyncEvent[];
  nextCursor: string | null;
}

export interface IdeationSession {
  id: string;
  stage: 'BRAINSTORM' | 'DESIGN';
  attempt: number;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'WAITING_CONFIRMATION';
  statusMessage?: string | null;
  input: unknown;
  output: unknown;
  errorMessage?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  createdAt: string;
}

export interface IdeationSessionEvent {
  id: string;
  sessionId: string;
  eventType: 'STARTED' | 'STAGE' | 'HEARTBEAT' | 'STDERR' | 'STDOUT' | 'RETRY' | 'FAILED' | 'COMPLETED';
  stage: 'QUEUE' | 'CONTEXT_SCAN' | 'MODEL_RUNNING' | 'JSON_PARSE' | 'WRITE_FILES' | 'PREVIEW_START' | 'FINALIZE';
  message: string;
  details?: Record<string, unknown> | null;
  createdAt: string;
}

export interface IdeationArtifact {
  id: string;
  type: 'BRAINSTORM_BRIEF' | 'DESIGN_SPEC';
  content: unknown;
  version: number;
  createdAt: string;
}

export interface SpecPlanSpec {
  goal: string;
  scope: string[];
  nonGoals: string[];
  acceptanceCriteria: string[];
  constraints: string[];
}

export interface SpecPlanPlan {
  approach: string;
  touchpoints: string[];
  sequence: string[];
  risks: string[];
  verification: string[];
}

export interface SpecPlanNotes {
  checklist?: string[];
  openQuestions?: string[];
}

export interface SpecPlanOutput {
  spec: SpecPlanSpec;
  plan: SpecPlanPlan;
  notes?: SpecPlanNotes;
}
export interface CodeBranchSubmission {
  id: string;
  workflowRepositoryId: string;
  branch: string;
  headSha: string;
  submittedBy: { id: string; displayName: string } | null;
  updatedAt: string;
}

export interface ConfirmedCodeDelivery {
  confirmedAt: string;
  confirmedByUserId: string;
  submissions: Array<{
    id: string;
    workflowRepositoryId: string;
    repository: string;
    branch: string;
    headSha: string;
    baseSha: string;
    submittedByUserId: string | null;
  }>;
}

export interface WorkflowCodeDelivery {
  historyCount?: number;
  workflowRunId: string;
  canSubmit: boolean;
  reason: string | null;
  stageExecutionId: string | null;
  repositories: Array<{ id: string; name: string; baseBranch: string }>;
  submissions: CodeBranchSubmission[];
  confirmedDelivery: ConfirmedCodeDelivery | null;
  history: Array<{
    stageExecutionId: string;
    attempt: number;
    status: string;
    submissions: CodeBranchSubmission[];
  }>;
}

export interface PrototypeAnalysis {
  title: string;
  description: string;
  acceptanceCriteria: string[];
  brief: { expandedDescription: string; userStories: Array<{ role: string; action: string; benefit: string }>; edgeCases: string[]; successMetrics: string[]; openQuestions: string[]; assumptions: string[]; outOfScope: string[] };
  design: { overview: string; pages: Array<{ name: string; route: string; layout: string; keyComponents: string[]; interactions: string[] }>; demoScenario: string; designRationale: string };
  clarifications: Array<{ id: string; question: string; required: boolean; suggestedAnswer: string }>;
  evidence: Array<{ path: string; observation: string }>;
  inferences: string[];
}
export interface PrototypeImport {
  workflowRunId?: string | null;
  id: string;
  workItemId: string;
  status: 'ANALYZING' | 'WAITING_CONFIRMATION' | 'FAILED' | 'CONFIRMED';
  revision: number;
  materialRevision: number;
  aiProvider: 'codex' | 'cursor';
  goal: string;
  manifest: { files: Array<{ path: string; bytes: number; kind: 'html' | 'image' | 'document' | 'source' | 'asset' }>; pages: Array<{ path: string; title: string }>; kinds: string[]; warnings: string[]; sources: Array<{ name: string; revision: number }> };
  analysis: PrototypeAnalysis | null;
  answers: Record<string, string>;
  errorMessage: string | null;
  confirmedAt?: string | null;
}
export interface PrototypeImportUpdate {
  revision: number;
  analysis?: PrototypeAnalysis;
  answers?: Record<string, string>;
  feedback?: string;
}

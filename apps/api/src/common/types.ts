import { HumanReviewDecision, StageType } from './enums';

export interface RequirementRecord {
  id: string;
  title: string;
  description: string;
  acceptanceCriteria: string;
}

export interface GenerateBugReportInput {
  description: string;
  attachmentNames?: string[];
}

export interface BugReportDraft {
  title: string;
  description: string;
  expectedBehavior: string;
  actualBehavior: string;
  reproductionSteps: string[];
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  reasoning: string;
}

export interface RepositoryContext {
  id: string;
  name: string;
  url: string;
  defaultBranch?: string | null;
  currentBranch?: string | null;
  localPath?: string | null;
  syncStatus?: string | null;
  contextSnapshot?: {
    strategy?: string;
    summary?: string;
    evidenceFiles?: string[];
  } | null;
}

export interface WorkspaceContext {
  id: string;
  name: string;
  description?: string | null;
  repositories: RepositoryContext[];
}

export interface WorkflowRepositoryContext extends RepositoryContext {
  baseBranch?: string | null;
  workingBranch?: string | null;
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

export interface GenerateSpecPlanInput {
  workItem: RequirementRecord;
  workspace?: WorkspaceContext | null;
  humanFeedback?: string | null;
  previousOutput?: SpecPlanOutput | null;
  brainstormContext?: unknown | null;
  designContext?: unknown | null;
}

export interface ExecutionItemSuggestion {
  title: string;
  description: string;
  target: string;
  ownerHint?: string | null;
  required: boolean;
  dependsOnIndexes: number[];
  verification: string[];
}

export interface ExecutionSplitOutput {
  items: ExecutionItemSuggestion[];
}

export interface GenerateExecutionSplitInput {
  workItem: RequirementRecord;
  specPlan?: SpecPlanOutput | null;
  workspace?: WorkspaceContext | null;
}

export type TestDesignCandidateAction = 'REUSE' | 'OPTIMIZE' | 'CREATE' | 'EXCLUDE';

export interface TestDesignCaseDraft {
  testData?: string | null;
  targetKeys?: string[];
  scenarioType?: string | null;
  caseType?: string | null;
  deviceModels?: string[];
  applicableEnds?: string[];
  traceId?: string | null;
  purpose?: string | null;
  passCriteria?: string | null;
  failCriteria?: string | null;
  automationStatus?: string | null;
  remark?: string | null;
  title: string;
  priority: string;
  precondition?: string | null;
  steps: string[];
  expected: string;
  tags?: string[];
}

export interface TestDesignCandidateOutput {
  action: TestDesignCandidateAction;
  sourceDefinitionId?: string | null;
  sourceVersion?: number | null;
  matchScore?: number | null;
  matchReason?: string | null;
  coverageKeys: string[];
  proposedCase: TestDesignCaseDraft;
}

export interface TestDesignSmokeCaseOutput extends TestDesignCaseDraft {
  blocking: boolean;
  coverageKeys: string[];
}

export interface TestDesignGenerationOutput {
  sourceSummary: Record<string, unknown>;
  coverageSummary: Record<string, unknown>;
  candidates: TestDesignCandidateOutput[];
  smokeCases: TestDesignSmokeCaseOutput[];
  uncoveredItems: string[];
}

export interface GenerateTestDesignInput {
  workItem: RequirementRecord;
  brainstormContext?: unknown | null;
  designContext?: unknown | null;
  specPlan: SpecPlanOutput;
  existingCases: Array<{
    testData?: string | null;
    targetKeys?: string[];
    id: string;
    version: number;
    title: string;
    priority: string;
    precondition?: string | null;
    steps: string[];
    expected: string;
    tags?: string[] | null;
    libraryScope: string;
    libraryProjectId?: string | null;
    libraryName: string;
  }>;
  changeSummary?: string | null;
}

export interface ExecuteTaskInput {
  workItem: RequirementRecord;
  specPlan: SpecPlanOutput;
  workspace?: WorkspaceContext | null;
  humanFeedback?: string | null;
}

export interface ExecuteTaskOutput {
  patchSummary: string;
  changedFiles: string[];
  codeChanges: Array<{
    file: string;
    changeType: 'create' | 'update';
    summary: string;
  }>;
  diffArtifacts: Array<{
    repository: string;
    branch: string;
    localPath: string;
    diffStat: string;
    diffText: string;
    untrackedFiles: string[];
  }>;
}

export interface ReviewCodeInput {
  workItem: RequirementRecord;
  specPlan: SpecPlanOutput;
  execution: ExecuteTaskOutput;
  workspace?: WorkspaceContext | null;
  humanFeedback?: string | null;
  previousOutput?: ReviewCodeOutput | null;
}

export interface ReviewCodeOutput {
  issues: string[];
  bugs: string[];
  missingTests: string[];
  suggestions: string[];
  impactScope: string[];
}

export type DailyCodeReviewUnitStatus =
  | 'COMPLETED'
  | 'SKIPPED_NO_SKILL'
  | 'SKIPPED_NO_CHANGES'
  | 'SKIPPED_NO_REPO'
  | 'FAILED';

export interface DailyCodeReviewUnitOutput extends ReviewCodeOutput {
  status: DailyCodeReviewUnitStatus;
  skillHint?: string;
  errorMessage?: string;
}

export interface DailyCodeReviewCommitRef {
  id: string;
  message: string;
  author?: string;
}

export interface DailyCodeReviewRepositoryMapEntry {
  name: string;
  repositoryId: string;
  localPath: string;
}

export interface DailyCodeReviewUnitInput {
  repositoryName: string;
  repositoryId: string | null;
  localPath: string | null;
  ref: string;
  commits: DailyCodeReviewCommitRef[];
  date: string;
  rangeLabel: string;
  /** Server-collected git diffs so the agent does not need shell access. */
  commitDiffBundle?: string;
  /** Review skill discovered on disk before invoking the AI; server-side gate result. */
  discoveredSkill?: { relativePath: string; content: string } | null;
  /**
   * Name → sandbox path map for every repo successfully sandboxed in this
   * generate run, so a skill can resolve sibling repos by name instead of
   * guessing at slug-id folder names.
   */
  workspaceRepositoryMap?: DailyCodeReviewRepositoryMapEntry[];
}

export interface ReviewDailyChangesInput {
  unit: DailyCodeReviewUnitInput;
  workspace?: WorkspaceContext | null;
}

export interface PromptTemplate {
  name: string;
  version: string;
  system: string;
  user: string;
}

export interface StageHistoryRecord {
  stage: StageType;
  status: string;
  input: unknown;
  output: unknown;
  errorMessage: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
}

export interface HumanReviewDecisionInput {
  decision: HumanReviewDecision;
}

// Ideation types

export interface BrainstormInput {
  requirementTitle: string;
  requirementDescription: string;
  previousBriefs?: BrainstormBrief[];
  humanFeedback?: string;
  workspaceContext?: string;
}

export interface BrainstormBrief {
  expandedDescription: string;
  userStories: Array<{
    role: string;
    action: string;
    benefit: string;
  }>;
  edgeCases: string[];
  successMetrics: string[];
  openQuestions: string[];
  assumptions: string[];
  outOfScope: string[];
}

export interface BrainstormOutput {
  brief: BrainstormBrief;
}

export interface GenerateDesignInput {
  requirementTitle: string;
  requirementDescription: string;
  confirmedBrief: BrainstormBrief;
  previousDesigns?: DesignSpec[];
  humanFeedback?: string;
  repositoryComponentContext?: RepositoryComponentContext;
}

/**
 * 'design' = OpenDesign-grounded high-fidelity HTML artifact phase (DesignSpec + 单页 HTML，无需 demoPages)。
 * 'demo' (默认) = 现有可运行 demoPages 落地阶段（保持原有严格契约）。
 */
export type GenerateDesignPhase = 'design' | 'demo';

export interface GenerateDesignOptions {
  phase?: GenerateDesignPhase;
}

export interface DesignSpec {
  overview: string;
  pages: Array<{
    name: string;
    route: string;
    layout: string;
    keyComponents: string[];
    interactions: string[];
  }>;
  demoScenario: string;
  designRationale: string;
}

export interface DemoPage {
  route: string;
  componentName: string;
  componentCode: string;
  mockData: Record<string, unknown>;
  filePath: string;
  /** 主导航/侧栏展示名；FlowX 会尝试写入 navMain/menuItems 等数据数组（最佳努力）。 */
  navLabel?: string;
}

export interface DemoFlow {
  name: string;
  goal: string;
  entry: string;
  states: string[];
}

export interface DemoScope {
  included: string[];
  excluded: string[];
}

export interface DemoArtifact {
  summary: string;
  flows: DemoFlow[];
  scope: DemoScope;
  knownGaps: string[];
}

export interface RepositoryComponentContext {
  componentFiles: string[];
  propTypes: Array<{ name: string; props: string }>;
  pageExamples: Array<{ path: string; code: string }>;
  designTokens?: string;
  /** Sampled route/router/auth snippets — align demo route registration; demo should bypass permission UI hiding for review */
  routingAndAccessHints?: string;
}

/**
 * 落盘后的单页设计稿引用（不含 html 正文）。
 * 路径相对 `.flowx-data/design-artifacts/`。
 */
export interface DesignPageRef {
  id: string;
  title?: string;
  relPath: string;
  bytes: number;
  generatedAt: string;
  artifactId?: string;
  storageProvider?: 'local' | 'oss';
  storageKey?: string;
}

/** Stage output 中某一端的页面清单。 */
export interface DesignSurfaceInventory {
  id: string;
  pages: DesignPageRef[];
}

/** @deprecated 旧单稿引用；新契约使用 DesignPageRef / DesignSurfaceInventory。保留给过渡编译。 */
export interface DesignArtifactRef {
  html?: string;
  relPath?: string;
  generatedAt?: string;
  bytes?: number;
}

export interface DesignSurfaceInput {
  id: string;
  pages: Array<{ id: string; title?: string; html: string }>;
}

export interface GenerateDesignOutput {
  design: DesignSpec;
  demo: DemoArtifact;
  demoPages: DemoPage[];
  /** 设计阶段（phase=design）必填；Demo 阶段可省略。 */
  surfaces?: DesignSurfaceInput[];
}

/** 设计阶段 executor 输出：必含 surfaces（按端多页 HTML），demoPages 可选。 */
export interface DesignPhaseOutput {
  design: DesignSpec;
  demo: DemoArtifact;
  surfaces: DesignSurfaceInput[];
  demoPages?: DemoPage[];
}

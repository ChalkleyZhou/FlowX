import type { PrototypeAnalysis, PrototypeAnalysisInput } from '../prototype-imports/prototype-analysis';
import {
  BrainstormInput,
  BrainstormOutput,
  ExecuteTaskInput,
  ExecuteTaskOutput,
  GenerateDesignInput,
  GenerateDesignOptions,
  GenerateDesignOutput,
  GenerateSpecPlanInput,
  GenerateExecutionSplitInput,
  ExecutionSplitOutput,
  GenerateTestDesignInput,
  ReviewCodeInput,
  ReviewCodeOutput,
  ReviewDailyChangesInput,
  DailyCodeReviewUnitOutput,
  SpecPlanOutput,
  TestDesignGenerationOutput,
  BugReportDraft,
  GenerateBugReportInput,
} from '../common/types';

export const AI_EXECUTOR = Symbol('AI_EXECUTOR');
export const AI_EXECUTOR_REGISTRY = Symbol('AI_EXECUTOR_REGISTRY');

export type AIExecutorProvider = 'codex' | 'cursor';
export type CursorCredentialSource = 'organization' | 'instance' | 'login-state';
export type CodexCredentialSource = 'organization' | 'instance' | 'login-state';

export interface AIInvocationContext {
  requestUserId?: string;
  requestUserDisplayName?: string;
  cursorApiKey?: string;
  cursorCredentialSource?: CursorCredentialSource;
  codexApiKey?: string;
  codexCredentialSource?: CodexCredentialSource;
}

export interface AIExecutor {
  analyzePrototype?(input: PrototypeAnalysisInput, context?: AIInvocationContext): Promise<PrototypeAnalysis>;
  brainstorm(input: BrainstormInput, context?: AIInvocationContext): Promise<BrainstormOutput>;
  generateDesign(
    input: GenerateDesignInput,
    context?: AIInvocationContext,
    options?: GenerateDesignOptions,
  ): Promise<GenerateDesignOutput>;
  generateSpecPlan(
    input: GenerateSpecPlanInput,
    context?: AIInvocationContext,
  ): Promise<SpecPlanOutput>;
  splitExecutionPlan(
    input: GenerateExecutionSplitInput,
    context?: AIInvocationContext,
  ): Promise<ExecutionSplitOutput>;
  generateTestDesign(
    input: GenerateTestDesignInput,
    context?: AIInvocationContext,
  ): Promise<TestDesignGenerationOutput>;
  generateBugReport(input: GenerateBugReportInput, context?: AIInvocationContext): Promise<BugReportDraft>;
  executeTask(input: ExecuteTaskInput, context?: AIInvocationContext): Promise<ExecuteTaskOutput>;
  reviewCode(input: ReviewCodeInput, context?: AIInvocationContext): Promise<ReviewCodeOutput>;
  reviewDailyChanges(
    input: ReviewDailyChangesInput,
    context?: AIInvocationContext,
  ): Promise<DailyCodeReviewUnitOutput>;
}

export interface AIExecutorRegistry {
  get(provider: AIExecutorProvider): AIExecutor;
  list(): AIExecutorProvider[];
}

import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AI_EXECUTOR_REGISTRY, type AIExecutorProvider, type AIExecutorRegistry } from '../ai/ai-executor';
import { AiInvocationContextService } from '../ai/ai-invocation-context.service';
import type { CodexAiExecutor } from '../ai/codex-ai.executor';
import answerSchema from '../ai/dingtalk-robot-answer.output.schema.json';
import planSchema from '../ai/dingtalk-robot-plan.output.schema.json';
import { buildDingTalkRobotAnswerPrompt, buildDingTalkRobotPlanPrompt } from '../prompts/dingtalk-robot.prompt';
import type { WorkItemScopeProject } from '../work-items/work-item-insight.service';
import type { DingTalkRobotCaller } from './dingtalk-robot-identity.service';

const DEFAULT_AI_TIMEOUT_MS = 120_000;
const queryProps = planSchema.properties.queries.items.properties;
const STRING_FIELDS = ['projectId', 'versionId', 'member', 'target', 'keyword', 'label', 'status', 'kind', 'priority', 'collection'] as const;

export type RobotQuery = Record<(typeof STRING_FIELDS)[number], string> & {
  tool: string;
  memberRole: 'OWNER' | 'PARTICIPANT' | 'VERIFIER';
  unfinishedOnly: boolean;
  workItemStatuses: string[];
  severities: string[];
  planningStatus: string;
  limit: number;
};

export type RobotPlan = { intent: 'QUERY' | 'READ_ONLY' | 'UNSUPPORTED' | 'UNCLEAR'; queries: RobotQuery[] };
export type RobotAnswer = { title: string; answer: string };

export class DingTalkRobotAiUnavailableError extends Error {}

export function parseRobotPlan(raw: unknown, projects: WorkItemScopeProject[]): RobotPlan {
  const value = record(raw);
  const intent = oneOf(value.intent, planSchema.properties.intent.enum) as RobotPlan['intent'];
  if (intent !== 'QUERY') return { intent, queries: [] };
  if (!Array.isArray(value.queries) || value.queries.length === 0 || value.queries.length > planSchema.properties.queries.maxItems) {
    throw new Error('Invalid robot plan queries.');
  }
  const queries: RobotQuery[] = [];
  for (const item of value.queries) {
    const source = record(item);
    const strings = Object.fromEntries(STRING_FIELDS.map((field) => [field, text(source[field])])) as Record<(typeof STRING_FIELDS)[number], string>;
    const project = strings.projectId
      ? projects.find((candidate) => candidate.id === strings.projectId)
      : strings.versionId ? projects.find((candidate) => candidate.versions.some((version) => version.id === strings.versionId)) : undefined;
    if ((strings.projectId && !project) || (strings.versionId && !project?.versions.some((version) => version.id === strings.versionId))) {
      return { intent: 'UNCLEAR', queries: [] };
    }
    if (typeof source.unfinishedOnly !== 'boolean' || typeof source.limit !== 'number' || !Number.isFinite(source.limit)) {
      throw new Error('Invalid robot query.');
    }
    queries.push({
      ...strings,
      projectId: project?.id ?? '',
      tool: oneOf(source.tool, queryProps.tool.enum),
      memberRole: oneOf(source.memberRole, queryProps.memberRole.enum) as RobotQuery['memberRole'],
      unfinishedOnly: source.unfinishedOnly,
      workItemStatuses: manyOf(source.workItemStatuses, queryProps.workItemStatuses.items.enum),
      severities: manyOf(source.severities, queryProps.severities.items.enum),
      planningStatus: oneOf(source.planningStatus, queryProps.planningStatus.enum),
      limit: Math.min(queryProps.limit.maximum, Math.max(queryProps.limit.minimum, Math.floor(source.limit))),
    });
  }
  return { intent, queries };
}

export function parseRobotAnswer(raw: unknown): RobotAnswer {
  const value = record(raw);
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  const answer = typeof value.answer === 'string' ? value.answer.trim() : '';
  if (!title || !answer) throw new Error('Invalid robot answer.');
  return {
    title: title.slice(0, answerSchema.properties.title.maxLength),
    answer: answer.slice(0, answerSchema.properties.answer.maxLength),
  };
}

function record(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid robot AI output.');
  return value as Record<string, unknown>;
}

function text(value: unknown) {
  if (typeof value !== 'string') throw new Error('Invalid robot query text.');
  return value.trim().slice(0, 120);
}

function oneOf(value: unknown, allowed: string[]) {
  if (typeof value !== 'string' || !allowed.includes(value)) throw new Error('Invalid robot query value.');
  return value;
}

function manyOf(value: unknown, allowed: string[]) {
  if (!Array.isArray(value)) throw new Error('Invalid robot query list.');
  return [...new Set(value.map((item) => oneOf(item, allowed)))];
}

@Injectable()
export class DingTalkRobotAiService {
  private readonly logger = new Logger(DingTalkRobotAiService.name);

  constructor(
    @Inject(AI_EXECUTOR_REGISTRY) private readonly registry: AIExecutorRegistry,
    private readonly aiContext: AiInvocationContextService,
    private readonly config: ConfigService,
  ) {}

  async plan(question: string, projects: WorkItemScopeProject[], caller: DingTalkRobotCaller) {
    const providers = await this.aiContext.resolveOnlineProviderCandidates(caller.organizationId).catch((error: unknown) => {
      if (error instanceof BadRequestException) throw new DingTalkRobotAiUnavailableError();
      throw error;
    });
    const prompt = buildDingTalkRobotPlanPrompt(question, caller.displayName, projects);
    let lastError: unknown;
    for (const provider of providers) {
      try {
        const raw = await this.run(provider, caller, 'dingtalk-robot-plan.output.schema.json', 'dingtalk robot plan', prompt);
        return { provider, plan: parseRobotPlan(raw, projects) };
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`钉钉机器人查询规划失败 provider=${provider}`);
        if (!/AUTH_|authentication failed|invalid[_ ]api[_ ]key|credential/i.test(message)) break;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Robot AI failed.');
  }

  async answer(provider: AIExecutorProvider, question: string, results: unknown, caller: DingTalkRobotCaller, onTextDelta?: (delta: string) => void) {
    const prompt = buildDingTalkRobotAnswerPrompt(question, caller.displayName, results);
    const raw = await this.run(provider, caller, 'dingtalk-robot-answer.output.schema.json', 'dingtalk robot answer', prompt, provider === 'cursor' ? onTextDelta : undefined);
    return parseRobotAnswer(raw);
  }

  private async run(provider: AIExecutorProvider, caller: DingTalkRobotCaller, schema: string, stage: string, prompt: string, onTextDelta?: (delta: string) => void) {
    const configured = Number(this.config.get<string>('DINGTALK_ROBOT_AI_TIMEOUT_MS'));
    const timeoutMs = Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : DEFAULT_AI_TIMEOUT_MS;
    const context = await this.aiContext.resolveInvocationContext(provider, {
      flowxUserId: caller.userId,
      displayName: caller.displayName,
      flowxOrganizationId: caller.organizationId,
      providerOrganizationId: caller.corpId,
      organizationName: caller.organizationName,
    });
    return (this.registry.get(provider) as CodexAiExecutor).runStructuredJsonStage<unknown>(
      schema, prompt, stage, context, onTextDelta ? { timeoutMs, onTextDelta } : { timeoutMs },
    );
  }
}

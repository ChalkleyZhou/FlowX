import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { resolvePublicWebBaseUrl } from '../common/public-web-base-url';
import { OrganizationContextService } from '../prisma/organization-context.service';
import { WorkItemInsightService } from '../work-items/work-item-insight.service';
import { DingTalkRobotAiService, DingTalkRobotAiUnavailableError } from './dingtalk-robot-ai.service';
import { DingTalkRobotCardStream, readPartialRobotAnswer } from './dingtalk-robot-card-stream';
import { DingTalkRobotCardService } from './dingtalk-robot-card.service';
import { sanitizeRobotContext } from './dingtalk-robot-context';
import { DingTalkRobotIdentityService, type DingTalkRobotCaller } from './dingtalk-robot-identity.service';
import { DingTalkRobotQueryService } from './dingtalk-robot-query.service';
import { ROBOT_HELP, sanitizeRobotAnswer, sanitizeStreamingRobotAnswer } from './dingtalk-robot-reply';

const DEDUPE_TTL_MS = 10 * 60 * 1000;
const MAX_DEDUPE_ENTRIES = 5000;
const MAX_CONCURRENT_QUERIES = 3;
const MAX_QUESTION_LENGTH = 500;

type RobotMessage = {
  msgId: string;
  corpId: string;
  staffId: string;
  conversationType: '1' | '2';
  conversationId: string;
  robotCode: string;
  msgtype: string;
  text: string;
  sessionWebhook: string;
};

type ReplyTarget = {
  message: RobotMessage;
  cardId: string | null;
};

const REJECTED_INTENTS = {
  READ_ONLY: '我目前只能查询信息，修改数据请到 FlowX 网页操作。',
  UNCLEAR: '我没能确定要查询的范围，请补充项目、版本或工作项名称后再问一次。',
  UNSUPPORTED: ROBOT_HELP,
};

@Injectable()
export class DingTalkRobotService {
  private readonly logger = new Logger(DingTalkRobotService.name);
  private readonly seen = new Map<string, number>();
  private readonly busyCallers = new Set<string>();
  private activeQueries = 0;

  constructor(
    private readonly identity: DingTalkRobotIdentityService,
    private readonly ai: DingTalkRobotAiService,
    private readonly insight: WorkItemInsightService,
    private readonly queries: DingTalkRobotQueryService,
    private readonly organizationContext: OrganizationContextService,
    private readonly cards: DingTalkRobotCardService,
    private readonly config: ConfigService,
  ) {}

  async handle(raw: string) {
    const message = parseRobotMessage(raw);
    if (!message || this.isDuplicate(message.msgId)) return;
    const reply: ReplyTarget = { message, cardId: null };
    try {
      const outcome = await this.process(reply);
      this.logger.log(`钉钉机器人消息 msgId=${message.msgId} outcome=${outcome}`);
    } catch (error) {
      this.logger.warn(`钉钉机器人消息处理失败 msgId=${message.msgId} error=${error instanceof Error ? `${error.name}: ${error.message}` : 'unknown'}`);
      await this.respond(reply, '暂时无法处理这次提问，请稍后重试。', undefined, true).catch(() => undefined);
    }
  }

  private async process(reply: ReplyTarget) {
    const { message } = reply;
    if (message.msgtype !== 'text') {
      await this.respond(reply, '目前只支持文字提问。');
      return 'UNSUPPORTED_TYPE';
    }
    const question = message.text.trim();
    if (!question || question.length > MAX_QUESTION_LENGTH) {
      await this.respond(reply, question ? `问题太长了，请控制在 ${MAX_QUESTION_LENGTH} 字以内。` : ROBOT_HELP);
      return 'INVALID_QUESTION';
    }
    if (!message.corpId || !message.staffId) {
      await this.respond(reply, '无法确认你的钉钉企业身份。');
      return 'NO_IDENTITY';
    }

    const key = `${message.corpId}:${message.staffId}`;
    if (this.busyCallers.has(key)) {
      await this.respond(reply, '上一个问题还在处理中，请稍等。');
      return 'CALLER_BUSY';
    }
    if (this.activeQueries >= MAX_CONCURRENT_QUERIES) {
      await this.respond(reply, '当前提问较多，请稍后重试。');
      return 'BUSY';
    }
    this.busyCallers.add(key);
    this.activeQueries += 1;
    try {
      const caller = await this.identity.resolve(message.corpId, message.staffId);
      if (!caller) {
        await this.respond(reply, '没有找到你可用的 FlowX 账号，请联系管理员同步钉钉用户，或先用钉钉登录 FlowX。');
        return 'UNKNOWN_CALLER';
      }
      return await this.organizationContext.run({ organizationId: caller.organizationId }, () =>
        this.answer(reply, caller, question));
    } finally {
      this.busyCallers.delete(key);
      this.activeQueries -= 1;
    }
  }

  private async answer(reply: ReplyTarget, caller: DingTalkRobotCaller, question: string) {
    const { message } = reply;
    const projects = await this.insight.listScopeProjects(caller.organizationId);
    reply.cardId = await this.cards.open({
      corpId: message.corpId,
      conversationType: message.conversationType,
      conversationId: message.conversationId,
      staffId: message.staffId,
      robotCode: message.robotCode,
    });
    if (!reply.cardId) await this.respond(reply, '正在查询，请稍等…').catch(() => undefined);
    let planned;
    try {
      planned = await this.ai.plan(question, projects, caller);
    } catch (error) {
      if (error instanceof DingTalkRobotAiUnavailableError) {
        await this.respond(reply, '当前组织未配置 AI 凭据，暂时无法理解问题。', undefined, true);
        return 'AI_UNAVAILABLE';
      }
      await this.respond(reply, 'AI 暂时无法理解这次提问，请稍后重试。', undefined, true);
      return 'AI_FAILED';
    }
    const { plan, provider } = planned;
    if (plan.intent !== 'QUERY') {
      await this.respond(reply, REJECTED_INTENTS[plan.intent]);
      return plan.intent;
    }

    // AI 规划耗时较长，读取数据前再次确认成员身份。
    if (!await this.stillCaller(message, caller)) return this.rejectChanged(reply);
    const webBaseUrl = resolvePublicWebBaseUrl({ FLOWX_WEB_BASE_URL: this.config.get<string>('FLOWX_WEB_BASE_URL') });
    const results = sanitizeRobotContext(await this.queries.execute(plan.queries, caller, projects, webBaseUrl), webBaseUrl);
    const cardId = reply.cardId;
    const stream = cardId && provider === 'cursor' ? this.cardStream(message, caller, cardId) : null;
    let partial = '';
    let answer;
    try {
      answer = stream
        ? await this.ai.answer(provider, question, results, caller, (delta) => {
            if (!stream.active) return;
            partial += delta;
            stream.push(sanitizeStreamingRobotAnswer(readPartialRobotAnswer(partial), webBaseUrl));
          })
        : await this.ai.answer(provider, question, results, caller);
    } catch {
      await stream?.stop();
      await this.respond(reply, 'AI 暂时无法整理这次查询结果，请稍后重试。', undefined, true);
      return 'AI_FAILED';
    }
    // 等中间帧结束，避免它覆盖最终回答。
    await stream?.stop();
    if (!await this.stillCaller(message, caller)) return this.rejectChanged(reply);
    await this.respond(reply, sanitizeRobotAnswer(answer.answer, webBaseUrl), answer.title);
    return plan.intent;
  }

  private cardStream(message: RobotMessage, caller: DingTalkRobotCaller, cardId: string) {
    const stream: DingTalkRobotCardStream = new DingTalkRobotCardStream(
      async (content) => {
        if (!await this.stillCaller(message, caller)) throw new Error('caller changed');
        if (stream.active) await this.cards.stream(message.corpId, cardId, content);
      },
      (error) => this.logger.warn(`钉钉机器人 AI 卡片流式更新失败 key=${this.cards.contentKey()} error=${error instanceof Error ? `${error.name}: ${error.message}` : 'unknown'}`),
    );
    return stream;
  }

  private async stillCaller(message: RobotMessage, caller: DingTalkRobotCaller) {
    const current = await this.identity.resolve(message.corpId, message.staffId);
    return current?.userId === caller.userId && current.organizationId === caller.organizationId;
  }

  private async rejectChanged(reply: ReplyTarget) {
    await this.respond(reply, '你的 FlowX 账号状态已变化，无法返回查询结果。', undefined, true);
    return 'CALLER_CHANGED';
  }

  private async respond(reply: ReplyTarget, content: string, title?: string, failed = false) {
    if (reply.cardId) {
      try {
        await this.cards.finish(reply.message.corpId, reply.cardId, content, failed);
        return;
      } catch (error) {
        this.logger.warn(`钉钉机器人 AI 卡片更新失败 key=${this.cards.contentKey()} error=${error instanceof Error ? `${error.name}: ${error.message}` : 'unknown'}`);
        reply.cardId = null;
      }
    }
    await this.reply(reply.message, content, title);
  }

  private async reply(message: RobotMessage, content: string, title?: string) {
    const body = title
      ? { msgtype: 'markdown', markdown: { title, text: content } }
      : { msgtype: 'text', text: { content } };
    const response = await fetch(message.sessionWebhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    const payload = (await response.json().catch(() => null)) as { errcode?: number } | null;
    if (!response.ok || Number(payload?.errcode ?? -1) !== 0) {
      throw new Error(`DingTalk robot reply failed: ${response.status}`);
    }
  }

  private isDuplicate(msgId: string) {
    const now = Date.now();
    for (const [id, seenAt] of this.seen) {
      if (now - seenAt <= DEDUPE_TTL_MS && this.seen.size < MAX_DEDUPE_ENTRIES) break;
      this.seen.delete(id);
    }
    if (this.seen.has(msgId)) return true;
    this.seen.set(msgId, now);
    return false;
  }
}

export function parseRobotMessage(raw: string): RobotMessage | null {
  let value: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    value = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const msgId = text(value.msgId);
  const conversationType = text(value.conversationType);
  const sessionWebhook = safeWebhook(text(value.sessionWebhook));
  if (!msgId || !sessionWebhook || (conversationType !== '1' && conversationType !== '2')) return null;
  const corpId = text(value.chatbotCorpId);
  const textBody = value.text && typeof value.text === 'object' ? value.text as Record<string, unknown> : {};
  return {
    msgId,
    corpId,
    staffId: corpId && text(value.senderCorpId) === corpId ? text(value.senderStaffId) : '',
    conversationType,
    conversationId: text(value.conversationId),
    robotCode: text(value.robotCode),
    msgtype: text(value.msgtype),
    text: text(textBody.content),
    sessionWebhook,
  };
}

function safeWebhook(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'oapi.dingtalk.com' && !url.port ? url.toString() : null;
  } catch {
    return null;
  }
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

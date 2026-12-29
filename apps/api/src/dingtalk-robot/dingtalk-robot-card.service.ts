import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DingTalkNotificationService } from '../notifications/dingtalk-notification.service';

const DEFAULT_CARD_CONTENT_KEY = 'content';
const CARD_STATUS_KEY = 'flowStatus';
const CARD_STATUS_PROCESSING = '1';
const CREATE_URL = 'https://api.dingtalk.com/v1.0/card/instances/createAndDeliver';
const STREAM_URL = 'https://api.dingtalk.com/v1.0/card/streaming';
const MAX_CARD_CONTENT_BYTES = 3 * 1024;
const CARD_CONTENT_TRUNCATED = '\n\n（内容过长，已截断）';

export type DingTalkRobotCardTarget = {
  corpId: string;
  conversationType: '1' | '2';
  conversationId: string;
  staffId: string;
  robotCode: string;
};

/** 向当前会话投放 AI 卡片，并在查询结束后写入最终回答。 */
@Injectable()
export class DingTalkRobotCardService {
  private readonly logger = new Logger(DingTalkRobotCardService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly dingTalk: DingTalkNotificationService,
  ) {}

  templateId() {
    return this.config.get<string>('DINGTALK_ROBOT_CARD_TEMPLATE_ID')?.trim() || '';
  }

  contentKey() {
    return this.config.get<string>('DINGTALK_ROBOT_CARD_CONTENT_KEY')?.trim() || DEFAULT_CARD_CONTENT_KEY;
  }

  async open(target: DingTalkRobotCardTarget) {
    const cardTemplateId = this.templateId();
    if (!cardTemplateId) return null;
    const robotCode = target.robotCode || this.config.get<string>('DINGTALK_APP_ID')?.trim() || '';
    const openSpaceId = target.conversationType === '2'
      ? target.conversationId && `dtv1.card//IM_GROUP.${target.conversationId}`
      : target.staffId && `dtv1.card//IM_ROBOT.${target.staffId}`;
    if (!robotCode || !openSpaceId) return null;

    const outTrackId = randomUUID();
    const group = target.conversationType === '2';
    try {
      await this.request(target.corpId, CREATE_URL, 'POST', {
        cardTemplateId,
        outTrackId,
        callbackType: 'STREAM',
        cardData: { cardParamMap: { [this.contentKey()]: '', [CARD_STATUS_KEY]: CARD_STATUS_PROCESSING } },
        openSpaceId,
        userIdType: 1,
        ...(group
          ? {
              imGroupOpenSpaceModel: { supportForward: true },
              imGroupOpenDeliverModel: { robotCode },
            }
          : {
              imRobotOpenSpaceModel: { supportForward: true },
              imRobotOpenDeliverModel: { spaceType: 'IM_ROBOT', robotCode },
            }),
      });
      return outTrackId;
    } catch (error) {
      this.logger.warn(`钉钉机器人 AI 卡片投放失败 error=${formatCardError(error)}`);
      return null;
    }
  }

  async stream(corpId: string, outTrackId: string, content: string) {
    await this.write(corpId, outTrackId, content, false, false);
  }

  async finish(corpId: string, outTrackId: string, content: string, failed = false) {
    await this.write(corpId, outTrackId, content, !failed, failed);
  }

  private async write(corpId: string, outTrackId: string, content: string, isFinalize: boolean, isError: boolean) {
    await this.request(corpId, STREAM_URL, 'PUT', {
      outTrackId,
      guid: randomUUID(),
      key: this.contentKey(),
      content: clipCardContent(content),
      isFull: true,
      isFinalize,
      isError,
    });
  }

  private async request(corpId: string, url: string, method: 'POST' | 'PUT', body: unknown) {
    const token = await this.dingTalk.getCorpAccessToken(corpId);
    const response = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-acs-dingtalk-access-token': token,
      },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    const payload = (await response.json().catch(() => null)) as CardApiPayload | null;
    const deliverFailed = payload?.result && typeof payload.result === 'object'
      && payload.result.deliverResults?.some((item) => item.success === false);
    if (!response.ok || payload?.success === false || payload?.result === false || deliverFailed) {
      throw new Error(formatCardApiError(response.status, payload));
    }
  }
}

type CardApiPayload = {
  success?: boolean;
  code?: string;
  message?: string;
  requestid?: string;
  requestId?: string;
  result?: boolean | { deliverResults?: Array<{ success?: boolean; errorMsg?: string; spaceType?: string }> };
};

function formatCardApiError(status: number, payload: CardApiPayload | null) {
  const parts = [`status=${status}`];
  const code = textField(payload?.code);
  const message = textField(payload?.message);
  const requestId = textField(payload?.requestid) || textField(payload?.requestId);
  if (code) parts.push(`code=${code}`);
  if (message) parts.push(`message=${message}`);
  if (requestId) parts.push(`requestId=${requestId}`);
  if (payload?.result && typeof payload.result === 'object') {
    const deliverErrors = (payload.result.deliverResults ?? [])
      .filter((item) => item.success === false)
      .map((item) => [textField(item.spaceType), textField(item.errorMsg)].filter(Boolean).join(':'))
      .filter(Boolean);
    if (deliverErrors.length) parts.push(`deliver=${deliverErrors.join('; ')}`);
  }
  return `DingTalk card request failed: ${parts.join(' ')}`;
}

function formatCardError(error: unknown) {
  if (error instanceof Error) {
    const message = error.message.trim();
    return message ? `${error.name}: ${message}` : error.name;
  }
  return 'unknown';
}

function textField(value: unknown) {
  return typeof value === 'string' ? value.trim().slice(0, 300) : '';
}

function clipCardContent(content: string) {
  const text = content.trim() || '没有可展示的回答。';
  if (Buffer.byteLength(text, 'utf8') <= MAX_CARD_CONTENT_BYTES) return text;
  let clipped = text;
  while (clipped && Buffer.byteLength(`${clipped}${CARD_CONTENT_TRUNCATED}`, 'utf8') > MAX_CARD_CONTENT_BYTES) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}${CARD_CONTENT_TRUNCATED}`;
}

import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DingTalkNotificationService } from '../notifications/dingtalk-notification.service';

const CARD_CONTENT_KEY = 'content';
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
        cardData: { cardParamMap: { [CARD_CONTENT_KEY]: '', [CARD_STATUS_KEY]: CARD_STATUS_PROCESSING } },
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
      this.logger.warn(`钉钉机器人 AI 卡片投放失败 error=${error instanceof Error ? error.name : 'unknown'}`);
      return null;
    }
  }

  async finish(corpId: string, outTrackId: string, content: string, failed = false) {
    await this.request(corpId, STREAM_URL, 'PUT', {
      outTrackId,
      guid: randomUUID(),
      key: CARD_CONTENT_KEY,
      content: clipCardContent(content),
      isFull: true,
      isFinalize: !failed,
      isError: failed,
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
    const payload = (await response.json().catch(() => null)) as {
      success?: boolean;
      result?: boolean | { deliverResults?: Array<{ success?: boolean }> };
    } | null;
    const deliverFailed = payload?.result && typeof payload.result === 'object'
      && payload.result.deliverResults?.some((item) => item.success === false);
    if (!response.ok || payload?.success === false || payload?.result === false || deliverFailed) {
      throw new Error(`DingTalk card request failed: ${response.status}`);
    }
  }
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

import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DingTalkRobotCardService } from './dingtalk-robot-card.service';

const target = {
  corpId: 'c1',
  conversationType: '1' as const,
  conversationId: '',
  staffId: 's1',
  robotCode: 'robot-1',
};

describe('DingTalkRobotCardService', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  function create(templateId?: string, contentKey?: string) {
    const dingTalk = { getCorpAccessToken: vi.fn(async () => 'token-1') };
    const config = {
      get: (key: string) => {
        if (key === 'DINGTALK_ROBOT_CARD_TEMPLATE_ID') return templateId;
        if (key === 'DINGTALK_ROBOT_CARD_CONTENT_KEY') return contentKey;
        if (key === 'DINGTALK_APP_ID') return 'app-1';
        return undefined;
      },
    };
    return { service: new DingTalkRobotCardService(config as never, dingTalk as never), dingTalk };
  }

  it('未配置模板时不投放卡片', async () => {
    const { service, dingTalk } = create();
    await expect(service.open(target)).resolves.toBeNull();
    expect(dingTalk.getCorpAccessToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('单聊投放 AI 卡片并写入最终内容', async () => {
    const { service } = create('tpl.schema');
    const outTrackId = await service.open(target);
    expect(outTrackId).toMatch(/^[0-9a-f-]{36}$/);
    await service.finish('c1', outTrackId!, '你有 7 个未修复缺陷。');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.dingtalk.com/v1.0/card/instances/createAndDeliver');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toMatchObject({
      cardTemplateId: 'tpl.schema',
      outTrackId,
      openSpaceId: 'dtv1.card//IM_ROBOT.s1',
      imRobotOpenDeliverModel: { spaceType: 'IM_ROBOT', robotCode: 'robot-1' },
      cardData: { cardParamMap: { content: '', flowStatus: '1' } },
    });
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.dingtalk.com/v1.0/card/streaming');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string)).toMatchObject({
      outTrackId,
      key: 'content',
      content: '你有 7 个未修复缺陷。',
      isFull: true,
      isFinalize: true,
      isError: false,
    });
  });

  it('可配置卡片 Markdown 变量名', async () => {
    const { service } = create('tpl.schema', 'msgContent');
    const outTrackId = await service.open(target);
    await service.finish('c1', outTrackId!, '你有 7 个未修复缺陷。');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string).cardData.cardParamMap).toMatchObject({
      msgContent: '', flowStatus: '1',
    });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string)).toMatchObject({
      key: 'msgContent',
      content: '你有 7 个未修复缺陷。',
    });
  });

  it('中间帧以非结束状态写入当前全文', async () => {
    const { service } = create('tpl.schema', 'markdown');
    await service.stream('c1', 'card-1', '你有');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.dingtalk.com/v1.0/card/streaming');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toMatchObject({
      outTrackId: 'card-1', key: 'markdown', content: '你有', isFull: true, isFinalize: false, isError: false,
    });
  });

  it('群聊使用会话 ID 投放', async () => {
    const { service } = create('tpl.schema');
    await service.open({ ...target, conversationType: '2', conversationId: 'cid-1' });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toMatchObject({
      openSpaceId: 'dtv1.card//IM_GROUP.cid-1',
      imGroupOpenDeliverModel: { robotCode: 'robot-1' },
    });
  });

  it('投放失败时返回空并记录钉钉错误码和说明', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false, status: 403,
      json: async () => ({ success: false, code: 'Forbidden.AccessDenied', message: 'Card.Instance.Write missing', requestid: 'req-1' }),
    });
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service } = create('tpl.schema');
    await expect(service.open(target)).resolves.toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('status=403'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('code=Forbidden.AccessDenied'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('message=Card.Instance.Write missing'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('requestId=req-1'));
    warn.mockRestore();
  });

  it('场域投放失败时同样回退', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true, status: 200,
      json: async () => ({ success: true, result: { deliverResults: [{ success: false, spaceType: 'IM_GROUP', errorMsg: 'robot not in conversation' }] } }),
    });
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service } = create('tpl.schema');
    await expect(service.open(target)).resolves.toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('deliver=IM_GROUP:robot not in conversation'));
    warn.mockRestore();
  });

  it('过长回答在写入卡片前截断', async () => {
    const { service } = create('tpl.schema');
    const outTrackId = await service.open(target);
    await service.finish('c1', outTrackId!, '测'.repeat(2000));
    const content = JSON.parse(fetchMock.mock.calls[1][1].body as string).content as string;
    expect(Buffer.byteLength(content, 'utf8')).toBeLessThanOrEqual(3 * 1024);
    expect(content.endsWith('（内容过长，已截断）')).toBe(true);
  });
});

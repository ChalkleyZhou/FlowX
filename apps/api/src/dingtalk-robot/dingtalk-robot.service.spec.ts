import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OrganizationContextService } from '../prisma/organization-context.service';
import { DingTalkRobotAiUnavailableError } from './dingtalk-robot-ai.service';
import { DingTalkRobotService, parseRobotMessage } from './dingtalk-robot.service';

const caller = { userId: 'u1', displayName: '张三', organizationId: 'o1', organizationName: '组织', corpId: 'c1' };
const webhook = 'https://oapi.dingtalk.com/robot/sendBySession?session=abc';
const queries = [{ tool: 'WORK_ITEMS' }];
let sequence = 0;

function message(overrides: Record<string, unknown> = {}) {
  sequence += 1;
  return JSON.stringify({
    msgId: `m${sequence}`, conversationType: '1', chatbotCorpId: 'c1', senderCorpId: 'c1', senderStaffId: 's1',
    msgtype: 'text', text: { content: ' 我还有几个 Bug 没修复 ' }, sessionWebhook: webhook, ...overrides,
  });
}

describe('DingTalkRobotService', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200, json: async () => ({ errcode: 0 }) });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const replies = () => fetchMock.mock.calls.map(([, init]) => {
    const body = JSON.parse(init.body as string);
    return (body.markdown?.text ?? body.text?.content) as string;
  });

  function create() {
    const organizationContext = new OrganizationContextService();
    const identity = { resolve: vi.fn(async () => caller as typeof caller | null) };
    const ai = {
      plan: vi.fn(async () => ({ provider: 'codex', plan: { intent: 'QUERY', queries } })),
      answer: vi.fn(async () => ({ title: '缺陷', answer: '你有 7 个未修复缺陷。' })),
    };
    const queryService = {
      execute: vi.fn(async () => {
        expect(organizationContext.getScope()).toEqual({ organizationId: 'o1' });
        return [{ data: { total: 7, token: 'x' } }];
      }),
    };
    const cards = {
      open: vi.fn(async () => null as string | null),
      finish: vi.fn(async () => undefined),
      stream: vi.fn(async () => undefined),
      contentKey: vi.fn(() => 'content'),
    };
    const config = { get: (key: string) => (key === 'FLOWX_WEB_BASE_URL' ? 'https://flowx.example.com/' : undefined) };
    const service = new DingTalkRobotService(identity as never, ai as never, { listScopeProjects: async () => [] } as never, queryService as never, organizationContext, cards as never, config as never);
    return { service, identity, ai, queryService, cards };
  }

  it.each(['1', '2'])('会话类型 %s 规划、查询并由 AI 作答', async (conversationType) => {
    const { service, identity, ai, queryService } = create();
    await service.handle(message({ conversationType }));
    expect(identity.resolve).toHaveBeenCalledWith('c1', 's1');
    expect(ai.plan).toHaveBeenCalledWith('我还有几个 Bug 没修复', [], caller);
    expect(queryService.execute).toHaveBeenCalledWith(queries, caller, [], 'https://flowx.example.com');
    expect(ai.answer).toHaveBeenCalledWith('codex', '我还有几个 Bug 没修复', [{ data: { total: 7 } }], caller);
    expect(replies()).toEqual(['正在查询，请稍等…', '你有 7 个未修复缺陷。']);
  });

  it('忽略重复消息和非钉钉回调地址', async () => {
    const { service, ai } = create();
    const raw = message();
    await service.handle(raw);
    await service.handle(raw);
    await service.handle(message({ sessionWebhook: 'https://evil.example.com/x' }));
    expect(parseRobotMessage('not json')).toBeNull();
    expect(parseRobotMessage(message({ sessionWebhook: 'http://oapi.dingtalk.com/x' }))).toBeNull();
    expect(ai.plan).toHaveBeenCalledTimes(1);
  });

  it('身份不匹配时不调用 AI', async () => {
    const { service, identity, ai } = create();
    await service.handle(message({ senderCorpId: 'c2' }));
    identity.resolve.mockResolvedValueOnce(null);
    await service.handle(message());
    await service.handle(message({ msgtype: 'picture' }));
    expect(ai.plan).not.toHaveBeenCalled();
    expect(replies()).toEqual(['无法确认你的钉钉企业身份。', expect.stringContaining('同步钉钉用户'), '目前只支持文字提问。']);
  });

  it('写操作和 AI 失败都给出提示', async () => {
    const { service, ai, queryService } = create();
    ai.plan.mockResolvedValueOnce({ provider: 'codex', plan: { intent: 'READ_ONLY', queries: [] } });
    await service.handle(message());
    ai.plan.mockRejectedValueOnce(new DingTalkRobotAiUnavailableError());
    await service.handle(message());
    ai.plan.mockRejectedValueOnce(new Error('secret stderr'));
    await service.handle(message());
    expect(queryService.execute).not.toHaveBeenCalled();
    ai.answer.mockRejectedValueOnce(new Error('secret stderr'));
    await service.handle(message());
    const all = replies().join('\n');
    for (const text of ['只能查询信息', '未配置 AI 凭据', 'AI 暂时无法理解', 'AI 暂时无法整理']) expect(all).toContain(text);
    expect(all).not.toContain('secret stderr');
  });

  it('处理期间成员失效则不返回数据', async () => {
    const { service, identity, queryService } = create();
    identity.resolve.mockResolvedValueOnce(caller).mockResolvedValueOnce(null);
    await service.handle(message());
    expect(queryService.execute).not.toHaveBeenCalled();
    identity.resolve.mockResolvedValueOnce(caller).mockResolvedValueOnce(caller).mockResolvedValueOnce(null);
    await service.handle(message());
    expect(replies().at(-1)).toContain('账号状态已变化');
  });

  it('同一提问人并发时只处理一个', async () => {
    const { service, ai } = create();
    let release!: () => void;
    ai.plan.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve({ provider: 'codex', plan: { intent: 'UNSUPPORTED', queries: [] } }); }));
    const first = service.handle(message());
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    await service.handle(message());
    expect(replies()).toContain('上一个问题还在处理中，请稍等。');
    release();
    await first;
    await service.handle(message());
    expect(ai.plan).toHaveBeenCalledTimes(2);
  });

  it('配置卡片后用 AI 卡片回复，不再发送等待文字', async () => {
    const { service, cards } = create();
    cards.open.mockResolvedValueOnce('card-1');
    await service.handle(message({ conversationId: 'cid-1', robotCode: 'robot-1' }));
    expect(cards.open).toHaveBeenCalledWith({
      corpId: 'c1', conversationType: '1', conversationId: 'cid-1', staffId: 's1', robotCode: 'robot-1',
    });
    expect(cards.finish).toHaveBeenCalledWith('c1', 'card-1', '你有 7 个未修复缺陷。', false);
    expect(replies()).toEqual([]);
  });

  function streamingAnswer(ai: ReturnType<typeof create>['ai'], delta: string, wait: () => Promise<unknown>, fail = false) {
    ai.plan.mockResolvedValueOnce({ provider: 'cursor', plan: { intent: 'QUERY', queries } });
    ai.answer.mockImplementationOnce((async (...args: unknown[]) => {
      (args[4] as (text: string) => void)(delta);
      await wait();
      if (fail) throw new Error('secret stderr');
      return { title: '缺陷', answer: '你有 7 个未修复缺陷。' };
    }) as never);
  }

  it('Cursor 作答时把过滤后的增量推送到卡片，再写入最终回答', async () => {
    const { service, ai, cards } = create();
    cards.open.mockResolvedValueOnce('card-1');
    streamingAnswer(ai, '{"title":"缺陷","answer":"你有 [x](https://evil.com) [y', () => vi.waitFor(() => expect(cards.stream).toHaveBeenCalled()));
    await service.handle(message());
    expect(cards.stream).toHaveBeenCalledWith('c1', 'card-1', '你有 x');
    expect(cards.finish).toHaveBeenCalledWith('c1', 'card-1', '你有 7 个未修复缺陷。', false);
    expect(cards.stream.mock.invocationCallOrder[0]).toBeLessThan(cards.finish.mock.invocationCallOrder[0]);
  });

  it('中间帧失败不影响最终回答', async () => {
    const { service, ai, cards } = create();
    cards.open.mockResolvedValueOnce('card-1');
    cards.stream.mockRejectedValueOnce(new Error('stream failed'));
    streamingAnswer(ai, '{"answer":"你有', () => vi.waitFor(() => expect(cards.stream).toHaveBeenCalled()));
    await service.handle(message());
    expect(cards.finish).toHaveBeenCalledWith('c1', 'card-1', '你有 7 个未修复缺陷。', false);
    expect(replies()).toEqual([]);
  });

  it('流式作答期间成员失效则不推送中间帧', async () => {
    const { service, ai, cards, identity } = create();
    cards.open.mockResolvedValueOnce('card-1');
    identity.resolve.mockResolvedValueOnce(caller).mockResolvedValueOnce(caller).mockResolvedValue(null);
    streamingAnswer(ai, '{"answer":"你有', () => vi.waitFor(() => expect(identity.resolve).toHaveBeenCalledTimes(3)));
    await service.handle(message());
    expect(cards.stream).not.toHaveBeenCalled();
    expect(cards.finish).toHaveBeenCalledWith('c1', 'card-1', '你的 FlowX 账号状态已变化，无法返回查询结果。', true);
  });

  it('流式作答中途失败时用失败提示覆盖卡片', async () => {
    const { service, ai, cards } = create();
    cards.open.mockResolvedValueOnce('card-1');
    streamingAnswer(ai, '{"answer":"你有', () => vi.waitFor(() => expect(cards.stream).toHaveBeenCalled()), true);
    await service.handle(message());
    expect(cards.finish).toHaveBeenCalledWith('c1', 'card-1', 'AI 暂时无法整理这次查询结果，请稍后重试。', true);
  });

  it('卡片更新失败时回退到文字回复', async () => {
    const { service, cards } = create();
    cards.open.mockResolvedValueOnce('card-1');
    cards.finish.mockRejectedValueOnce(new Error('stream failed'));
    await service.handle(message());
    expect(replies()).toEqual(['你有 7 个未修复缺陷。']);
  });

  it('卡片已投放后 AI 失败会把卡片标为出错', async () => {
    const { service, ai, cards } = create();
    cards.open.mockResolvedValueOnce('card-1');
    ai.plan.mockRejectedValueOnce(new Error('secret stderr'));
    await service.handle(message());
    expect(cards.finish).toHaveBeenCalledWith('c1', 'card-1', 'AI 暂时无法理解这次提问，请稍后重试。', true);
    expect(replies()).toEqual([]);
  });

  it('内部异常时回复通用提示', async () => {
    const { service, identity } = create();
    identity.resolve.mockRejectedValueOnce(new Error('token leaked'));
    await service.handle(message());
    expect(replies()).toEqual(['暂时无法处理这次提问，请稍后重试。']);
  });
});

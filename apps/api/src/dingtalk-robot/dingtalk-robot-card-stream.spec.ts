import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CARD_STREAM_INTERVAL_MS, DingTalkRobotCardStream, readPartialRobotAnswer } from './dingtalk-robot-card-stream';
import { sanitizeStreamingRobotAnswer } from './dingtalk-robot-reply';

describe('readPartialRobotAnswer', () => {
  it('从未完成的 JSON 中取出 answer 并解码转义', () => {
    expect(readPartialRobotAnswer('{"title":"缺陷"')).toBe('');
    expect(readPartialRobotAnswer('```json\n{"title":"\\"answer\\":\\"x\\"","answer":"第一行\\n第二')).toBe('第一行\n第二');
    expect(readPartialRobotAnswer('{"answer":"a\\u4f60\\u4')).toBe('a你');
    expect(readPartialRobotAnswer('{"answer":"a\\')).toBe('a');
    expect(readPartialRobotAnswer('{"answer":"完成","title":"t"}')).toBe('完成');
    expect(readPartialRobotAnswer('{"nested":{"answer":"no"},"answer":"yes')).toBe('yes');
  });
});

describe('sanitizeStreamingRobotAnswer', () => {
  const base = 'https://flowx.example.com';
  it('暂不显示未写完的链接，并过滤外部链接', () => {
    expect(sanitizeStreamingRobotAnswer('缺陷 [BUG-1', base)).toBe('缺陷');
    expect(sanitizeStreamingRobotAnswer('缺陷 [BUG-1](https://evil', base)).toBe('缺陷');
    expect(sanitizeStreamingRobotAnswer('缺陷 [BUG-1](https://evil.com) 好', base)).toBe('缺陷 BUG-1 好');
    expect(sanitizeStreamingRobotAnswer(`[BUG-1](${base}/bugs/1)`, base)).toBe(`[BUG-1](${base}/bugs/1)`);
  });

  it('补齐未闭合的粗体', () => {
    expect(sanitizeStreamingRobotAnswer('共 **7', base)).toBe('共 **7**');
    expect(sanitizeStreamingRobotAnswer('共 **', base)).toBe('共');
  });
});

describe('DingTalkRobotCardStream', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('按固定间隔推送最新内容', async () => {
    const send = vi.fn(async () => undefined);
    const stream = new DingTalkRobotCardStream(send);
    stream.push('a');
    await vi.advanceTimersByTimeAsync(0);
    expect(send).toHaveBeenCalledWith('a');
    stream.push('ab');
    stream.push('abc');
    await vi.advanceTimersByTimeAsync(CARD_STREAM_INTERVAL_MS - 1);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(send).toHaveBeenLastCalledWith('abc');
    await stream.stop();
  });

  it('停止时等待进行中的帧并丢弃待发送内容', async () => {
    let release!: () => void;
    const send = vi.fn(() => new Promise<void>((resolve) => { release = resolve; }));
    const stream = new DingTalkRobotCardStream(send);
    stream.push('a');
    await vi.advanceTimersByTimeAsync(0);
    stream.push('ab');
    let stopped = false;
    const stopping = stream.stop().then(() => { stopped = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);
    release();
    await stopping;
    stream.push('abc');
    await vi.advanceTimersByTimeAsync(CARD_STREAM_INTERVAL_MS * 2);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('发送失败后不再推送中间帧', async () => {
    const send = vi.fn(async () => { throw new Error('boom'); });
    const onError = vi.fn();
    const stream = new DingTalkRobotCardStream(send, onError);
    stream.push('a');
    await vi.advanceTimersByTimeAsync(0);
    stream.push('ab');
    await vi.advanceTimersByTimeAsync(CARD_STREAM_INTERVAL_MS * 2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    await stream.stop();
  });
});

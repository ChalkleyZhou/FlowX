import answerSchema from '../ai/dingtalk-robot-answer.output.schema.json';

export const CARD_STREAM_INTERVAL_MS = 800;

const ESCAPES: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

/** 从尚未生成完的回答 JSON 中读取顶层 answer 字段的已有内容。 */
export function readPartialRobotAnswer(raw: string) {
  const start = raw.indexOf('{');
  if (start < 0) return '';
  let depth = 0;
  let expectKey = false;
  for (let index = start; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === '{' || char === '[') {
      depth += 1;
      if (depth === 1) expectKey = true;
      continue;
    }
    if (char === '}' || char === ']') {
      depth -= 1;
      if (depth === 0) return '';
      continue;
    }
    if (char === ',' && depth === 1) {
      expectKey = true;
      continue;
    }
    if (char !== '"') continue;
    const value = readJsonString(raw, index + 1);
    if (value.end < 0) return '';
    index = value.end;
    if (depth !== 1 || !expectKey) continue;
    expectKey = false;
    if (value.text !== 'answer') continue;
    const prefix = /^\s*:\s*"/.exec(raw.slice(index + 1, index + 64));
    if (!prefix) return '';
    return readJsonString(raw, index + 1 + prefix[0].length).text.slice(0, answerSchema.properties.answer.maxLength);
  }
  return '';
}

function readJsonString(raw: string, start: number) {
  let text = '';
  for (let index = start; index < raw.length; index += 1) {
    const char = raw[index]!;
    if (char === '"') return { text, end: index };
    if (char !== '\\') {
      text += char;
      continue;
    }
    const next = raw[index + 1];
    if (next === undefined) break;
    if (next === 'u') {
      const hex = raw.slice(index + 2, index + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
      text += String.fromCharCode(parseInt(hex, 16));
      index += 5;
      continue;
    }
    text += ESCAPES[next] ?? next;
    index += 1;
  }
  // 不输出被截断的代理对。
  if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
  return { text, end: -1 };
}

/** 按固定间隔串行推送卡片中间帧，失败后停止推送。 */
export class DingTalkRobotCardStream {
  private latest = '';
  private sent = '';
  private lastSentAt = Number.NEGATIVE_INFINITY;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inflight: Promise<void> | null = null;
  private stopped = false;

  constructor(
    private readonly send: (content: string) => Promise<void>,
    private readonly onError: (error: unknown) => void = () => undefined,
  ) {}

  get active() {
    return !this.stopped;
  }

  push(content: string) {
    if (this.stopped || !content) return;
    this.latest = content;
    this.schedule();
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.inflight;
  }

  private schedule() {
    if (this.stopped || this.timer || this.inflight || this.latest === this.sent) return;
    const wait = Math.max(0, this.lastSentAt + CARD_STREAM_INTERVAL_MS - Date.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.stopped) return;
      const content = this.latest;
      this.sent = content;
      this.lastSentAt = Date.now();
      this.inflight = Promise.resolve()
        .then(() => this.send(content))
        .catch((error: unknown) => {
          this.stopped = true;
          this.onError(error);
        })
        .finally(() => {
          this.inflight = null;
          this.schedule();
        });
    }, wait);
  }
}

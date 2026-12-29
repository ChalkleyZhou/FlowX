const HIDDEN_KEY = /token|secret|password|credential|apikey|api_key|claimkey|localpath|storagekey|filepath|webhook|fingerprint|sha256|hash|avatar|email|screenshots|^organization$|outputContract|^account$|idempotency|deviceId|deviceKey|traceId|syncError/i;
const URL_KEY = /(url|uri)$/i;
// 提示词作为命令行参数传入，需控制在系统单个参数长度限制内。
const MAX_CONTEXT_BYTES = 60_000;

type Limits = { depth: number; length: number; items: number; linkPrefix: string | null };

/** 去掉内部敏感字段并截断，生成交给 AI 的查询上下文。 */
export function sanitizeRobotContext(results: unknown[], webBaseUrl: string | null = null) {
  const linkPrefix = webBaseUrl ? `${webBaseUrl}/` : null;
  for (const [depth, length, items] of [[6, 600, 20], [4, 200, 8], [3, 80, 3]]) {
    const value = results.map((result) => compact(result, { depth, length, items, linkPrefix }, true));
    if (Buffer.byteLength(JSON.stringify(value)) <= MAX_CONTEXT_BYTES) return value;
  }
  return results.map((result) => compact(result, { depth: 1, length: 40, items: 1, linkPrefix }, true));
}

function compact(value: unknown, limits: Limits, root = false): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    const text = value.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1');
    return text.length > limits.length ? `${text.slice(0, limits.length)}…` : text || undefined;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return Number(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return undefined;
  if (limits.depth <= 0) return undefined;
  if (Array.isArray(value)) {
    const child = { ...limits, depth: limits.depth - 1 };
    return value.slice(0, limits.items).map((item) => compact(item, child)).filter((item) => item !== undefined);
  }
  const next = root ? limits : { ...limits, depth: limits.depth - 1 };
  const output: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (HIDDEN_KEY.test(key) || key === 'totalPages' || key === 'page' || key === 'pageSize' || key === 'nextCursor') continue;
    if (URL_KEY.test(key)) {
      // 仓库等外部地址可能带有凭据，只保留 FlowX 链接。
      if (limits.linkPrefix && typeof child === 'string' && child.startsWith(limits.linkPrefix)) output[key] = child;
      continue;
    }
    const cleaned = compact(child, next);
    if (cleaned !== undefined) output[key] = cleaned;
  }
  return output;
}

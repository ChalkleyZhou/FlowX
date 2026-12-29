import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import answerSchema from '../ai/dingtalk-robot-answer.output.schema.json';
import planSchema from '../ai/dingtalk-robot-plan.output.schema.json';
import { buildDingTalkRobotAnswerPrompt, buildDingTalkRobotPlanPrompt, DINGTALK_ROBOT_TOOLS } from '../prompts/dingtalk-robot.prompt';
import { WORK_ITEM_STATUSES } from '../work-items/dto/create-work-item.dto';
import { DingTalkRobotAiService, DingTalkRobotAiUnavailableError, parseRobotAnswer, parseRobotPlan } from './dingtalk-robot-ai.service';
import { sanitizeRobotContext } from './dingtalk-robot-context';
import { sanitizeRobotAnswer } from './dingtalk-robot-reply';

const projects = [
  { id: 'p1', name: '项目甲', code: 'A', workspaceId: 'w1', currentVersionId: 'v1', versions: [{ id: 'v1', name: '1.0' }] },
  { id: 'p2', name: '项目乙', code: null, workspaceId: 'w1', currentVersionId: 'v2', versions: [{ id: 'v2', name: '2.0' }] },
];
const query = {
  tool: 'WORK_ITEMS', projectId: '', versionId: '', member: 'ME', target: '', keyword: '', label: '', status: '', kind: 'BUG',
  priority: '', collection: '', memberRole: 'OWNER', unfinishedOnly: true, workItemStatuses: [], severities: [], planningStatus: '', limit: 10,
};
const output = { intent: 'QUERY', queries: [query] };
const caller = { userId: 'u1', displayName: '张三', organizationId: 'o1', organizationName: '组织', corpId: 'c1' };

describe('钉钉机器人 AI 契约', () => {
  it('schema、工具说明和解析器一致', () => {
    const item = planSchema.properties.queries.items;
    expect(Object.keys(query).sort()).toEqual([...item.required].sort());
    expect(Object.keys(DINGTALK_ROBOT_TOOLS)).toEqual(item.properties.tool.enum);
    expect(item.properties.workItemStatuses.items.enum).toEqual([...WORK_ITEM_STATUSES]);
    for (const intent of planSchema.properties.intent.enum) {
      expect(parseRobotPlan({ ...output, intent }, projects).intent).toBe(intent);
    }
    expect(Object.keys(parseRobotAnswer({ title: 't', answer: 'a' }))).toEqual(answerSchema.required);
  });

  it('根据版本定位项目，并拒绝候选外的范围', () => {
    expect(parseRobotPlan({ intent: 'QUERY', queries: [{ ...query, versionId: 'v2' }] }, projects).queries[0].projectId).toBe('p2');
    expect(parseRobotPlan({ intent: 'QUERY', queries: [{ ...query, projectId: 'foreign' }] }, projects).intent).toBe('UNCLEAR');
    expect(parseRobotPlan({ intent: 'QUERY', queries: [{ ...query, projectId: 'p1', versionId: 'v2' }] }, projects).intent).toBe('UNCLEAR');
  });

  it('拒绝非法输出', () => {
    for (const raw of [null, {}, { intent: 'QUERY', queries: [] }, { intent: 'QUERY', queries: [{ ...query, tool: 'DELETE' }] }, { intent: 'QUERY', queries: [{ ...query, workItemStatuses: ['X'] }] }]) {
      expect(() => parseRobotPlan(raw, projects)).toThrow();
    }
    expect(() => parseRobotAnswer({ title: '', answer: 'a' })).toThrow();
  });

  it('提示词包含 schema 和转义后的问题', () => {
    const question = '我的"Bug"\n还有几个';
    const plan = buildDingTalkRobotPlanPrompt(question, '张三', projects);
    expect(plan).toContain(JSON.stringify(planSchema));
    expect(plan).toContain(JSON.stringify(question));
    expect(plan).not.toContain('w1');
    expect(buildDingTalkRobotAnswerPrompt(question, '张三', [])).toContain(JSON.stringify(answerSchema));
  });

  it('上下文去除敏感字段并限制大小', () => {
    const [value] = sanitizeRobotContext([{ data: { title: 'x', claimKey: 'k', repository: { localPath: '/srv' } } }]);
    expect(JSON.stringify(value)).toBe('{"data":{"title":"x","repository":{}}}');
    const base = 'https://flowx.example.com';
    expect(sanitizeRobotContext([{ data: { url: `${base}/bugs/1`, repository: { url: 'git@host:r.git', remoteUrl: 'x' }, note: 'https://u:p@host/r' } }], base))
      .toEqual([{ data: { url: `${base}/bugs/1`, repository: {}, note: 'https://host/r' } }]);
    const large = sanitizeRobotContext(Array.from({ length: 4 }, () => ({ data: Array.from({ length: 20 }, () => ({ a: '字'.repeat(1000), b: '字'.repeat(1000) })) })));
    expect(Buffer.byteLength(JSON.stringify(large))).toBeLessThanOrEqual(60_000);
  });

  it('回答只保留 FlowX 链接', () => {
    const base = 'https://flowx.example.com';
    expect(sanitizeRobotAnswer(`[a](${base}/bugs/1) [b](https://evil.com) [c](${base}.evil.com/x)`, base)).toBe(`[a](${base}/bugs/1) b c`);
    expect(sanitizeRobotAnswer('[a](https://x)', null)).toBe('a');
  });
});

describe('DingTalkRobotAiService', () => {
  function create(providers: () => Promise<string[]>, runs: Record<string, ReturnType<typeof vi.fn>>) {
    const aiContext = {
      resolveOnlineProviderCandidates: vi.fn(providers),
      resolveInvocationContext: vi.fn(async (provider: string) => ({ provider })),
    };
    const registry = { get: (provider: string) => ({ runStructuredJsonStage: runs[provider] }) };
    return { aiContext, service: new DingTalkRobotAiService(registry as never, aiContext as never, { get: () => undefined } as never) };
  }

  it('使用组织 AI 凭据，认证失败时切换执行器并沿用它作答', async () => {
    const codex = vi.fn().mockRejectedValue(new Error('CODEX_AUTH_INVALID_ORG_KEY'));
    const cursor = vi.fn().mockResolvedValueOnce(output).mockResolvedValueOnce({ title: '标题', answer: '回答' });
    const { service, aiContext } = create(async () => ['codex', 'cursor'], { codex, cursor });
    const { provider, plan } = await service.plan('我的 Bug', projects, caller);
    expect(plan.intent).toBe('QUERY');
    await expect(service.answer(provider, '我的 Bug', [], caller)).resolves.toEqual({ title: '标题', answer: '回答' });
    expect(aiContext.resolveInvocationContext).toHaveBeenCalledWith('cursor', expect.objectContaining({ flowxOrganizationId: 'o1', flowxUserId: 'u1' }));
    expect(cursor).toHaveBeenLastCalledWith('dingtalk-robot-answer.output.schema.json', expect.any(String), 'dingtalk robot answer', { provider: 'cursor' }, { timeoutMs: 120_000 });
  });

  it('Cursor 作答时转发流式增量，Codex 保持一次性返回', async () => {
    const cursor = vi.fn().mockResolvedValue({ title: '标题', answer: '回答' });
    const codex = vi.fn().mockResolvedValue({ title: '标题', answer: '回答' });
    const { service } = create(async () => ['cursor'], { cursor, codex });
    const onTextDelta = vi.fn();
    await service.answer('cursor', '我的 Bug', [], caller, onTextDelta);
    expect(cursor).toHaveBeenLastCalledWith('dingtalk-robot-answer.output.schema.json', expect.any(String), 'dingtalk robot answer', { provider: 'cursor' }, { timeoutMs: 120_000, onTextDelta });
    await service.answer('codex', '我的 Bug', [], caller, onTextDelta);
    expect(codex).toHaveBeenLastCalledWith('dingtalk-robot-answer.output.schema.json', expect.any(String), 'dingtalk robot answer', { provider: 'codex' }, { timeoutMs: 120_000 });
  });

  it('非认证失败不切换执行器', async () => {
    const codex = vi.fn().mockRejectedValue(new Error('timed out'));
    const cursor = vi.fn();
    const { service } = create(async () => ['codex', 'cursor'], { codex, cursor });
    await expect(service.plan('我的 Bug', projects, caller)).rejects.toThrow('timed out');
    expect(cursor).not.toHaveBeenCalled();
  });

  it('组织没有 AI 凭据时报告不可用', async () => {
    const { service } = create(async () => { throw new BadRequestException('none'); }, {});
    await expect(service.plan('我的 Bug', projects, caller)).rejects.toBeInstanceOf(DingTalkRobotAiUnavailableError);
  });
});

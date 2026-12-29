import { describe, expect, it } from 'vitest';
import { isMissingTargetError } from './errors.js';

describe('isMissingTargetError', () => {
  it.each(['WORKFLOW_RUN_NOT_FOUND', 'EXECUTION_SESSION_NOT_FOUND'])('识别 %s', (code) => {
    expect(isMissingTargetError(404, JSON.stringify({ code, message: 'missing' }))).toBe(true);
  });

  it('不把普通 404、其他状态或非 JSON 响应视为目标已删除', () => {
    expect(isMissingTargetError(404, JSON.stringify({ statusCode: 404, message: 'Cannot POST /x' }))).toBe(false);
    expect(isMissingTargetError(500, JSON.stringify({ code: 'WORKFLOW_RUN_NOT_FOUND' }))).toBe(false);
    expect(isMissingTargetError(404, 'not found')).toBe(false);
  });
});

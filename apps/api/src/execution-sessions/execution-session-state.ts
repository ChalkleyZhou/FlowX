import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  type FlowXProtocolErrorPayload,
  EXECUTION_SESSION_STATUSES,
  EXECUTION_SESSION_TERMINAL_STATUSES,
  canTransitionExecutionSession,
  type ExecutionSessionStatus,
} from '@flowx-ai/protocol';

export const ACTIVE_EXECUTION_SESSION_STATUSES = EXECUTION_SESSION_STATUSES.filter(
  (status) =>
    !EXECUTION_SESSION_TERMINAL_STATUSES.includes(
      status as (typeof EXECUTION_SESSION_TERMINAL_STATUSES)[number],
    ),
);

export function assertExecutionSessionTransition(
  from: ExecutionSessionStatus,
  to: ExecutionSessionStatus,
): void {
  if (from === to) {
    return;
  }
  if (!canTransitionExecutionSession(from, to)) {
    throw new BadRequestException({
      code: 'EXECUTION_SESSION_TERMINAL',
      message: `Illegal execution session transition: ${from} -> ${to}`,
    });
  }
}

export function executionSessionNotFound() {
  const payload: FlowXProtocolErrorPayload = {
    code: 'EXECUTION_SESSION_NOT_FOUND',
    message: '执行会话不存在，所属工作流可能已被删除。',
  };
  return new NotFoundException(payload);
}

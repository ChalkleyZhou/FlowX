export const FLOWX_PROTOCOL_ERROR_CODES = [
  'EDGE_TASK_NOT_ELIGIBLE',
  'EDGE_REPOSITORY_MISMATCH',
  'EXECUTION_SESSION_CONFLICT',
  'EXECUTION_SESSION_TERMINAL',
  'SYNC_EVENT_DUPLICATE',
  'SYNC_EVENT_OUT_OF_ORDER',
  'ARTIFACT_INVALID_REFERENCE',
  'REMOTE_BRANCH_NOT_VERIFIED',
  'PROTOCOL_VERSION_UNSUPPORTED',
  'WORKFLOW_RUN_NOT_FOUND',
  'EXECUTION_SESSION_NOT_FOUND',
] as const;

export type FlowXProtocolErrorCode = (typeof FLOWX_PROTOCOL_ERROR_CODES)[number];

/** 目标工作流或执行会话已不存在，重试不会成功。 */
export const FLOWX_MISSING_TARGET_ERROR_CODES: readonly FlowXProtocolErrorCode[] = [
  'WORKFLOW_RUN_NOT_FOUND',
  'EXECUTION_SESSION_NOT_FOUND',
];

export function isMissingTargetError(status: number, body: string): boolean {
  if (status !== 404) return false;
  try {
    const payload: unknown = JSON.parse(body);
    const code = payload && typeof payload === 'object' ? (payload as { code?: unknown }).code : undefined;
    return FLOWX_MISSING_TARGET_ERROR_CODES.includes(code as FlowXProtocolErrorCode);
  } catch {
    return false;
  }
}

export interface FlowXProtocolErrorPayload {
  code: FlowXProtocolErrorCode;
  message: string;
  traceId?: string;
  details?: Record<string, unknown>;
}

export const ROBOT_HELP = '可以问我项目、版本、成员、工作项、执行任务、工作流和测试相关的问题。例如：「我还有几个 Bug 没修复？」或「某个项目当前版本进展怎么样？」';

/** 只保留指向 FlowX 的链接，其余链接降级为文字。 */
export function sanitizeRobotAnswer(answer: string, webBaseUrl: string | null) {
  return answer.replace(/!?\[([^\]]*)\]\(\s*([^)\s]*)[^)]*\)/g, (match, label: string, url: string) =>
    !match.startsWith('!') && webBaseUrl && url.startsWith(`${webBaseUrl}/`) ? match : label);
}

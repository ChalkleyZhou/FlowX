export const ROBOT_HELP = '可以问我项目、版本、成员、工作项、执行任务、工作流和测试相关的问题。例如：「我还有几个 Bug 没修复？」或「某个项目当前版本进展怎么样？」';

/** 只保留指向 FlowX 的链接，其余链接降级为文字。 */
export function sanitizeRobotAnswer(answer: string, webBaseUrl: string | null) {
  return answer.replace(/!?\[([^\]]*)\]\(\s*([^)\s]*)[^)]*\)/g, (match, label: string, url: string) =>
    !match.startsWith('!') && webBaseUrl && url.startsWith(`${webBaseUrl}/`) ? match : label);
}

/** 生成中的回答先隐藏未写完的链接，并补齐未闭合的粗体。 */
export function sanitizeStreamingRobotAnswer(answer: string, webBaseUrl: string | null) {
  let text = answer.trimStart();
  const open = text.lastIndexOf('[');
  if (open >= 0) {
    const tail = text.slice(open);
    const close = tail.indexOf(']');
    const pending = close < 0 || close === tail.length - 1 || (tail[close + 1] === '(' && !tail.includes(')', close));
    if (pending) text = text.slice(0, open > 0 && text[open - 1] === '!' ? open - 1 : open);
  }
  text = sanitizeRobotAnswer(text, webBaseUrl).trimEnd();
  if (text.endsWith('*') && !text.endsWith('**')) text = text.slice(0, -1).trimEnd();
  if ((text.match(/\*\*/g)?.length ?? 0) % 2 === 1) {
    text = text.endsWith('**') ? text.slice(0, -2).trimEnd() : `${text}**`;
  }
  return text;
}

---
name: flowx-local-execution
description: 仅当用户在 flowx-continue 中为当前执行阶段明确选择 FlowX 技能时，按任务说明实现改动并回报完成。阶段进行中不足以触发本技能。
---

# FlowX local execution

仅在 `flowx_get_workflow_position` 确认当前阶段是执行，且用户选择「用 FlowX 技能生成」之后使用。用户使用自己的开发技能时，实现完成后回到 `flowx-continue` 回报。

以 `flowx-continue` 领取执行项后返回的 `handoff` 为准，读取任务说明、`workflowRunId`、`executionSessionId`，以及目标仓库的 `workflowRepositoryId` 和 `workingBranch`。需要重新读取时调用 `flowx_get_task_context`。从网页本地启动且已有 `.flowx/tasks/<workflow-run-id>.md` 时，也可以参考该文件。

在 `workingBranch` 上实现改动；缺陷修复完成后按复现步骤验证。

Implement the change, then:
1. `flowx_collect_git_report`
2. `flowx_report_completion` with those ids plus implementationSummary, testResult, and pushed

## 执行检查点与运行控制

从本次 handoff 获取 `executionSessionId`。开始工作、重要操作前后以及等待期间每 30 秒调用 `flowx_execution_checkpoint`。不要仅凭本地记录判断任务仍有效；检查点表示 Agent 最近一次回报，不等于平台可以终止 IDE。

有实质进展时，通过检查点的 `progressSummary` 回报已完成什么、正在做什么（最多 2000 字符），供平台“开发进展”展示。例如：

```json
{"executionSessionId":"<本次会话 ID>","progressSummary":"已完成登录接口调整，正在运行回归测试"}
```

普通等待或保活时可省略 `progressSummary`。只回报实际事实，不编造完成百分比；具体测试结论仍通过完成报告和证据回传。

- `CANCEL`：停止本任务的修改与命令。确认本任务启动的操作已停止后，调用 `flowx_ack_execution_command` 回执 `ACKED`；无法停止则回执 `FAILED` 并说明原因。不要终止整个 IDE 或其他任务进程，不再提交完成。
- `RESUME`：重新获取当前任务上下文，确认阻塞已解除后回执 `ACKED`，再继续；无法恢复则回执 `FAILED`。
- `REQUEST_SYNC`：执行 `flowx-local sync`，核对本任务的待上传数据；全部成功后回执 `ACKED`，否则回执 `FAILED`。命令不代表开发报告已进入可靠离线队列。
- 检查点或回传返回 `EXECUTION_SESSION_NOT_FOUND`、`WORKFLOW_RUN_NOT_FOUND`：所属工作流可能已被删除，立即停止本任务的修改与命令，不要重试或提交完成，并告知用户。
- 发生阻塞时，通过检查点传入 `blockedReason`；等待恢复命令或人工处理。
- 回执失败时使用相同 `commandId` 重试，不能把请求发出当作平台已经接收。
- 完成前再次检查状态，通过 `flowx_report_completion` 显式携带 `executionSessionId`；平台显示完成后再结束交接。

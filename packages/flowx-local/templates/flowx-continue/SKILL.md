---
name: flowx-continue
description: 继续一条 FlowX 流程。先联网读取当前阶段，再让用户选择用自己的技能按契约生成，或用 FlowX 技能生成。多人交接时以服务器状态为准。
---

# FlowX 继续当前阶段

在用户要继续、接手或提交一条 FlowX 流程时使用。本地产物可能已经写好，流程也可能由其他人做到一半。

## 启动缺陷修复

用户要修复一个尚未启动流程的缺陷时，用 `flowx_list_version_work_items` 按 `kind=BUG` 查找；不确定版本时省略 `versionId`。只有 `OPEN` 或 `CONFIRMED` 的缺陷可以启动。向用户展示缺陷和将使用的仓库，确认后以 `userConfirmedStart: true` 调用 `flowx_start_workflow`，再按下文读取流程位置。

## 先看服务器

1. 调用 `flowx_get_workflow_position`。不要用聊天记录、本地文件或 `~/.flowx/current-workflow.json` 判断流程走到哪。
2. 返回多条时，向用户展示标题和状态，等用户选定一条。
3. 把选定流程的 `workflowRunId`、当前阶段和 `message` 告诉用户。
4. `localAction` 为 `wait_for_confirmation`：说明停在网页确认，不要生成下一步。
5. `status` 为 `CREATED` 或 `REPOSITORY_GROUNDING_PENDING`：服务端正在准备仓库，稍等几秒后重新查询，不要领取执行项。
6. `localAction` 为 `none`：说明原因。没有可继续的流程时，再问要不要新建；新建走 `flowx-intake-requirement`。
7. `localAction` 为 `generate`：只处理返回的当前 `stage`。`priorOutputs` 和 `artifacts` 只作上下文，不重做已提交阶段。

用户确认这条流程和当前阶段后，构思、设计和 Spec & Plan 阶段再 `flowx_bind_workflow`；执行阶段按下文领取执行项。`workflowRunId`、`executionSessionId` 和 `sourceFingerprint` 只来自当次服务端响应。已有这条流程时不要再走 `flowx-destination` 重选项目。

## 这一段怎么生成

只问当前阶段一次：

- **用我已有的技能，按规范生成。** 把 `outputContract` 交给用户自己的技能。契约文件已经在本地时，展示正文，用户确认后提交，不要重写。
- **用 FlowX 技能生成。** 构思和设计用 `flowx-product-prd`，Spec & Plan 用 `flowx-spec-plan`，本地开发用 `flowx-local-execution`。用户明确要做冒烟时用 `flowx-local-smoke`；不要从工作流状态推断冒烟。

同一段对话里阶段没变，不要重复询问。换阶段或新开对话时重新调用 `flowx_get_workflow_position`。

## 执行阶段先领取

`stage` 为 `execution` 时，先取得本次交接信息，再开始开发：

1. 从流程位置的 `executionItems` 中选择执行项。有多个可领取项时让用户选择。
2. 执行项为 `READY`：用户确认后调用 `flowx_claim_execution_item`。`claimKey` 使用新的唯一值，例如 `<executionItemId>-<当前时间>`；网络失败重试时沿用同一个值。
3. 执行项已由当前用户领取：调用 `flowx_get_task_context` 取回交接信息。
4. 读取响应中的 `handoff`，记下 `workflowRunId`、`executionSessionId`，以及目标仓库的 `workflowRepositoryId`、`baseBranch` 和 `workingBranch`。缺陷的复现步骤、实际行为和预期行为在 `handoff.workItem` 中。
5. 在对应仓库切到 `workingBranch`。该分支已存在（例如返工）时沿用已有提交；不存在时从 `baseBranch` 新建，不要用 `git checkout -B` 覆盖已有分支。

没有 `handoff` 时停止并说明服务端返回的状态，不要猜测标识。

## 提交

按当前阶段 handoff 提交，不要猜测标识：

- 构思：确认后的完整 `prd.md` 调用 `flowx_submit_brainstorm`。
- 设计：确认后的 `design.md` 和 HTML 调用 `flowx_submit_design`。
- Spec & Plan：先 `flowx_upload_artifact` 上传 `spec.md`（`SPEC_MARKDOWN`）和 `plan.md`（`PLAN_MARKDOWN`），再 `flowx_submit_spec_plan`。
- 执行：先用本次 `executionSessionId` 调用 `flowx_execution_checkpoint`，处理待办命令；有实质进展时携带 `progressSummary`，说明已完成什么、正在做什么，普通保活可省略。把改动提交并推送到 `workingBranch` 后，再 `flowx_collect_git_report`，通过 `flowx_report_completion` 显式携带 `handoff` 中的会话 ID 和 `workflowRepositoryId` 提交。运行期间的检查点、取消和恢复规则见 `flowx-local-execution` 的“执行检查点与运行控制”，使用自己的开发技能时同样适用。

上传结果为 `queued: true` 时先执行 `flowx-local sync`，确认成功后再用 Artifact ID 完成阶段。指纹不一致时重新拉取 handoff，不复用旧产物。提交成功后停止，等待网页确认。

返回 `WORKFLOW_RUN_NOT_FOUND` 或 `EXECUTION_SESSION_NOT_FOUND`，或按指定 `workflowRunId` 查询不到流程时，说明该流程可能已在网页上终止并删除。停止当前任务，不要重试，告诉用户后重新选择流程。

## 分页读取约定

所有浏览工具默认每页 20 条，`pageSize` 最大为 100。读取 `items` 与 `total/page/pageSize/totalPages`；需要更多候选时按页继续查询，不能把第一页或当前页计数当成完整范围。`flowx_list_tasks` 的 `tasks` 和 `openDesignWorkflows` 是独立分页，设计候选使用 `openDesignPage/openDesignPageSize/openDesignQ`。`flowx_list_projects` 通过 `resource=versions`（需 `projectId`）或 `resource=repositories`（需 `workspaceId`）分别发现版本与仓库，不依赖项目概要中的嵌套全量集合。

测试设计通过 `flowx_get_test_design` 的 `collection=candidates|smoke-cases|requirements|workflows` 分页；提测单 get 动作通过 `collection=snapshots|requirements|workflows|artifacts` 分页。测试任务指定 `testRunId` 时以 `collection=cases|targets|executions` 分页发现；只执行 `claim` 实际返回的完整领取范围。冒烟按页修改必须传 `partial=true` 与每条既有 `id`，不能把一页作为完整范围替换。遇到 `PAGINATION_UPGRADE_REQUIRED` 应提示升级服务端与 `@flowx-ai/local`，不能退回旧全量接口或伪装空列表。

发现项目、需求或测试记录时优先传 `q` 和已有范围过滤条件，保留分页元数据供后续选择；仅在当前页没有目标或用户继续浏览时请求下一页，不循环拉取所有页。用例多选过滤可传 `libraryIds/moduleIds/priorities`，MCP 会透传到 API；命令行 `flowx-local mcp` 与 IDE Adapter 共用此入口和分页契约请求头。

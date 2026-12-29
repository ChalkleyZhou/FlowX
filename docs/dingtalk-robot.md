# 钉钉问答机器人

钉钉成员可以单聊 FlowX 钉钉机器人，或在群里 @ 机器人，询问项目相关的问题。例如：

- 「我还有几个 Bug 没修复？」
- 「项目甲当前版本的需求进展怎么样？」
- 「李四负责的严重缺陷有哪些？」
- 「项目甲 BUG-001 的工作流到哪一步了？」
- 「项目甲最近一次提测的结果如何？」

## 查询范围

机器人覆盖 FlowX MCP 中的服务端查询能力，只读访问提问人所在组织的数据，可见范围与提问人在 Web 上一致，因此也可以查询同组织其他成员的工作项。

| 内容 | 对应 MCP 工具 | 说明 |
| --- | --- | --- |
| 组织成员 | `flowx_list_organization_members` | 只返回姓名、角色和状态 |
| 项目、版本、仓库 | `flowx_list_projects` | 仓库不返回地址和本地路径 |
| 项目标签 | `flowx_list_project_labels` | 需指明项目 |
| 工作项统计与详情 | `flowx_list_version_work_items` | 需求、问题、缺陷，可跨项目查询 |
| 执行任务与上下文 | `flowx_list_tasks`、`flowx_get_task_context` | 上下文按工作项编号或标题定位 |
| 工作流位置与产出 | `flowx_get_workflow_position` | 同时只读展示各阶段产出 |
| 用例库、模块、用例 | `flowx_list_case_libraries`、`flowx_list_case_modules`、`flowx_list_test_cases` | 需指明项目 |
| 测试设计 | `flowx_get_test_design` | 按工作项定位详情 |
| 提测单 | `flowx_test_requests` | 仅查询 |
| 测试与冒烟轮次 | `flowx_list_test_tasks`、`flowx_list_smoke_tasks` | 通过测试轮次和轮次用例查看 |
| 测试报告 | `flowx_test_reports` | 仅查看历史报告，未指定时取最近的提测单 |

- `flowx_get_brainstorm_handoff`、`flowx_get_design_handoff` 和 `flowx_get_spec_plan_handoff` 可能领取执行会话，机器人不调用它们，改由工作流详情展示阶段产出。
- `flowx_get_active_design_session`、`flowx_collect_git_report` 等依赖本机状态的工具，以及所有创建、修改、领取和回传工具均不接入。
- 未完成的需求和问题指 `ACTIVE`、`OPEN`、`IN_PROGRESS`；未修复缺陷指「待处理」「已确认」「复现中」「修复中」。
- 工作项查询覆盖启用中的项目。按成员筛选时支持负责人、参与人和验证者。编号重复时需要补充项目名称。
- AI 可匹配最近更新的项目（最多 200 个），每个项目最多 10 个最近版本（含当前版本）。候选项目过多时按更新时间截取。
- 每次最多组合 4 项查询。每个列表取第一页，默认 10 条，最多 20 条，总数以服务端统计为准。
- 群内回复对全群可见。

## 接入步骤

1. 在钉钉开放平台为 `DINGTALK_APP_ID` 对应的企业内部应用开启机器人，消息接收模式选择 Stream。
2. 为应用开通通讯录成员信息读取权限（`qyapi_get_member`），机器人用它识别提问人。
3. 如需 AI 卡片回复，在卡片平台创建关联该应用的 AI 卡片模板，并开通互动卡片实例写权限和 `Card.Streaming.Write`。模板使用标准 AI 卡片处理中状态即可。「输入中」状态的 Markdown 组件需开启「流式组件」，「输入中」和「完成」状态的正文绑定同一个变量，保存后发布模板。Markdown 变量名默认 `content`，如果模板用了其他名字，再配置 `DINGTALK_ROBOT_CARD_CONTENT_KEY`。
4. 在 FlowX 组织中同步钉钉用户，并配置组织的 Codex 或 Cursor AI 凭据。
5. 设置 `DINGTALK_ROBOT_ENABLED=true` 后重启 API。日志出现「钉钉机器人 Stream 已连接。」即可使用。
6. 按需配置 `DINGTALK_ROBOT_CARD_TEMPLATE_ID`、`DINGTALK_ROBOT_CARD_CONTENT_KEY` 和 `FLOWX_WEB_BASE_URL`。模板 ID 启用 AI 卡片回复；变量名需与模板 Markdown 绑定一致，未配置时使用 `content`；后者让回复中的工作项带上详情链接。

## 配置

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `DINGTALK_ROBOT_ENABLED` | 设为 `true` 时建立 Stream 连接 | 关闭 |
| `DINGTALK_APP_ID`、`DINGTALK_APP_SECRET` | 复用钉钉应用凭据 | 无 |
| `DINGTALK_ROBOT_AI_TIMEOUT_MS` | 每次 AI 调用的超时时间 | `120000` |
| `DINGTALK_ROBOT_CARD_TEMPLATE_ID` | AI 卡片模板 ID。配置后以卡片回复 | 无 |
| `DINGTALK_ROBOT_CARD_CONTENT_KEY` | 卡片 Markdown 流式变量名，需与模板绑定一致 | `content` |
| `FLOWX_WEB_BASE_URL` | 工作项详情链接的 Web 公网根地址 | 无 |

Stream 由 API 主动连接钉钉，不需要新增公网回调地址。同一个钉钉应用只在一个 FlowX 实例上开启机器人；多实例或本地开发同时开启时，消息会被分散接收。去重和并发限制保存在进程内存中。

## 运行行为

- 每次提问调用两次组织配置的 AI：第一次生成查询计划，第二次根据查询结果撰写回答。
- 服务端只执行固定的只读查询。项目和版本必须属于本组织，成员、标签、工作项和提测单由服务端按名称定位。
- 查询结果交给 AI 前会移除凭据、邮箱、外部链接和内部路径等字段，并截断过长内容。
- 回答由 AI 撰写，可能存在理解和表述偏差。回复只保留指向 FlowX 的链接。
- 回复需要等待 AI 执行器完成，通常要几十秒。配置了卡片模板时，机器人先投放处理中的 AI 卡片，完成后再写入回答；未配置或投放失败时，先回复「正在查询，请稍等…」，再发送文字或 Markdown。卡片回答超过钉钉流式更新建议长度时会截断，并注明已截断。
- 使用 Cursor 且已投放 AI 卡片时，回答会在生成过程中逐段写入卡片，约每 800 毫秒刷新一次。每一段同样过滤链接并复查提问人身份；中途刷新失败时停止逐段更新，结束后仍写入完整回答。Codex 仍在回答生成完成后一次性写入。
- 同一成员同时只处理一个问题，单个实例最多同时处理 3 个问题。
- AI 调用沿用执行器的调试记录，提问内容和查询结果会写入对应的 AI 调试文件。

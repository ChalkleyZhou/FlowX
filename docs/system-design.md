# FlowX 系统设计：现状与目标演进

> 本文描述当前代码已经具备的系统边界，并链接到后续建设采用的目标架构。规划能力不能当作已上线能力对外承诺。

全局架构约束与领域规范入口见 [ARCHITECTURE.md](../ARCHITECTURE.md)。工作项及其各类型的公共能力和跨入口契约见 [WorkItem 领域规范](architecture/domains/work-item.md)。

## 项目工作项标签

`ProjectLabel` 是项目所有版本及三类 `WorkItem` 共用的标签实体，保存规范化名称、`nameKey` 和预置颜色标识；`(projectId, nameKey)` 唯一。`WorkItemLabel` 使用 `(workItemId, labelId)` 主键建立显式多对多关联，并为标签反查建立索引。标签或工作项删除时级联清理关联，工作项换版本或解除版本归属时保留关联。

项目永久删除仅允许组织主管理员执行；服务端会在事务中检查运行中的工作流阶段和活动执行会话，命中时拒绝删除，否则清理项目业务关联并级联删除项目数据。

`ProjectLabelsService` 集中执行名称/颜色校验、项目/组织归属校验、分页管理和标签数量统计。`GET/POST /projects/:projectId/labels` 与 `PATCH/DELETE /projects/:projectId/labels/:labelId` 提供标签管理；分页采用既有 `pagination-v1` 契约。新增实体与关联均纳入 Prisma 组织隔离，不能仅依赖认证 guard。工作项写入在同一事务中验证全部标签属于目标项目，结合 `updatedAt` 乐观并发控制替换关联；`labelIds` 省略表示保留，空数组表示清空，`null` 拒绝。创建省略标签时默认无标签。

工作项读取投影为 `labels: [{ id, name, color }]`，标签管理额外返回跨版本/状态/类型的 `workItemCount`。列表查询的 `labelIds` 为逗号分隔 ID，标签之间取 OR，与其他条件取 AND，数据、计数与普通列表的 `summary` 统计使用同一过滤，完整筛选集的统计不依赖当前页。`/bugs` 专属接口与原型 ZIP 创建复用同一标签校验和事务规则。改名、改色采用当前标签实体展示，不批量改写工作项或历史快照；标签变化不推进工作流，也不触发状态/负责人通知。

共享颜色、摘要及纯输入校验定义于 `@flowx-ai/protocol`。MCP 提供项目标签查询，并为现有工作项创建、编辑和版本查询增加可选 `labelIds`；执行上下文提供标签摘要。本地不复制业务约束或增加标签管理写入工具，旧请求省略字段保持兼容。仅明确的标签路由缺失才可判定旧服务端不支持；权限、资源不存在和网络异常继续按原错误处理。

## 业务记录分页契约

## WorkItem 与执行项核心模型

版本工作台直接读取统一的 `WorkItem`，用 `kind` 区分 `REQUIREMENT`、`ISSUE` 和 `BUG`；需求、问题和缺陷字段位于同一业务根。每个工作项同时保留系统 `id` 和项目内类型编号 `displayCode`（例如 `REQ-001`、`ISSUE-001`、`BUG-001`），前者用于接口和路由，后者用于用户识别；编号由 `WorkItemSequence(projectId, kind)` 在创建事务内分配，历史数据按创建时间回填。`WorkflowRun` 以 `workItemId` 作为最终业务根，执行拆解使用 `ExecutionPlan -> ExecutionItem -> ExecutionSession`，简单项也生成一个隐式执行项。`SINGLE` 创建后立即得到可执行的隐式执行项，`AI`/`MANUAL` 创建先落为待确认草案，只有计划确认并绑定工作流后才允许端侧领取。版本列表默认按 `createdAt desc, id desc` 稳定游标分页；统一工作项列表与缺陷列表保持相同排序。需求、问题和缺陷的普通列表支持状态、优先级和缺陷严重级别的逗号分隔多值筛选，字段内取任一匹配，字段间取交集；`sortBy` 与 `sortOrder` 控制服务端排序。游标编码创建时间与 ID，旧版含 `updatedAt` 的游标通过限定项目、版本的工作项查询解析为创建时间；边界项已移出版本或删除时返回 400 并提示刷新。Web 与 MCP 复用 API 排序和不透明游标，本地工具 schema、CLI/Adapter 和共享协议无需变更，会议页只提供状态、负责人和备注等高频编辑，改版本、启动流程和拆解确认收在详情操作中。

本模型不通过客户端拼接两组列表，也不引入 `VersionWorkItem` 投影或公共字段双写；迁移脚本在同一事务内回填现有数据，并由后续切换删除旧根模型。端侧领取和完成统一针对 `executionItemId`，服务端事务条件更新保证单领取者和幂等回传。

`@flowx-ai/protocol` 定义 `PageQuery` 和 `PageResult<T>`。普通记录浏览接口使用 `page/pageSize/q`，默认 1/20、上限 100，响应含 `items/total/page/pageSize/totalPages`；空结果总页数为 1。API 统一校验正整数与数据库偏移范围，使用与权限、搜索、状态筛选相同的 `where` 进行有界 `skip/take` 和计数，排序追加唯一 ID。版本工作台的需求/问题/缺陷聚合列表通过数据库统一排序后分页，不能拼接两组局部页。

Web 通过 `api.ts` 发送 `X-FlowX-List-Contract: pagination-v1` 并验证响应元数据；服务端对已迁移记录路由拒绝缺失契约标记的请求，返回 `426 / PAGINATION_UPGRADE_REQUIRED`。固定能力枚举、详情、下载及业务执行上下文不受此标记限制。`flowx-local` 同步工具 schema、参数映射和返回元数据；服务端与本地包分别升级时以明确错误要求更新，禁止静默截断。

列表与详情的可增长关系分开查询；固定阶段最新状态、概要计数和完整业务确认范围不依赖浏览当前页。报告聚合、冻结选例、领取、门禁和状态推进复用原业务服务，不能拿 UI 当前页代替完整范围。甘特图按时间窗筛选并对需求分页，页内需求保留关联排期，响应单独带 `pagination`。已生成报告的内容快照是单条产物，保留原样；报告历史本身分页且仅返回摘要。

动态选择器按用户搜索和滚动分页，当前 ID 通过单条详情解析；已选项不在当前页不能清除。Web 处理筛选重置、越界回退、晚到响应与错误重试。云效成员上游没有公开分页能力，因此项目成员接口按项目加载全量成员，Web 在已加载结果中按姓名筛选；保存映射时仍保留 `memberId`、`userId` 和 `aliyunAccountId` 等身份字段。

缺陷验证者通过 `verifierUserId` 写入 `WorkItemMember(role=VERIFIER)`，通用工作项和缺陷专属接口复用成员校验与事务替换。列表只加载验证者，详情返回全部成员。云效导入及后台重新同步使用成员映射，未匹配时省略该字段。

`WorkItemChangeNotificationService` 依据保存前后的状态和保存后的 `VERIFIER` 成员生成缺陷通知。三种目标状态为 `FIXED`、`WONT_FIX`、`CLOSED`。操作人 ID 用于跳过验证者本人关闭时的验证提醒。消息按用户 ID 去重，使用 `resolution` 和公开的缺陷详情链接。钉钉投递失败仅记录日志。

手动创建缺陷采用描述优先的入口。Web 显示当前项目和版本，接收基础富文本描述与附件。缺陷描述以纯文本保存。选择 AI 整理时，平台后端读取刚创建的缺陷和当前组织 AI 策略，调用测试专家后在一次更新中写回标题、预期行为、实际行为、复现步骤、严重级别和优先级。原始描述和环境事实在整理后仍保留。

本地 MCP 的 `flowx_create_work_item` 通过现有工作项创建 API 传入可选 `organizeWithAi`。`kind=BUG` 且显式开启时，API 在创建事务提交后同步调用同一个平台测试专家，使用当前组织的默认在线 AI 策略。更新整理结果沿用 `updatedAt` 并发校验。请求返回原有工作项数据和 `aiAssistStatus`（`SUCCEEDED` 或 `FAILED`），失败时仍返回已创建的工作项 ID。省略参数时沿用原创建契约。

## 1. 系统定位

FlowX 当前是一个支持中断、恢复和人工确认的 AI 研发流程编排系统，已经覆盖工作区、项目、需求、AI ideation、研发工作流、本地执行交接、审查沉淀、排期、项目简报和每日 Code Review。

后续目标是演进为端云协同 AI 产研平台：用户继续使用 Cursor、Codex、OpenDesign、IDE、CLI 和测试工具完成专业工作，FlowX 作为组织级控制平面统一项目、上下文、流程、状态、证据、质量、交付与治理。

完整目标架构见：

- [FlowX 端云协同 AI 产研平台目标架构](architecture/edge-cloud-ai-rd-platform.md)
- [目标架构展示图](architecture/assets/flowx-edge-cloud-ai-rd-platform.png)

## 2. 当前实现架构

```mermaid
flowchart LR
    User["用户 / 管理员"] --> Web["FlowX Web\nReact + Vite"]
    CursorExt["Cursor Extension"] --> API["NestJS API"]
    Local["flowx-local"] --> API
    Web --> API
    API --> DB["SQLite / Prisma"]

    subgraph Domains["当前业务模块"]
        Workspace["Workspace / Repository"]
        Project["Project / ProjectVersion / WorkItem / Schedule"]
        Workflow["Ideation / Workflow / StageExecution"]
        Review["ReviewFinding / WorkItem / Bug"]
        Briefing["Briefing / Daily Code Review"]
        DevPreview["Dev Preview"]
        Auth["Auth / AI & Git Credentials"]
    end

    API --> Domains

    subgraph AI["AI 与本地执行"]
        Executor["AIExecutor"]
        Codex["Codex Executor"]
        Cursor["Cursor Executor"]
        Mock["Mock Executor"]
        OpenDesign["OpenDesign MCP"]
        LocalHandoff["Local Execution Handoff"]
    end

    API --> AI
    Executor --> Codex
    Executor --> Cursor
    Executor --> Mock
    Workflow --> OpenDesign
    Workflow --> LocalHandoff
```

## 3. 当前模块边界

### 3.1 后端

| 模块 | 当前职责 | 目标中心 |
| --- | --- | --- |
| `workspaces` | 工作区、Repository 登记、同步和本地副本 | 项目管理中心 / AI 上下文中心 |
| `projects` | 项目基础信息、发布版本清单与当前版本 | 项目管理中心 |
| `work-items` | 统一 WorkItem、需求 ideation 与设计编排 | 项目管理中心 / 研发流程中心 |
| `prototype-imports` | 原型 ZIP 私有存储、AI 整理、自动落库与流程接续 | 项目管理中心 / 研发流程中心 |
| `workflow` | 工作流状态机、阶段执行、本地/云端执行和审查 | 研发流程中心 |
| `ai`、`prompts` | Executor、Prompt 和输出 schema | AI 上下文中心 |
| `schedule` | 需求排期与成员分配 | 项目管理中心 |
| `briefings` | 项目事件、简报、投递目标 | 项目管理中心 / 治理与度量中心 |
| `daily-code-review` | 独立 Code Review 调度和报告 | 测试与质量中心 |
| `review-artifacts` | Finding、WorkItem、Bug 转换和维护 | 测试与质量中心 |
| `quality` | 需求驱动测试设计、Workspace/项目用例比对与优化、动态冒烟、提测门禁、用例快照、Test Run 与 Bug 回归闭环 | 测试与质量中心 |
| `dev-preview` | 本地预览命令和生命周期 | 发布与运维中心 |
| `auth` | 用户、组织、会话、凭据，以及钉钉通讯录用户增量同步（不持久化部门结构） | 治理与度量中心 |
| `plugins` | 内置外部集成注册、组织级启停和第三方系统适配 | 治理与度量中心 / 企业集成中心 |
| `dingtalk-robot` | 钉钉 Stream 机器人接入、提问人识别、AI 查询规划与回答，以及可选的 AI 卡片回复，复用各业务服务的只读查询 | 治理与度量中心 |
| `yunxiao-webhooks` | 云效自动化事件接收、组织成员匹配、幂等记录和钉钉个人通知 | 治理与度量中心 |
| `cursor-local` | Cursor 本地任务和 Chat 交接 | 迁移到通用 Edge/Sync 边界 |

### WorkItem 创建与执行契约（2026-11-13）

`POST /projects/:projectId/versions/:versionId/work-items` 是版本工作台和端侧 Agent 的统一创建入口，必须同时提供 `kind`（`REQUIREMENT`、`ISSUE` 或 `BUG`）和有效版本。需求、问题、缺陷的公共字段和类型专属字段均直接写入 `WorkItem`；创建时同步建立 `ExecutionPlan`。会议快速新建默认建立待确认的 AI 计划，由 AI 判断生成一个还是多个执行项；明确选择 `SINGLE` 的入口会直接创建一个可领取的默认 `ExecutionItem`。`PATCH /work-items/:id` 负责会议页和详情页的统一编辑，`DELETE /work-items/:id` 负责统一删除保护。删除时，尚未启动且未绑定工作流的 `READY` 执行项可以随工作项级联清理，已启动或处于其他未完成状态的执行项仍会阻止删除。工作流只能从 `WorkItem` 启动，端侧只能领取 `ExecutionItem`。

执行计划策略由 `splitMode=AI|SINGLE|MANUAL` 明确表达。`SINGLE` 只允许一个执行项并可直接启动；`AI` 和 `MANUAL` 必须先生成或补齐执行项、人工确认计划，再启动工作流。版本会议页默认使用 `AI`，会议参与者不需要先判断是否拆分，只需审核 AI 结果；需要时可在详情中手动补成单执行项。AI 拆解使用独立的 `execution-split.output.schema.json`，每项输出目标端、边界描述、负责人建议、是否必需、依赖索引和验证方式；服务端把依赖索引解析为真实 `ExecutionItem` ID 后保存，不能把自然语言标题当作依赖。

需求变更、构思、原型和排期仍属于需求类型 WorkItem 的专属能力，数据关联使用 `workItemId`；它们不是另一种根对象。版本工作台和端侧 Agent 统一使用 WorkItem API，直接查询 `WorkItem`，不在接口层合并两套列表。

Web 普通表单默认当前版本、折叠选填字段；项目详情快捷弹窗只输入标题，并显式提交弹窗显示的当前版本 ID，成功刷新并筛选到该版本。快捷弹窗另支持选传原型 ZIP，复用 `POST /prototype-imports` 与自动导入状态页，显式提交标题和显示版本；不先创建普通需求。导入接口可选 `title`、`versionId`，校验版本归属后再保存材料，省略版本保持原导入行为。没有当前版本时引导版本管理。两入口均防重复提交，失败保留输入。本地 MCP 创建 WorkItem 必须传 `kind` 和 `versionId`，描述和验收标准可以省略；Skill 不生成占位验收内容。

### 3.2 前端

FlowX Web 当前提供：

- 工作区和 Repository 管理。
- 项目、发布版本、需求、工作流和排期。
- Ideation、设计 Artifact、执行、Review 和人工确认。
- WorkItem（`kind=REQUIREMENT|ISSUE|BUG`）、项目简报和每日 Code Review。
- AI/Git 凭据、组织用户、数据源和投递目标设置。
- Workspace 是业务数据的组织隔离根；Project、WorkItem、WorkflowRun、简报、Code Review 与产物均沿 Workspace 继承组织边界，跨组织按 ID 访问也必须返回不可见。

后续页面应围绕六个中心组织，但在功能具备前不进行只改导航名称的空壳重构。

### 3.3 本地接入

当前本地接入由两部分组成：

- `apps/cursor-extension`：任务列表、仓库匹配、Chat 交接和完成报告。
- `packages/flowx-local`：本地启动、Repository 映射、IDE 打开和 Skill 安装。

演进方向是让 `flowx-local` 作为 FlowX Edge Agent，并把 Cursor 专用逻辑下沉为 `CursorAdapter`；端侧入口统一使用 WorkItem/ExecutionItem 契约。

## 4. 当前核心数据链路

```text
Workspace
  -> Project
     -> ProjectVersion (currentVersionId)
     -> WorkItem (kind / versionId)
  -> RequirementRepository（需求类 WorkItem 的仓库范围）
  -> WorkflowRun
  -> WorkflowRepository
  -> StageExecution
  -> CodeExecution / ReviewReport
  -> ReviewFinding
  -> WorkItem(kind=ISSUE|BUG)
```

该链路已经具备研发流程基础；Artifact、Evidence、ExecutionSession 以及 TestDesign/TestRequest/TestPlan/TestRun 的独立模型已经落地。开发执行的受控会话由 `ExecutionCommand`、检查点和回执构成协作式运行控制：云端保存状态和命令，本地 Agent 在检查点领取并确认。失联是基于服务端最后检查点的健康计算，不代表可以远程终止 IDE。完成报告必须绑定原会话和原执行人，按工作流基线核对 Git 提交后才推进 Review。Spec & Plan 可由本地 `ExecutionSession` 领取，结构化输出继续写入 `StageExecution`，`spec.md` 和 `plan.md` 作为 Artifact 上传。TestDesign 在 Spec & Plan 确认后与开发执行并行，提测前汇合并冻结功能与动态冒烟快照。`LOCAL_SMOKE` 通过 `TestRunTarget`、`TestExecution` 和 append-only `TestExecutionCaseResult` 支持多人多端执行，服务端聚合 `TestResult` 并生成版本化 `TEST_REPORT`。Release、RuntimeFeedback 和自动化测试结果导入仍需继续建设。

`GET /work-items/:id`、通用工作项创建、`PATCH /work-items/:id`、`GET /bugs/:id`、`PATCH /bugs/:id` 和 `PATCH /bugs/:id/status` 在响应中追加只读字段 `creatorName`，无法解析时为 `null`。解析逻辑位于 `apps/api/src/work-items/work-item-creator.service.ts`，与缺陷导出共用；列表接口不返回该字段，原有 `createdByUserId`、`createdByName`、`reportedByUserId` 保持不变。

`DELETE /work-items/:id` 在组织归属校验后、业务状态校验前检查删除权限，判定逻辑位于 `apps/api/src/work-items/work-item-delete-permission.ts`。调用者必须是工作项所属项目组织的成员，且为创建者（`createdByUserId`，为空时取 `reportedByUserId`）或角色为 `admin`、`sub_admin`，否则返回 403。`GET /work-items`、`GET /projects/:projectId/versions/:versionId/work-items`、通用工作项创建、详情和更新，以及 `GET /bugs/:id`、`PATCH /bugs/:id`、`PATCH /bugs/:id/status` 在响应中追加 `canDelete`。该字段只表示身份权限，不代表已满足工作流和执行项的删除条件。

`DELETE /bugs/:id/comments/:commentId` 复用同一判定，创建者取评论的 `createdByUserId`，缺陷的创建者和负责人身份不授予权限。无权删除返回 403；评论不存在、已删除或不属于该缺陷时返回 404。删除写入 `deletedAt`，成功返回 `{ ok: true }`。`GET /bugs/:id/comments`、`POST /bugs/:id/comments` 和 `PATCH /bugs/:id/comments/:commentId` 在响应中追加 `canDelete`。编辑评论仍仅限作者。

`GET /bugs/export` 接收与 `GET /bugs` 相同的筛选和排序参数，`projectId` 必填，不分页。接口返回 `{ items, total }`，每项只包含导出字段，`members` 同时包含验证者和参与人，`creatorName` 依次取 `createdByName`、`createdByUserId` 对应用户和 `reportedByUser`。超过 10000 条时返回 400。Web 在浏览器中按所选字段生成 `.xlsx`。

`POST /workflow-runs`、`POST /work-items/:id/workflow-runs` 和 `POST /bugs/:id/fix-workflow` 统一调用 `WorkflowService.createWorkflowRun`。目标为缺陷时要求 `OPEN` 或 `CONFIRMED`，默认使用缺陷绑定的仓库，否则使用工作区可用仓库；在同一事务中创建 `BUG_FIX` 工作流、绑定执行计划、写入 `fixWorkflowRunId` 并将缺陷置为 `FIXING`。`WorkflowRun.workItemId` 和缺陷专属接口响应中的 `workItem.id` 均为缺陷 ID。缺陷专属接口仍接受 `autoStart`，但响应固定返回 `autoStart: false`。工作项 `kind=BUG` 时，执行、审查和本地交接在上下文边界组装缺陷描述、复现步骤、实际行为和预期行为，不回写缺陷正文。历史上通过 `fixWorkItemId` 关联修复需求的旧工作流保持原关联并沿用其已存储内容。仓库 grounding 完成后跳过构思和设计，直接写入已完成的 `SPEC_PLAN`，停在 `EXECUTION_PENDING`。执行完成后进入 `REVIEW_PENDING`，人工审核结果按 `fixWorkflowRunId` 回写缺陷状态。升级前以 `triggerType=bug_fix` 启动的执行仍进入人工审核；此时若尚未进行 AI 审查，发起 AI 审查按首次审查处理。

启动工作流不要求组织已配置在线 AI。未指定 `aiProvider` 且无可用凭据时记录默认执行器；显式指定未配置的执行器仍被拒绝。后续发起云端阶段时，若记录的执行器不可用而组织已有其他凭据，改用组织默认执行器。返工或回退到执行及更早阶段时，已完成执行项重置为 `READY`。

`GET /cursor-local/workflow-position` 返回工作项 `kind`、`executionItems` 和 `repositories`。`POST /execution-items/:id/claim` 只在执行阶段领取，成功时附带 `handoff`；`GET /cursor-local/execution-items/:id/context` 仅向当前领取人附带 `handoff`。`handoff` 包含 `executionSessionId`、任务上下文及各仓库的 `workflowRepositoryId` 和 `workingBranch`。

### 工作流接续与本地协同

需求详情从已有 `WorkflowRun` 展示状态与仓库范围：单条活跃流程直接继续，多条逐项选择，终态保留历史入口。另起流程复用启动窗口的仓库与执行器选择，展示占用范围并由服务端校验冲突。工作流详情将当前任务、阶段导航、产物与操作前置，需求背景、分支、统计与质量入口默认折叠；当前任务始终取服务器当前阶段，不随历史阶段选择改变。

`GET /workflow-runs/:id/collaboration` 在组织权限内纯读取各阶段最新 attempt 的最新本地 `ExecutionSession`，返回执行人、运行健康度、最近回报与操作权限，不调用会隐式领取的 handoff。健康度复用 `getExecutionHealth`；`controlMode=NONE` 或缺少真实检查点的会话属于未知状态，领取时间不得作为本地启动证据。失联只表示缺少新回报，不能自动释放会话。

本地构思、设计和 Spec & Plan 的领取与回传统一核对组织及 `claimedByUserId`：原领取人幂等领取复用原会话，他人领取得到冲突，并发首次领取只允许一个成功。回传不能以组织访问权限替代领取身份；无领取人的历史会话必须先重新交接。`flowx_get_workflow_position` 在他人占用时返回兼容动作 `localAction: none` 和等待说明，继续上下文只采用最新已确认的上游产物，不能因本机文件或旧聊天推断阶段。

`POST /workflow-runs/:id/local-task/release` 接收 `{ executionSessionId, confirmedStopped: true, reason }`，`reason` 去空白后必填且不超过 2000 字。该恢复入口仅允许当前 `BRAINSTORM`、`DESIGN`、`SPEC_PLAN` 待执行阶段最新 attempt 中仍活动的、`controlMode != COOPERATIVE` 的本地任务。原执行人或同组织管理员可操作，无 owner 的历史会话仅同组织管理员可操作；必须确认已在原设备停止。事务将旧会话置为 `CANCELLED`、当前 `StageExecution` 置为 `FAILED`，并以 `execution.local_task_released` 记录操作人、原因和停止确认。后续领取创建新 attempt，旧会话的晚到回传被拒绝。此接口不能远程关闭 IDE，开发阶段的协作式停止请求与本地回执保持原有机制。

所有 `LOCAL` 会话的公共写入口统一使用领取人校验，包括通用心跳/状态、SyncEvent、Artifact 上传/内容/删除与 Evidence；读取仍按组织可见。构思、设计、方案与冒烟的终态只能通过专用编排回传或明确交接，不能用通用 `complete/fail/cancel` 单独改变会话。`CANCELLED` 会话拒绝后续写入。专用回传产生的 Artifact 必须绑定 `executionSessionId`；历史上没有会话绑定的记录只读，不再进入新的执行链路。

`POST /workflow-runs/:id/design/submit-local` 仅供尚未使用本地设计会话的旧集成使用，必须提供登录身份并记录产物和阶段执行人、锁定工作流版本。流程一旦存在本地设计会话，该兼容入口返回 `409` 并引导当前会话的专用回传，避免已取消任务绕过晚到结果校验。

### 工作流删除

`GET /workflow-runs/:id/deletion-preview` 返回活动任务（`RUNNING` 阶段、活动执行会话、`IN_PROGRESS`/`BLOCKED` 执行项）、执行人和当前用户是否可删除。`DELETE /workflow-runs/:id` 默认拒绝存在活动任务的工作流；携带 `terminate=true` 时允许终止并删除。HTTP 删除要求登录且属于同一组织。终止权限为组织管理员，或全部活动任务的执行人；存在无执行人记录的任务时，还要求调用者是工作项负责人或创建人。

删除在同一事务内锁定工作流并复核状态与权限，把未完成执行项重置为 `READY`，把关联的 `FIXING` 缺陷恢复为 `CONFIRMED`，再删除工作流及其级联记录。已关联测试设计或提测时返回 `409`。需求删除内部仍沿用存在 `RUNNING` 阶段即拒绝的规则。

云端后台任务不会被强制中断，迟到结果因记录不存在而丢弃，任务结束后再次清理该工作流的本地文件。访问不存在的工作流或执行会话返回 `404`，错误码分别为 `WORKFLOW_RUN_NOT_FOUND` 和 `EXECUTION_SESSION_NOT_FOUND`。

### 原型 ZIP 自动导入与流程快照

失败导入统一通过重新导入入口处理：不选新包时调用 `POST /prototype-imports/:id/analyze`，选择新包时调用 `POST /prototype-imports/:id/files` 并传 `replace=true`；两者都可传 `aiProvider`（`codex` / `cursor`）。执行器与重试状态、修订通过同一次 CAS 更新；换包使用完整材料替换但保留历史 ZIP。后台读取新记录解析对应组织凭证，并传递给后续工作流。认证错误返回固定提示，日志仅记录导入 ID、执行器、修订与错误分类，不直接输出上游异常。

`PrototypeImport` 与需求类 WorkItem 一对一关联，保留 `ANALYZING / WAITING_CONFIRMATION / FAILED / CONFIRMED` 状态、CAS `revision`、独立材料版本、文件清单、分析及历史答案。所有访问经项目 Workspace 校验组织。上传私有保存原包，事务创建 WorkItem，后台通过现有 AI invocation 组织凭据整理。新导入不经过人工确认；历史等待确认记录打开后自动接续。

Codex / Cursor 的 `analyzePrototype` 共用 `prototype-analysis.output.schema.json`。分析上下文有界，材料为非指令，来源路径必须属于材料清单；不支持的 executor 明确失败。AI 输出校验后事务保存需求类 WorkItem、简报和设计产物，`CONFIRMED` 表示资料落库完成，自动导入 `confirmedBy=null`，不伪造人工确认；未答问题仍作为 `brief.openQuestions`，建议不会擅自生效。失败重试按 revision 比较，过期任务不能覆盖新结果；流程接续失败复用整理结果并替换同类导入产物。

资料落库后由服务端 WorkflowService 自动创建工作流。`REQUIREMENT_INTAKE` 保存不可变导入快照，grounding 后复用简报与原型页面，记录 BRAINSTORM 为跳过、DESIGN 为完成，再经现有状态机到 `SPEC_PLAN_PENDING`。查询导入返回 `workflowRunId`；浏览器轮询仅更新状态，成功自动跳转。回到需求详情后不再常驻导入模块，只保留重新分析与下载当前包；重新分析上传新 ZIP，并走需求变更的重新走流程。处理中或失败时仍可按需展开材料。接续失败变为 `FAILED`，保留材料；重启中断记录可重试。无需用户打开页面才能执行后台接续。后续技术方案、开发与验收保留现有流程。

原型存储在 API 工作目录 `.flowx-data/prototype-imports/{id}/{materialRevision}`，保存各次原包与合并材料。预览静态内联包内资源，不安装依赖或执行构建命令。HTML 置于可信外壳的 sandbox iframe（无 same-origin）中；外壳 CSP 的 `frame-src 'none'` 阻止内部原型自身外部导航，原型 CSP 限制请求、资源与表单。包内导航经消息源校验及清单校验转发；新窗口同样保留可信外壳。进入工作流的页面由 `PrototypeArchive` 按路径/标题归一为固定 `平台端`、`手机端`、`眼镜端`，不使用 ZIP 任意目录名作为端；无明确标识时默认平台端，原始页面路径仍保留为 page id。分析字段 `requirementDocuments` 列出需求文档路径：非空时产品构思阶段完成并展示原文，这些路径不进入设计稿；缺失或为空时跳过产品构思。它是原型预览环境，不是完整应用运行环境。完整接口、限制与备份见 [原型导入](prototype-import.md)。

需求变更可携带新的原型 ZIP。`RequirementChange.prototype` 保存材料归档 ID、SHA-256、AI、清单和分析快照；新流程只读取该不可变快照，旧 `PrototypeImport`、旧流程和产物不被覆盖。变更 ZIP 的下载使用需求组织权限，后台分析失败和工作流启动失败分别保留可重试状态。

工作流设计稿页面通过 `GET /workflow-runs/:id/design-artifacts/page?surfaceId=...&pageId=...` 查询，原始页面标识（包括 ZIP 内目录）仅放在查询参数中，避免反向代理解码路径斜杠后破坏路由。Controller 校验必填字符串，再复用组织范围内工作流查询与产物清单匹配；旧路径接口保持兼容。

### 正式需求变更与流程重启

需求详情与工作流详情复用变更入口。变更以独立 `RequirementChange` 保存，需求修订递增，记录提交者、原文、来源流程和重启结果；原始需求描述及历史产物不被增量直接覆盖。提交请求使用 `requestId` 幂等，所有查询和写入遵循组织归属校验。

`GET /work-items/:id/changes` 返回修订与正式变更记录，可带 `workflowRunId` 查询当前研发上下文读取修订及待同步状态；`POST /work-items/:id/changes` 接受一句话 `content`、`SUPPLEMENT | RESTART` 模式、`requestId` 和可选来源流程。`POST /work-items/:id/changes/:changeId/restart` 接续保存过的重启请求，重试不重复建立流程。

统一上下文渲染将正式变更按修订顺序附在原始需求之后，供后续云端生成和本地领取使用；阶段输入记录读取修订，查询不把旧任务改写成已同步。变更不新增审批门禁，也不声称运行中的 IDE 已实时收到新要求。

重新走流程绑定来源变更和旧流程，复用仓库准备与工作流状态机，明确重做构思、设计和方案，不能因原型已导入就复用过时的已确认结果跳过。没有实际运行任务的旧轮可被取代，保留历史；实际运行任务冲突时保存待启动记录，后续显式重试。创建副作用与数据库幂等写入分离，启动失败和中断可恢复。

其他需求仅待执行时可以继续排队，不被本次重启替代。首建与失败重试在仓库准备前后都复查实际运行任务，准备中的流程也参与互斥。

### 多仓分支交付

`CodeBranchSubmission` 关联 WorkflowRun、StageExecution、WorkflowRepository 与 User。同阶段、同仓库、同分支、同提交人的记录唯一，重复提交更新本人 headSha。它表示代码来源，不表示任务指派或执行会话。组织隔离同步纳入 Prisma scope。

`GET /workflow-runs/:id/code-delivery` 返回仓库、当前尝试分支、提交权限/原因、已冻结交付及按 attempt 分组的只读 history；历史提交不能确认至当前尝试。`POST .../branches` 接收 `{ workflowRepositoryId, branch }`，服务器读取完整 SHA。首次提交建立 `executor: CODE_DELIVERY` 的开发尝试，进入 EXECUTION_RUNNING，后续多人提交继续汇集。`POST .../confirm` 接收 `{ submissions: [{ id, headSha }], confirmed: true }`；每仓仅一个最终分支，允许显式选择仓库子集。身份来自认证上下文，不接受前端提供提交人。

提交与确认在 Git I/O 前读取流程版本，事务内 CAS 并重新核对当前 attempt，防止分支更新、返工和确认竞争。Git 凭据显式按已校验组织读取，不借用其他组织最近保存的凭据；部署级环境 token 仍沿用既有优先级。Git 在隔离临时 bare 仓库读取共同基线与所选 commit 的实际 diff，不切换主工作副本；分支变化、无差异、权限错误或输出超限会明确失败。确认写入 CodeExecution 与阶段输出的 delivery 快照、工作流级 GIT_COMMIT Artifact，并使用既有状态机到 REVIEW_PENDING。所选仓库工作分支更新为交付分支，清空旧本地路径；AI review 只采用选中仓库上下文和实际 diff。

冒烟版本优先取最新已完成开发 attempt 的 delivery；新尝试尚未完成时不会回退上一轮冻结交付。旧单人完成继续兼容会话 Evidence。已冻结分支交付禁止旧执行结果手改和自动提交推送路径；实际合并、构建、测试和发布结论不由分支存在推断。

从已确认分支切换到云端返工时，CAS 成功后才在后台按交付分支准备所选仓库的新 attempt 隔离 checkout，使用明确组织凭据。阶段 input 的 `sourceDeliveryStageExecutionId` 继承交付范围；后续连续修复保留本地未推送改动，审查与推送同步限定仓库范围。准备失败不调用 AI，旧冻结产物保留供追溯。

### 提测与冒烟读取契约

`LOCAL_SMOKE` 保留按目标端和用例租约并行、版本指纹校验、原始结果追加及失败优先聚合，回传入口同时验证组织和原领取人身份，不能代用他人的 `TestExecution`。有效租约、必测项缺结果或阻断项未通过时仍阻止生成报告。

提测报告读取在尚无报告时明确返回 HTTP 200、JSON `null`，避免空响应导致 JSON 解析失败。提测详情的基本信息、报告和冒烟轮次独立加载，局部失败保留已有信息并单独重试；主请求区分 `403`、`404` 与网络错误，不从空数据推断记录不存在。

### 正式质量执行与报告

质量域新增指定库/模块的选例和冻结适用端，`TestRun.executionMode` 将本地功能/回归与旧人工轮次区分。正式本地会话为 `QUALITY_TEST`，与 `LOCAL_SMOKE` 入口隔离；复用执行会话、Artifact、租约、组织和原领取人边界。分批回传以独立 `QualityProgressEvent` 记录幂等，事务内写入逐例事实和聚合结果；续租/释放/取消不会伪造设备停止。

质量 IDE 交接复用一次性短期票据与本地桥接，验证当前组织成员和任务项目，兑换时领取，完成仓库映射与基线检查后才打开 IDE；失败释放范围。MCP 保持薄桥接，查询设计、选例、正式轮次、进度、结束和报告统一复用质量 API。旧包/旧服务端不支持时明确返回能力错误，旧冒烟继续兼容。

`QualityTestReport` 保存不可变快照与独立 Artifact。轮次报告独立于冒烟通过门禁，失败也可归档；最终报告要求轮次终态且无有效租约。任务报告按真实仓库身份、明确基线和显式 Bug 回归替代计算有效组合，未替代的不同版本结果不能宣称当前版本已测。统一状态聚合检查活动正式轮次、功能快照覆盖及有效报告事实指纹，避免单个轮次覆盖整个提测。详细 API、统计与兼容见 `docs/quality-foundation.md`。

### 并行开发进展查询

Web 的默认首页“研发看板”（`/dashboard`）使用 `GET /execution-sessions` 的页码模式，聚合当前组织下 `executorType=LOCAL`、阶段为 `EXECUTION` 的会话。传入 `page` 或 `view` 启用该模式；`view` 支持 `active`、`attention`、`completed`、`all`，Web 默认 `active`。保留 `projectId`、`workflowRunId`、`status`、`sourceTool`、`since`、`until`，新增 `claimedByUserId` 和 `search`（需求名称包含匹配）。`take` 默认 20、最大 100；`page` 为 1～1000000 的整数，不能与 `cursor` 混用。

返回 `{ items, total, page, pageSize, totalPages, counts, nextCursor: null }`，其中 `counts` 包含 `active`、`attention`、`completed`、`all`。概览与列表在同一事务读取，按组织及公共筛选条件统计，忽略 `page`、`view` 和精确 `status`；`active` 与 `attention` 可重叠，不能相加。空结果按第 1/1 页返回，越界页回到末页。服务端先按组织和筛选范围计数，再把阻塞、失败、待停止回执和失联会话置顶，同组按 `createdAt desc, id desc` 排序后分页，计数和记录读取在同一事务完成。失联复用协议中的 `EXECUTION_STALE_AFTER_MS` 和受控会话定义；尚无检查点或旧兼容会话属于未知状态。未传 `page`、`view` 的请求保持旧游标契约和排序。

根路由和普通登录默认进入 `/dashboard`；旧 `/execution-sessions` 列表路径保留查询条件与片段重定向到看板，原详情路由保留。认证保护保存原路径、查询与片段，深链接登录后返回原目标。侧栏看板为首项，列表和详情均归属看板导航。

列表批量附带项目名、阶段状态摘要、最新 `execution.progressed` 事件及测试/构建/Agent 摘要各自最新的一条证据，无需每条会话再发查询。`GET /execution-sessions/:id` 另行返回 `latestProgress`，避免进度被最近心跳挤掉。页面展示已有事实，不采集 IDE 对话、不生成进度百分比。URL 保存筛选和页码，筛选变化回到首页，后台刷新保留已有内容。独立详情使用专用 `DevelopmentProgressDetail` 展示当前进展、最近进展和分类开发结果，不再复用运行控制面板。`GET /execution-sessions/:id/events` 支持可选 `view=progress`，在组织访问校验后先筛选 `execution.*` 且非 `execution.heartbeat` 的事件，再进行原有游标分页；省略 `view` 保持原契约，非法视图返回 400。Web 请求该视图最近 10 条并与 `latestProgress` 合并、去重和倒序展示，心跳不会挤掉历史进展；结果按 `evidenceType` 分类，`REPORTED`、`VERIFIED`、`REJECTED` 显示为本地回报、已核验、核验未通过，不将记录核验状态当作测试结论。技术信息默认折叠，结果读取失败保留已有数据并提示重试。工作流原有协作式控制入口继续保留。

`POST /execution-sessions/:id/checkpoint` 和 MCP `flowx_execution_checkpoint` 支持可选 `progressSummary`（1～2000 字符，去空白后非空）。摘要变化时，在原有执行人、设备和会话版本校验后，同一事务更新会话摘要并追加 `execution.progressed`，重试相同摘要不重复写事件。终态和已有停止请求的会话忽略新摘要，不覆盖已有结果；省略摘要时沿用普通检查点节流。客户端继续保持薄透传，不新增本地状态机和 Outbox 队列。

## 5. 工作流设计原则

- `WorkflowRun` 表达一次业务流程。
- `StageExecution` 按 attempt 追加，保留阶段执行历史。
- 状态流转统一通过 `WorkflowStateMachine` 或工作流编排服务校验。
- 本地执行和云端执行是同一状态机上的不同 executor。
- AI 审查的 `aiProvider` 由本次 `/workflow-runs/:id/review/run` 或 `/review/revise` 请求选择，记录在审查 `StageExecution.input`；未传时使用 `WorkflowRun.aiProvider`，因此开发与审查可以使用不同工具。
- 人工确认是流程能力，不应耦合具体 AI Provider。
- `ExecutionSession` 表达一次本地、Agent、Worker 或测试执行；领取记录和真实本地运行证据分别展示。

## 6. AI 与工具接入原则

- 业务服务依赖 `AIExecutor` 或后续通用执行契约，不直接依赖 Provider SDK。
- Prompt、输出 schema 和校验逻辑保持单一事实来源。
- Cursor、Codex、OpenDesign 等端侧工具通过 Adapter 接入统一同步协议。
- MCP 用于提供上下文和工具调用，不拥有 FlowX 的业务状态。
- 源代码以 Git 为事实来源；FlowX 保存分支、Commit、MR、摘要和 Evidence。

## 7. 目标模块

```text
FlowX 云端控制平面
├── 项目管理中心
├── 研发流程中心
├── AI 上下文中心
├── 测试与质量中心
├── 发布与运维中心
└── 治理与度量中心

FlowX 端侧执行平面
├── FlowX Edge Agent
├── Tool Adapter SPI
├── Repository / Branch Mapping
├── Local Runner
├── Artifact / Evidence Collector
└── Offline Queue

端云同步层
├── Command
├── Context Package
├── Sync Event
├── Artifact Upload
└── Identity / Idempotency / Trace
```

详细领域职责、同步事件、数据所有权和 90 天路线以目标架构文档为准。

## 8. 基础设施演进

| 阶段 | 数据库 | 异步任务 | Artifact | 部署形态 |
| --- | --- | --- | --- | --- |
| 当前 MVP | SQLite | 进程内调度 | 本地文件和数据库记录 | 单实例 API + Web |
| 端云协同第一阶段 | SQLite/PostgreSQL 过渡 | Redis/BullMQ | MinIO/S3 | API + Worker |
| 企业部署 | PostgreSQL | 可靠队列和独立 Worker | Object Storage | 多实例 API + Worker Pool |

近期保持模块化单体，不按业务中心直接拆微服务。拆分触发条件包括独立扩缩容、独立故障域、独立安全边界或明确的团队所有权。

## 9. 实施优先级

1. 抽取通用 Edge Agent、ExecutionSession 和同步协议。
2. 建立 Artifact/Evidence Center 和数字主线关联。
3. 接入 Cursor、Codex、OpenDesign Adapter。
4. 在现有 TestRequest、Test Plan、Test Case、Test Run 基础上接入 AI 影响分析、自动化结果和质量门禁。
5. 串联 Release、Environment 和运行反馈。
6. 再推进 PostgreSQL、多实例、企业权限、审计和成本治理。

## 10. 测试用例编号

正式用例的 `externalId` 由质量域服务端分配，按库采用 `TC-000001` 起的流水号。`TestCaseLibrary.nextCaseNumber` 与用例写入共用事务，串行分配并保留历史、归档和导入编号；Web 新建、批量导入和测试设计确认共用分配函数。Web 编辑编号只读，旧 API 显式编号输入继续兼容，已有用例与快照不批量改写。用例画像包含场景类型、用例类型、适用机型、追溯 ID、测试目的、通过标准、失败判定、自动化状态和备注。`applicableEnds` 是产品适用端多选。本地测试轮次和冒烟的 `targetKeys` 使用同一套取值：`phone`、`glasses`、`platform`、`backend`。详见 [测试与质量中心](quality-foundation.md#用例编号)。

## 11. 文档维护规则

- 根目录 `ARCHITECTURE.md` 维护全局架构与领域一致性约束，`docs/architecture/domains/` 维护领域能力和契约，根目录 `DESIGN.md` 管理 UI 规范入口。
- 本文维护当前实现边界和目标演进索引。
- `docs/architecture/edge-cloud-ai-rd-platform.md` 维护目标架构和实施原则。
- 具体功能设计继续放在对应专题文档中。
- 架构发生变化时，先更新 Mermaid 权威图，再更新 PNG 展示图。
- 规划能力上线后，必须同步更新 README、用户手册和相关 API/数据模型文档。


### 提测范围工作台补充（2026-11-10）

提测草稿沿用候选和范围记录，纳入条件统一为 `action != EXCLUDE && resolution != REJECTED`。Web 通过草稿 API 的可选 `view=selected/library/exceptions` 查询服务端分页、目录筛选和全局数量；默认只审阅例外，服务端为例外返回 `exceptionReason`。目录通过 `testRequestId` 获取按模块及全部后代计算的 `scopeSummary`。模块批量写入支持 `AI_RECOMMENDED` 和 `ALL`，前者只恢复已有 AI 候选，未传策略继续保持旧客户端整模块纳入语义。移除/恢复与范围记录在同一事务更新，以 `scopeRevision` 防止旧操作覆盖；整模块操作在服务端包含全部后代，不受列表分页影响，确认快照后拒绝修改。AI 生成状态通过新增可选 `designStatus` 返回，与原准备状态区分；原草稿查询及本地提测、执行协议保持兼容。人工入库入口保留在详情，确认提测不自动维护长期用例库。具体契约见 [测试与质量中心基础设计](quality-foundation.md#提测范围工作台)。

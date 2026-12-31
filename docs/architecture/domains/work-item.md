# WorkItem 领域规范

上级规范为 [ARCHITECTURE.md](../../../ARCHITECTURE.md)。本文件定义需求、问题、缺陷的统一业务契约及功能一致性基线。工作项的页面模板、属性分组和编辑方式见 [工作项 UI 规范](../../../apps/web/docs/domain-patterns/work-item.md)。

## 领域模型

`WorkItem` 是需求、问题、缺陷的统一业务根，通过 `kind` 区分 `REQUIREMENT`、`ISSUE`、`BUG`。同一个工作项可从需求/问题/缺陷列表、版本工作台、工作流及关联业务入口访问，使用同一个 `id`。

```mermaid
flowchart TD
    P["Project"] --> V["ProjectVersion"]
    P --> W["WorkItem"]
    V -. "可选版本归属" .-> W
    W --> R["REQUIREMENT"]
    W --> I["ISSUE"]
    W --> B["BUG"]
    W --> Member["WorkItemMember"]
    W --> Label["WorkItemLabel"]
    W --> Run["WorkflowRun"]
    W --> Plan["ExecutionPlan → ExecutionItem"]
    W --> Activity["评论 / 附件"]
```

工作项编号 `displayCode` 用于用户识别，内部 `id` 用于接口、路由和关联。项目归属、版本归属及组织权限由服务端验证。工作流和执行计划通过工作项关联，状态遵循各自的生命周期。

## 能力矩阵

下表定义公共能力的适用范围，完整详情及完整编辑的交互由 UI 规范规定。适用表示领域应提供能力，现存入口的差异见本文末尾。

| 能力 | REQUIREMENT | ISSUE | BUG | 契约或领域说明 |
| --- | :---: | :---: | :---: | --- |
| 编号、标题、描述、备注 | ✓ | ✓ | ✓ | 使用统一标识与内容字段 |
| 项目、发布版本 | ✓ | ✓ | ✓ | `projectId`、`versionId` |
| 业务状态、优先级 | ✓ | ✓ | ✓ | `status`、`priority`，状态集合及转换可按类型约束 |
| 负责人 | ✓ | ✓ | ✓ | `ownerUserId`，单选 |
| 验证者 | — | — | ✓ | `WorkItemMember(role=VERIFIER)`，可选单选 |
| 参与人 | ✓ | ✓ | ✓ | `WorkItemMember(role=PARTICIPANT)`，多选 |
| 项目标签 | ✓ | ✓ | ✓ | 项目内 `WorkItemLabel` 关联 |
| 创建者、创建时间、更新时间 | ✓ | ✓ | ✓ | 只读，`creatorName`、`createdAt`、`updatedAt` |
| 删除权限 | ✓ | ✓ | ✓ | 仅创建者和组织管理员，响应字段 `canDelete` |
| 评论、普通附件 | ✓ | ✓ | ✓ | `WorkItemComment`、`WorkItemAttachment`，目标共享能力 |
| 评论删除权限 | 待接入 | 待接入 | ✓ | 仅评论作者和组织管理员，响应字段 `canDelete` |
| 工作流、执行计划 | ✓ | ✓ | ✓ | 统一由 `WorkflowService.createWorkflowRun` 启动并绑定执行计划；缺陷跳过前置阶段 |
| 需求专属内容、需求变更 | ✓ | — | — | 验收标准、功能模块、风险影响、产品需求文档及 `RequirementChange` |
| 需求排期与构思 | ✓ | — | — | 需求规划、ideation 和既有排期服务 |
| 严重程度、分支、预期与实际行为 | — | ✓ | ✓ | 问题与缺陷的现有内容字段 |
| 缺陷复现、修复与验证流程 | — | — | ✓ | 缺陷专属复现步骤、修复结果及验证操作 |
| 列表导出全部 | 待接入 | 待接入 | ✓ | `GET /bugs/export`，复用列表筛选与排序，单次最多 10000 条 |

缺陷列表与详情的状态切换（`PATCH /bugs/:id/status`）和完整编辑（`PATCH /bugs/:id`）共用缺陷状态清单，均支持「复现中」(`REPRODUCING`)。

缺陷验证者负责复验。通用工作项和 `/bugs` 创建、更新共用组织成员校验与事务写入。创建省略 `verifierUserId` 时默认使用当前创建者，更新省略时保留，传 `null` 清空，传成员 ID 替换原验证者。详情通过 `members` 返回各角色，列表仅加载验证者关系。已修复且未指派时提示复验，状态仍可继续流转。云效导入和重新同步按成员映射写入，未匹配时保留已有值。

缺陷工作流与需求、问题共用 `WorkflowService.createWorkflowRun`。`POST /workflow-runs`、`POST /work-items/:id/workflow-runs` 和 `POST /bugs/:id/fix-workflow` 都走这条路径。缺陷须为 `OPEN` 或 `CONFIRMED`，创建 `BUG_FIX` 工作流时在同一事务中绑定执行计划、写入 `fixWorkflowRunId` 并把缺陷改为 `FIXING`。仓库准备完成后跳过构思和设计，停在 `EXECUTION_PENDING`，由用户选择本地或云端执行，完成后进入 `REVIEW_PENDING`。工作项为缺陷时，执行、审查和端侧交接都使用由缺陷字段组装的上下文。人工审核结果按 `fixWorkflowRunId` 回写缺陷状态：通过为 `FIXED`，返工为 `FIXING`，失败为 `CONFIRMED`。`fixWorkItemId` 仅保留历史修复需求关联，旧工作流不迁移，同一缺陷的新一轮修复同样直接挂在缺陷上。

缺陷状态实际变为 `FIXED`、`WONT_FIX` 或 `CLOSED` 时，快速切换、完整编辑和通用更新均在保存成功后通知当前验证者。验证者本人关闭时跳过验证提醒。负责人、参与人和验证者按用户 ID 合并通知。仅修改验证者或重复保存相同状态时不触发验证提醒。

三类工作项的工作流共用删除规则。删除工作流时，绑定执行计划中 `IN_PROGRESS` 和 `BLOCKED` 的执行项重置为 `READY`，`COMPLETED` 和 `CANCELLED` 保持不变；关联的 `FIXING` 缺陷恢复为 `CONFIRMED`。详见 [工作流删除](../../system-design.md#工作流删除)。

返工或回退到执行及更早阶段时，已完成的执行项重置为 `READY`。失败工作流的执行项保留原状态以便恢复，但不出现在端侧任务列表，也不阻止删除工作项。删除缺陷时会一并删除其已结束的工作流。

`WorkItemInsightService` 提供面向问答的工作项只读检索与统计，适用范围为指定组织内启用项目中的全部工作项类型。未完成指需求和问题的 `ACTIVE`、`OPEN`、`IN_PROGRESS`，以及缺陷的 `OPEN`、`CONFIRMED`、`REPRODUCING`、`FIXING`。成员筛选区分负责人、参与人和验证者。工作项详情仍由 `WorkItemsService` 读取。钉钉问答机器人复用这些服务，不提供写入。

## 公共字段与操作语义

- `ownerUserId` 表示工作项负责人。负责人和参与人均需通过组织归属校验。
- 参与人通过 `participantUserIds` 写入，响应使用 `members` 中的 `PARTICIPANT` 角色。创建省略时无参与人，更新省略时保留成员，传空数组时清空参与人，变更参与人不得影响其他成员角色。
- 创建者由服务端在创建时记录，不可编辑。通用创建写入 `createdByUserId`，需求专属创建和原型导入同时写入 `createdByName`，缺陷专属创建和审查转化写入 `reportedByUserId`。`creatorName` 由 `work-item-creator.service.ts` 统一解析，依次取 `createdByName`、`createdByUserId` 对应用户和 `reportedByUserId` 对应用户，均缺失时为 `null`。通用详情、创建、更新，缺陷详情、编辑、状态切换及缺陷导出返回该字段。
- 删除工作项要求调用者是所属组织成员，并且是创建者或组织管理员（`admin`、`sub_admin`）。创建者取 `createdByUserId`，为空时取 `reportedByUserId`；不按 `createdByName` 判定，缺少创建者 ID 的历史数据仅管理员可删。负责人身份不授予删除权限。无权删除返回 403，判定先于工作流和执行项检查。`canDelete` 由服务端按当前调用者计算，只表示身份权限。
- 删除评论复用工作项删除判定，创建者只取评论的 `createdByUserId`，缺少作者 ID 时仅管理员可删。工作项的创建者和负责人身份不授予删除他人评论的权限。无权删除返回 403，删除以 `deletedAt` 软删除，`canDelete` 由服务端按当前调用者计算。
- `updatedAt` 随工作项字段、状态、成员和标签的保存刷新，评论和普通附件的增删不刷新。
- `labelIds` 使用项目标签 ID。更新时省略保留，空数组清空，标签跨版本保留且需要校验同一项目。
- 可清空的单值字段，例如负责人和发布版本，通过 `null` 表达清空。各入口遵循统一 DTO、权限和兼容规则。
- 工作项更新沿用服务端 `updatedAt` 乐观并发控制。多字段修改和关联写入保持事务一致性，变更通知走统一工作项通知服务。
- 列表筛选、排序、分页和汇总以服务端查询为准，版本工作台、专属列表和本地调用使用相同的工作项身份和契约。

具体分页、标签、工作项状态和执行契约见 [系统设计](../../system-design.md)。端云适配见 [AI 可维护性规范](../ai-maintainability.md)。

## 实现边界与入口

| 层级 | 实现或实际入口 |
| --- | --- |
| 数据 | `prisma/schema.prisma` 中的 WorkItem 及关联模型 |
| 通用 API | `apps/api/src/work-items`，`GET/POST /work-items`、`GET/PATCH/DELETE /work-items/:id`、版本工作项接口 |
| 需求专属 API | `apps/api/src/requirements`，需求变更、排期和 ideation 等 |
| 缺陷专属 API | `apps/api/src/review-artifacts` 的 `/bugs` 系列，承载现有缺陷专属操作 |
| Web | `/requirements`、`/issues`、`/bugs`、版本工作台、`/work-items/:id`、`/bugs/:bugId` 及其他关联入口 |
| 创建与导入 | 通用创建、版本快速创建、缺陷创建、原型导入、外部集成导入等实际写入入口 |
| 本地工具 | `flowx_create_work_item`、`flowx_update_work_item`、`flowx_delete_work_item`、`flowx_list_version_work_items` 等 |
| 钉钉机器人 | `apps/api/src/dingtalk-robot`，只读统计和详情查询 |

公共能力优先由 `WorkItemsService` 或工作项领域的共享能力服务提供。类型专属接口、版本接口和导入路径复用公共校验、写入及通知逻辑。Web 类型和 API 映射通过 `apps/web/src/types.ts` 与 `apps/web/src/api.ts`，端云共享契约和 MCP 参数需要同步检查 `packages/flowx-protocol` 与 `packages/flowx-local`。

## 公共能力验收

新增参与人、标签、负责人等公共字段或角色时，按所有适用 `kind` 和上表入口验证。

- 通用创建/更新、类型专属写入及导入能按其入口职责接受、校验和写回该字段。
- 返回对象包含相同语义的字段或关系，完整详情可读取，完整编辑可回填、保存和清空。
- 版本工作台与类型专属入口读取同一份数据，修改后保持一致。简化入口的字段省略必须保留其他数据。
- 同一公共操作具有一致的权限、并发冲突、错误、事务及通知行为。
- 根据本地工具适配结论验证工具 schema、请求透传和响应消费，并覆盖历史客户端与历史数据。
- 本地工作项工具覆盖所有适用类型，并检查公共关联字段的对象发现、Skill 说明及实际工具调用。详见 [端侧工作项工具规范](../../../packages/flowx-local/docs/tool-design.md#公共能力的端侧覆盖)。

公共能力测试优先覆盖三种 `kind`，随后覆盖实际使用的专属入口。类型专属能力还需要覆盖不适用类型的行为。

## 现存差异与迁移方向

- `WorkItemDetailPage` 通过 `WorkItemEditDialog` 支持参与人编辑，但 `WorkItemMetaPanel` 展示和编辑负责人、优先级、发布版本及缺陷验证者。后续公共属性变更统一扩展属性组件并覆盖完整详情。
- `BugDetailPage` 仍有独立的公共字段表单及保存路径，属性通过 `PATCH /bugs/:id` 按字段即时保存，沿用相同的省略、清空、并发和通知语义。`/bugs` 的部分公共字段校验和写入也存在独立实现。保留缺陷专属流程的同时，逐步收敛到统一公共属性组件和领域服务。
- 评论和普通附件目前主要通过缺陷专属 API 和页面使用，数据归属已经定义在工作项上。评论删除目前只通过 `/bugs/:id/comments` 提供，权限判定已放在 `work-item-delete-permission.ts`。后续建成工作项公共能力时需同步补齐需求、问题及相应详情和权限。评论仅供网页操作，本地工具不读取也不写入评论。
- 列表「导出全部」目前只在缺陷列表提供。后续接入需求、问题和版本工作台时，应复用各自列表的筛选与排序，并沿用 Web 的 `ListExportButton` 和 `list-export`。该能力仅供网页下载，本地工具不提供导出。
- `RequirementsService.remove` 是未接入路由的旧删除实现，不包含删除权限校验，不得直接暴露。
- 云效导入的缺陷以执行导入的人作为创建者、导入时间作为创建时间，尚未保存云效原始创建信息。工作项列表接口不返回 `creatorName`，本地工具 `flowx_list_version_work_items` 只提供原始创建者字段和时间，`flowx_create_work_item`、`flowx_update_work_item` 的响应透传 `creatorName`。
- 升级前已在执行的 `BUG_FIX` 工作流按原逻辑结束；这类没有执行计划的工作流在返工或回退到执行阶段时补建执行计划。
- `WorkItemDetailPage` 只在存在已确认且未绑定的执行计划时显示「启动工作流」，缺陷通常从缺陷详情发起。
- 本地工作项工具通过 `flowx_list_organization_members` 发现组织成员，复用 `flowx_create_work_item` 和 `flowx_update_work_item` 写入验证者。负责人清空等契约仍有差异，见 [端侧已知差异及迁移方向](../../../packages/flowx-local/docs/tool-design.md#已知差异及迁移方向)。

这些条目用于指导后续相关能力改造。当前入口是否已有完整支持，以实际代码及测试为准。

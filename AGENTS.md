# FlowX Agent Guide

## 语言规范

- 默认使用简体中文与用户交流，包括工作进度、问题说明、代码审查意见和最终答复。
- 默认使用简体中文编写或更新 README、设计文档、需求规格、实施计划、测试计划、运维文档、发布说明和变更日志。
- 代码标识符、类型名、函数名、文件路径、命令、配置键、环境变量、接口路径、HTTP 字段、错误码和协议名称保持原始英文。
- 代码注释默认使用简体中文；如果目标文件已有明确的英文注释规范，遵循文件和子项目现有风格。
- 用户、项目级 `AGENTS.md` 或 `CLAUDE.md` 有更具体的语言要求时，遵循更具体的规则。

## 适用范围与优先级

- 本文件适用于整个仓库。
- 修改 `apps/api` 下文件时，必须同时遵守 `apps/api/AGENTS.md`。
- 修改 `apps/web` 下文件时，必须同时遵守 `apps/web/AGENTS.md`。
- 更深层目录中的规则可以补充本文件；规则冲突时，以距离目标文件更近的规则为准。
- 用户当前任务和更高优先级系统/开发者指令优先于本文件。

## 项目概览

FlowX 是一个 AI 研发流程编排 MVP，正在演进为端云协同 AI 产研平台，用于把需求、AI 头脑风暴、技术方案、执行、审查和人工确认串成可追踪的工作流。

- Monorepo：`pnpm` workspace。
- 后端：`apps/api`，NestJS + TypeScript + Prisma + SQLite。
- 前端：`apps/web`，React + Vite + Tailwind + Radix/shadcn 风格组件。
- 数据层：`prisma/schema.prisma` 和 `prisma/migrations`。
- 本地端侧包：`packages/flowx-local`（`@flowx-ai/local`，内置唯一的 FlowX MCP server）和 `packages/flowx-protocol`。
- AI 集成：`apps/api/src/ai` 中的 Codex、Cursor、Mock executor，以及本地 MCP/Edge Agent。

## 目录与边界

- `apps/api/src/workflow`：工作流阶段推进、人工确认和审查编排，高风险区域。
- `apps/api/src/requirements`：需求、ideation、设计生成和会话恢复，高风险区域。
- `apps/api/src/common`：共享类型、枚举、状态机和路由集成工具。
- `apps/api/src/briefings`：项目简报、事件聚合、AI 总结、定时生成和投递目标。
- `apps/api/src/daily-code-review`：独立的每日 Code Review 模块和 sandbox 数据源。
- `apps/api/src/schedule`：需求/项目排期与甘特图数据。
- `apps/api/src/auth`、`apps/api/src/ai`、`prisma/schema.prisma`：认证凭据、AI executor 和数据契约，高风险区域。
- `apps/web/src/api.ts`：前端 API 边界，高风险区域。
- `apps/web/src/pages`、`apps/web/src/components`：页面和业务组件。
- `apps/web/src/components/ui`：基础 UI 组件；优先复用，不重复实现。
- `packages/flowx-local`：本地 loopback daemon、CLI、IDE 启动、Skill/MCP 配置和本地回传。
- `packages/flowx-protocol`：端云共享协议类型、常量和 schema。
- `docs`：系统设计、架构、部署、运维和用户文档。
- `docs/user-manual.md`：用户手册源文件。
- `docs/local-agent-guide.md`：本地 Agent 用户指南源文件。
- `apps/web/public/user-manual.md`、`apps/web/public/local-agent-guide.md`：Web 内嵌手册镜像。
- `.flowx-data`：本地运行数据，通常不要提交或手动修改。每日 Code Review sandbox 位于 `.flowx-data/code-review/workspaces/{workspaceId}/repositories/{slug}-{id8}`，可用 `CODE_REVIEW_REPOS_ROOT` 覆盖根目录。

## 常用命令

在仓库根目录执行：

```bash
pnpm install
pnpm dev
pnpm dev:api
pnpm dev:web
pnpm build
pnpm test
pnpm check
pnpm prisma:generate
pnpm prisma:migrate
pnpm db:clean
pnpm db:backfill-admins
```

按子项目执行：

```bash
pnpm --filter flowx-api build
pnpm --filter flowx-api test
pnpm --filter flowx-web build
pnpm --filter flowx-web test
pnpm --filter @flowx-ai/local build
pnpm --filter @flowx-ai/local test
pnpm --filter @flowx-ai/protocol build
pnpm --filter @flowx-ai/protocol test
```

本地数据库初始化通常需要：

```bash
pnpm prisma:generate
pnpm --filter flowx-api exec prisma db push --schema ../../prisma/schema.prisma
```

## 开发规范

- 使用 TypeScript strict 配置，保持类型明确；不要用 `any` 绕过核心边界。
- 后端遵循 NestJS 模块组织：Controller 负责 HTTP 协调，Service 负责业务逻辑，DTO 放在对应模块的 `dto/` 下。
- 前端优先复用现有页面布局、业务组件、`components/ui` 和 `cn`；API 请求集中通过 `apps/web/src/api.ts`。
- API 返回、前端类型、页面调用方和测试必须保持一致；改 API 边界时同步检查全链路。
- Prisma schema、AI 输出 schema、prompt contract、解析器和测试保持单一事实来源；修改契约时一起更新消费者和 contract/spec。
- 状态流转通过现有状态机或编排服务表达，不在多个位置复制状态判断。
- 保持 diff 小而聚焦，不混入无关格式化、重命名或重构。
- 不手动编辑 `dist/`、生成的 Prisma client 或其他生成物。

## 架构、设计与功能一致性

- 新增或修改功能前，读取根目录 [ARCHITECTURE.md](ARCHITECTURE.md) 及适用的领域规范。涉及页面、布局或交互时，同时读取 [DESIGN.md](DESIGN.md) 及适用的页面模板和领域 UI 规范。涉及端侧工具和流程时，遵循 [FlowX Local 架构规范](packages/flowx-local/docs/architecture.md) 与 [工具交互规范](packages/flowx-local/docs/tool-design.md)。
- 先按业务对象识别公共能力和类型专属能力，公共能力默认覆盖该对象的全部适用类型。同步核对同一对象在列表、详情、新建、编辑、版本工作台、导入、专属 API 和本地工具等实际入口中的调用链。各入口根据职责记录 `需要适配`、`复用现有能力` 或 `不适用` 及依据。
- 公共能力的领域校验、数据写入、状态转换和副作用复用共享 Service，公共字段和交互复用共享业务组件。新增字段时必须检查详情展示、完整编辑和相关创建/快速操作是否支持。涉及工作项时遵循 [WorkItem 领域规范](docs/architecture/domains/work-item.md) 与 [工作项 UI 规范](apps/web/docs/domain-patterns/work-item.md)。
- 业务能力发生变化时更新所属领域规范及能力矩阵。页面结构发生变化时更新相应页面模板或领域 UI 规范。已有实现存在分叉时，在当前改动覆盖的公共能力范围内收敛，分期迁移明确现有差异及未完成范围。
- 交付时验证公共能力在全部适用类型和受影响入口中的契约与行为一致性。页面变更同时检查同类页面的信息结构、公共字段位置、交互、状态反馈与响应式布局。结论记录在方案或交付说明中。

## AI 功能开发与本地工具适配

- 每次新增或修改功能，编码前必须评估 Web、API、`flowx-local`、MCP、CLI、Skill/Adapter 和 `@flowx-ai/protocol` 的影响。不能仅因需求来自 Web 页面就跳过本地消费者；具体评估方法见 `docs/architecture/ai-maintainability.md`。
- 在当前方案或交付说明中记录本地适配结论：`需要适配`、`复用现有能力` 或 `不适用`，列出受影响入口及依据。需要适配的能力应在同一变更中交付；分期时明确未支持范围、兼容行为和后续工作，不得宣称全链路完成。
- 需求、上下文、阶段状态、领取/回传、Artifact/Evidence、权限和执行控制变化，必须检查本地调用链。纯视觉、布局或仅供网页操作的能力可以不新增 MCP tool，但仍须确认既有本地流程不受影响。
- 本地 Agent 需要使用的能力应通过受支持的 API 和 MCP/CLI/Adapter 暴露；不能要求 Agent 直接操作数据库、解析网页 DOM 或依赖人工复制页面内容完成核心流程。
- 本地操作所需关联对象（例如项目、版本、成员或标签）必须有实际可用的发现、搜索或上下文读取路径。检查工具 schema 接收参数、真实 ID 定位、API 透传及响应消费，验证 Agent 能完成符合用户意图的完整操作。
- MCP/CLI/Adapter 保持薄桥接，复用 API 的业务服务、权限和状态机，不在本地复制业务规则。新增工具前优先复用现有工具；FlowX MCP 统一维护在 `packages/flowx-local/src/mcp.ts`。
- 修改字段、枚举、默认值、必填性或错误语义时，同步检查 API DTO、共享协议、MCP 输入 schema、请求映射、返回解析、Skill 模板和 Web 消费者；既要确认 schema 可接收，也要确认字段实际透传到 API、结果可被消费。
- 服务端与本地 npm 包可能分别升级。契约优先向后兼容；破坏性变更必须说明旧客户端行为、版本/能力识别、升级或迁移路径，不允许静默丢字段、误推进状态或绕过权限及人工确认。
- 验证覆盖真实工具入口到 API 契约的请求和响应，以及受影响的权限、失败和重试路径。新增或修改 MCP tool 时检查工具发现、schema 与调用；协议变更同时验证消费者，不能仅凭类型检查或 Web 测试宣称本地适配完成。
- 工具描述、发布的 Skill 模板、安装/升级说明和本地 Agent 手册必须与实际能力一致；交付说明列出适配结论、兼容策略、验证结果及未完成项。

## 工作流程与安全边界

- 开始前运行 `git status --short`，识别并保留用户已有修改。
- 修改子项目文件前，先读取对应子项目的 `AGENTS.md`、相关实现、测试和 README/专题文档。
- 高风险区域先补充或更新测试，再修改实现；至少覆盖状态转换、API 契约、权限、凭据和失败路径。
- 不回滚、覆盖、格式化或删除与当前任务无关的用户修改。
- 不提交密钥、token、个人登录态、本地数据库、`.flowx-data` 或其他运行时数据。
- 不执行 `git reset --hard`、`git checkout --` 或宽范围删除；除非用户明确要求且目标已确认。
- 错误信息应便于 UI 和运维定位，但不得泄露 token、密钥、完整凭据或个人登录态。
- 变更应聚焦一个子系统；若跨越 API、Web、packages、Prisma 或文档边界，必须同步检查所有消费者。

## 文档与使用手册同步

- 每次 Git 提交都必须同步更新根目录 `CHANGELOG.md`，在对应的未发布或版本条目中记录本次提交的用户可见变化、修复或维护动作。
- 任何用户可见的功能、页面交互、API、CLI 命令、配置键、环境变量、安装方式、部署行为或工作流状态变更，都要在同一变更中检查并更新对应文档。
- 面向终端用户的变更至少检查 `README.md`、`docs/user-manual.md` 和相关专题文档；平台内展示的手册还要同步 `apps/web/public` 对应镜像。
- 修改 API、数据模型、AI 输出、协议或架构时，同步检查 `docs/system-design.md`、`docs/architecture`、接口/专题说明和相关 spec/contract。
- 修改 Docker、部署或环境变量时，同步更新 `README.md`、`docs/docker-deployment.md` 或对应运维文档。
- `docs/user-manual.md` 和 `docs/local-agent-guide.md` 是源文件；交付前校验其与 `apps/web/public` 对应文件一致：

```bash
cmp -s docs/user-manual.md apps/web/public/user-manual.md
cmp -s docs/local-agent-guide.md apps/web/public/local-agent-guide.md
```

- 历史性的 `docs/superpowers/plans` 和 `docs/superpowers/specs` 默认不回写；只有当前任务改变设计基线或计划状态时才更新。

## 测试与交付

根据改动范围执行：

- 全仓代码改动：`pnpm check`。
- API 改动：`pnpm --filter flowx-api test`；修改 `prisma/schema.prisma` 时先运行 `pnpm prisma:generate`，必要时更新 migration。
- Web API 边界、页面数据加载、路由、认证或关键交互改动：`pnpm --filter flowx-web test`，必要时运行 Web build 和浏览器检查。
- `packages/flowx-local` 或 `packages/flowx-protocol` 改动：运行对应 package 的 test；修改构建入口、依赖或协议时运行对应 build。
- 工作流、状态机、需求 ideation、认证凭据、AI executor、简报、每日 Code Review、投递、排期或 API 边界改动：优先更新相关测试，再运行受影响子项目测试。
- 纯文档或规则改动：至少运行 `git diff --check`；若涉及手册镜像，运行上面的 `cmp` 命令。
- 无法运行必要检查时，在交付说明中写明原因和剩余风险。

交付前确认：

1. 变更范围和用户已有修改均已核对。
2. 用户可见行为对应的 README、专题文档和使用手册已同步。
3. 必要测试、构建和文档一致性检查已完成，或已明确记录未执行项。
4. 已记录本地工具适配结论；需要适配的 MCP/CLI/Skill/协议及兼容、验证和文档已同步，未支持范围已明确。

# FlowX Local 架构规范

本文是 [ARCHITECTURE.md](../../../ARCHITECTURE.md) 在本地 Agent 侧的细化。MCP、CLI、Skill 和 Adapter 的交互遵循 [端侧工具交互规范](tool-design.md)，业务对象与公共能力遵循相应 [领域规范](../../../docs/architecture/domains/README.md)。

## 分层与职责

```mermaid
flowchart TD
    Agent["IDE / AI Agent"] --> MCP["FlowX MCP"]
    User["用户 / Web"] --> CLI["CLI / loopback daemon"]
    Skill["FlowX Skill"] --> MCP
    CLI --> Adapter["ToolAdapter / 本地执行环境"]
    MCP --> Client["API 客户端 / 会话与身份"]
    CLI --> Client
    Adapter --> Client
    Client --> API["FlowX API / 领域服务"]
    Protocol["@flowx-ai/protocol"] -. "共享契约" .-> Client
    Protocol -. "共享契约" .-> API
```

| 边界 | 职责及现有实现 |
| --- | --- |
| MCP | `src/mcp.ts`，工具发现、输入校验、请求映射、结果与错误反馈 |
| CLI | `src/index.ts`、`src/bootstrap.ts`、`src/cli.ts`，登录、安装、更新、诊断及本地操作 |
| loopback 服务 | `src/server.ts`，Web 与本地设备的业务交接及健康检查 |
| Adapter 与设备 | `src/adapters/`、`src/launch.ts`、`src/repo-map.ts`、`src/device.ts`，本地仓库、IDE、设计或测试工具适配 |
| 上下文与执行回传 | `src/workflow-binding.ts`、`src/edge-client.ts`、`src/outbox.ts`，会话绑定、可靠同步、执行证据与完成结果 |
| Skill | `templates/`，指导 Agent 使用已支持的工具、上下文、业务门禁与回传流程 |
| 共享协议 | `packages/flowx-protocol`，跨端数据类型、运行时校验、常量和错误契约 |
| 领域权威 | `apps/api` 的领域 Service，负责业务状态、权限、校验、事务、通知、确认和执行控制 |

端侧通过 API 完成业务查询和操作，保留必要的设备、仓库、执行会话和本地运行数据。服务端负责权威的业务状态及权限校验。Skill 和 Adapter 可组织调用顺序或本地操作，公共业务能力通过统一的 API 和 MCP 工具复用。

## 跨端能力一致性

新增或变更业务功能时，从对应领域的能力矩阵出发，沿完整链路核对业务信息及操作。

`领域模型 / Service → API DTO 和响应 → 共享协议 → MCP / CLI / Adapter → Skill 及 Agent`

- 同一业务能力保持一致的字段含义、标识、默认值、空值、清空、状态转换、权限、错误及副作用。在多个接入工具中需要同一操作时复用既有 API 和本地请求映射。
- 一个业务对象有多个类型时，通用 MCP 工具默认覆盖全部适用类型。类型专属字段、操作或阶段由领域契约决定，名称、描述和 schema 明确适用边界。
- Agent 执行核心任务需要能够发现目标对象、读取必要上下文、调用操作、获得明确返回结果及处理失败。新增写入关联 ID 时同时检查是否存在受权限保护的查询或解析工具，支持按用户提供的信息定位对象。
- 字段变化同时检查类型、运行时校验、输入 schema、序列化、请求路径/方法、服务端处理、响应结构及使用方。系统标识使用真实 ID，可读取的展示名称用于和用户确认目标。
- 入口按职责提供能力。MCP 主要服务 Agent 业务操作，CLI 主要服务本地安装、状态诊断、启动和运维，loopback 服务负责本地交接。是否增加各入口的能力取决于实际使用场景。

业务能力评估和适配结论遵循 [本地工具适配规范](../../../docs/architecture/ai-maintainability.md#功能开发与本地工具适配)。适用时同步交付 MCP、CLI、Skill/Adapter、API、Web、协议和文档变更，并验证完整调用链路。

## 身份、会话和可靠执行

- 统一复用设备身份、认证凭据和工作流绑定。已绑定工作项、工作流、执行项或会话时，沿其真实归属调用。
- 通过服务端领取、确认、取消与回执契约推进状态。执行完成提交真实证据，检查点、IDE 启动和计划生成仅表达对应运行事实。
- 与服务端交互沿用现有幂等机制、并发检查和 Outbox 可靠回传。网络失败、重复提交和迟到结果按所属契约处理，保持已经确认的业务结果。服务端以 `WORKFLOW_RUN_NOT_FOUND` 或 `EXECUTION_SESSION_NOT_FOUND` 表明目标已不存在时，Outbox 丢弃对应事件。
- loopback 服务只监听本机，凭据留在既有受保护存储中。日志、工具反馈、Outbox 和项目文件避免泄露凭据。

执行协议和具体运维细节见 [端云协同目标架构](../../../docs/architecture/edge-cloud-ai-rd-platform.md) 与 [Edge Agent 运维说明](../../../docs/edge-agent-operations.md)。

## 契约兼容与发布

`@flowx-ai/local`、`@flowx-ai/protocol`、服务端及 IDE 中已加载的 Skill/MCP 可以处于不同版本。公共字段优先增量扩展，旧请求省略字段应遵循原契约。新增能力需要实际 API 支持及兼容的工具 schema、参数映射和说明。

- 对服务端不支持、权限不足、资源不存在和网络失败分别处理。能力判断使用既有明确错误或版本契约，已经写入的结果未能确认时保留业务 ID 并查询确认。
- 修改发布的工具契约时，同步检查安装、升级与 IDE MCP 重新加载。升级沿用现有版本选择、独立安装目录、并发更新及用户配置保留机制。
- 兼容策略和实际发布状态依据构建、npm 包版本及工具加载结果记录。

## 验收

按实际影响范围运行以下检查，结合 API 领域与契约测试验证。

| 范围 | 验证内容 |
| --- | --- |
| MCP | 真实工具发现、schema 接收、调用、请求透传、响应消费和失败结果 |
| CLI / loopback / Adapter | 参数与配置、返回状态、相关本地运行和启动路径 |
| Skill | 模板的工具名、参数、调用顺序与现有服务端门禁一致，发布包实际包含对应模板 |
| 共享契约 | 协议及各受影响消费者的测试，确认旧客户端与新版服务端的兼容行为 |
| 执行与同步 | 权限、会话归属、幂等、失败重试、迟到结果和证据绑定 |

运行命令及交付要求见 [Local Agent Guide](../AGENTS.md) 和 [AI 可维护性规范](../../../docs/architecture/ai-maintainability.md)。领域新增公共能力时，下游工具未受影响也须有适配依据，已支持的实际入口应纳入回归。

---
name: FlowX Control Room
description: 面向 AI 研发流程的克制型工作台，使用中性画布、黑色主操作、深色导航和语义化状态色来支持高密度扫描与安全操作。
colors:
  primary: "hsl(0 0% 7%)"
  background: "hsl(220 20% 97%)"
  foreground: "hsl(222 47% 11%)"
  navigation: "hsl(222 47% 11%)"
  success: "hsl(158 64% 38%)"
  warning: "hsl(31 92% 45%)"
  danger: "hsl(0 72% 51%)"
typography:
  body:
    fontFamily: "Inter, system-ui, PingFang SC, Microsoft YaHei, sans-serif"
    fontSize: "14px"
spacing:
  unit: "4px"
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
  card:
    borderRadius: "{rounded.md}"
    shadow: "none"
  list-page:
    structure: "Text-only PageHeader + optional Metrics + card surface containing SectionHeader, ListToolbar, RecordList, and Pagination"
  workflow-page:
    structure: "DetailHeader + ActionBar + StageRail + current-stage workspace"
  domain-navigation:
    structure: "Primary sidebar group + child routes for three or more stable workspaces"
---

## 设计定位

FlowX 使用 `Control Room` 设计语言。它服务于反复扫描、比较、确认和追踪的研发管理操作，不使用营销式构图、渐变背景或装饰性浮卡。它同时是研发流程控制平面，界面应帮助用户定位待处理事项、理解当前状态、完成下一步决策，并追溯上下文和证据。

本文是全仓库产品交互和 UI 设计规范入口。业务能力及字段语义遵循 [ARCHITECTURE.md](ARCHITECTURE.md) 和对应领域规范，Web 页面与端侧工具根据本文件及下级规范实现。

## 规范层级

| 文档 | 负责内容 |
| --- | --- |
| [DESIGN.md](DESIGN.md) | 全局设计原则、同类页面和同一业务对象的一致性 |
| [Web 设计系统](apps/web/docs/design-system.md) | 设计令牌、排版、间距、通用组件和实现基线 |
| [Web 页面模板与交互规范](apps/web/docs/page-patterns.md) | 列表、详情、新建编辑、工作流和设置等页面结构 |
| [工作项 UI 规范](apps/web/docs/domain-patterns/work-item.md) | 工作项字段分组、组件复用与跨入口交互 |
| [FlowX Local 工具交互规范](packages/flowx-local/docs/tool-design.md) | MCP 工具设计、CLI、Skill/Adapter、对象发现、端侧交互和结果反馈 |

后续领域 UI 规范统一放在 `apps/web/docs/domain-patterns/`。各领域规范引用通用页面模板和设计令牌，并定义本领域信息结构、同类页面的共享模块、交互及专属区域。

## 业务领域一致性

- 同一个业务对象从不同菜单或关联入口访问时，遵循同一套字段含义、中文名称、分组、展示顺序和编辑方式。
- 需求、问题和缺陷等有共同业务根的类型，采用共同的详情壳层、公共属性区域和公共表单。类型差异放在规范约定的专属内容和操作区域。
- 完整详情与完整编辑涵盖领域规范中适用的公共能力。列表、快速新建和行内编辑按既定任务选择必要字段，完整信息通过详情入口访问。
- 公共业务字段和交互通过共享业务组件实现。新增字段时同时检查详情展示、完整编辑、创建以及适用的列表和快速操作。
- 同一业务对象的 Web 和本地工具使用一致的字段、标识、业务动作与结果语义。端侧按实际使用场景提供可以发现、调用并验证结果的工具。
- 新建页面或调整布局前选择适用的页面模板和领域规范。需要一种新的页面模式时先扩展通用规范，确有业务差异时在领域规范内明确特殊区域、原因与适用范围。

## 视觉语言

采用中性画布、轻边框、有限状态色和较高信息密度。深色侧栏表达导航边界，黑色承担亮色主题主操作；暗色主题将主操作反相为白色。主色、状态色和间距优先使用 `apps/web/src/globals.css` 与 `apps/web/src/design-tokens.ts` 中的语义 token。页面容器最大宽度为 1440px，桌面内边距 32px，移动端 16px。

列表中的状态、优先级和严重级别通过统一语义徽标表达，颜色服务于快速扫描，中文文案负责完整理解。具体映射与组件用法见 [Web 设计系统](apps/web/docs/design-system.md#列表语义徽标)。

## 页面布局

列表页统一使用无装饰图标的 `PageHeader`；可选指标之后，将 `SectionHeader + ListToolbar + RecordList + Pagination` 放入一个 `bg-card` 白色工作区。详情页突出当前任务和主操作，长流程使用阶段导航与渐进式展开，避免把所有阶段堆在同一长页面。

一个一级业务域存在三个及以上稳定工作区时，使用侧栏二级菜单和独立 URL；内容区 Tabs 只用于同一对象内的轻量视图切换。父菜单只表达分组上下文，块状选中态只落在当前二级菜单，避免父子两层同时高亮。

## 组件复用

优先复用 `components/ui/*` 和现有业务组合组件。`Button`、`Input`、`Select`、`Textarea` 保持约 40px 控件高度；图标按钮需要 `aria-label` 或 tooltip。新增列表或工作流能力应优先沉淀为 `Pagination`、`ListQueryState`、`WorkflowActionBar`、`WorkflowStageRail` 等组合能力，不在页面内复制状态判断和布局。

## 交互

搜索、筛选、排序和分页进入 URL；个人默认偏好进入按用户和组织隔离的 `localStorage`，包括表格列表的列宽和列显示。表格列表的「列设置」放在页面或工作区标题操作区，紧挨创建或主操作左侧。每个工作流状态只有一个明确的主动作，运行、失败、待确认和人工审查必须提供不同的反馈和恢复路径。

## 可访问性

按钮和状态必须有语义名称，键盘可以访问阶段导航和分页，焦点状态清晰，颜色不能作为状态的唯一表达。点击目标至少 40px；加载、错误、空数据和权限状态都必须有可读文本，默认目标为 WCAG 2.2 AA。

## 设计验收

当前证据覆盖 Web desktop 和 responsive Web。窄屏导航可保持单行横向滚动，但复杂表格和 Diff 必须采用适合窄屏的分层视图，不能只压缩桌面布局。

新增或修改页面时，检查以下内容，并将相关入口纳入验证。

- 同类页面是否使用同一模板，公共信息位置、字段顺序与交互是否一致。
- 同一公共能力在各适用类型及入口中是否通过共享组件展示、回填和保存。
- 加载、空数据、无匹配、错误、权限不足、保存和后台刷新是否保持统一语义。
- 1440px、1024px、390px 下的标题、操作、字段和布局是否合理。

本地工具及 Skill/Adapter 的变更同时检查任务识别、对象定位、工具发现、参数和真实结果反馈，详见 [端侧工具交互验收](packages/flowx-local/docs/tool-design.md#工具交互验收)。

设计规范描述统一的目标体验。既有页面存在差异时，在对应领域规范记录现状，相关公共能力改造时补齐。任何保留的特殊交互都需有具体业务依据。

## 参考文档

- 产品与交互方案：[docs/product-ux-review.md](docs/product-ux-review.md)
- 详细设计系统审计：[design-system-audit/00-executive-summary.md](design-system-audit/00-executive-summary.md)

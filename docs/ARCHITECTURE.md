# PageEase 系统架构

- **状态：** 草案（MVP 1.0）
- **适用范围：** Chrome、Microsoft Edge 的 Manifest V3 扩展
- **依据：** [`PRD.md`](PRD.md) 与 `PRD-TEST.MD` 中的技术设计草案

> 本文描述拟采用的架构，不代表仓库中已有对应实现。具体 API 与 WXT 配置应在实现时按所用版本的官方文档验证。

## 1. 架构目标

- 将 Popup、Options、后台协调、页面运行时和核心规则逻辑分离。
- 让规则匹配、校验和计划生成等核心逻辑不依赖浏览器 API，便于单元测试。
- 规则采用声明式数据格式，运行时校验并可版本化。
- 用户设置与用户规则默认保存在本地。
- 默认不执行远程代码；Content Script 不接收任意代码字符串。
- 单条规则或单个动作失败时，其他规则仍可继续处理。
- 自动修复采取保守策略；手动修复可预览、可撤销。

## 2. 技术基线

以下选型来自当前技术草案，属于项目的拟定基线；依赖的具体版本尚未确定。

| 领域           | 基线                                       |
| -------------- | ------------------------------------------ |
| 扩展框架       | WXT                                        |
| 浏览器扩展规范 | Manifest V3                                |
| 语言           | TypeScript strict                          |
| UI             | Vue 3                                      |
| 样式           | Tailwind CSS                               |
| 构建           | Vite，由 WXT 管理                          |
| 运行时校验     | Zod；必要时从同一 schema 生成 JSON Schema  |
| 本地存储       | `chrome.storage.local`，经 Repository 封装 |
| 单元测试       | Vitest                                     |
| 端到端测试     | Playwright                                 |
| Lint / 格式化  | ESLint + Prettier                          |
| 包管理器       | pnpm                                       |

规则类型和运行时校验应尽量由同一个 schema 来源维护，避免 TypeScript 类型、验证逻辑和 JSON Schema 相互漂移。

## 3. 系统上下文与组件

### 3.1 上下文图

```mermaid
flowchart LR
    User[用户]
    Popup[Popup UI]
    Options[Options UI]
    Background[Background Service Worker]
    Content[Content Script / 页面运行时]
    Core[纯 TypeScript Core]
    Storage[(chrome.storage.local)]
    Page[当前网页 DOM]
    Rules[内置声明式规则]

    User --> Popup
    User --> Options
    Popup -->|类型化消息| Background
    Options -->|类型化消息| Background
    Background -->|权限检查、标签页协调| Content
    Content -->|匹配与执行调用| Core
    Content -->|限定范围的页面操作| Page
    Background --> Storage
    Options -->|经 Background / Repository| Storage
    Content --> Storage
    Core --> Rules
```

图中代表逻辑职责与通信关系，不规定最终文件或部署目录。

### 3.2 Popup

- 展示当前站点域名、站点启停状态和规则执行摘要。
- 提供快捷功能开关和手动元素选择入口。
- 通过类型化消息请求 Background 完成扩展级协调。
- 不直接操作页面 DOM，不将持久化逻辑散布在 UI 组件中。
- 对权限不足、不可注入页面、成功、跳过和失败状态提供明确反馈。

### 3.3 Options

- 管理用户规则和扩展设置。
- 提供规则搜索、筛选、启停、编辑和删除。
- P1 范围内提供 JSON 导入/导出。
- 展示隐私说明和版本信息。
- 通过 Repository 或明确的消息服务访问持久化能力，不直接依赖页面运行时。

### 3.4 Background Service Worker

- 接收并验证 Popup、Options 发来的消息。
- 查询活动标签页，检查当前页面是否可访问或可注入。
- 检查并请求必要的主机权限。
- 将页面操作协调到对应标签页的 Content Script。
- 管理扩展级设置访问和后续的规则更新检查。
- 返回每种请求对应的成功或错误响应。
- **不直接操作网页 DOM。**

Background Service Worker 可能按浏览器生命周期被暂停或重启。不得把必须跨重启保留的数据只放在其内存中；需要持久化的数据写入本地存储。

### 3.5 Content Script 与页面运行时

- 在允许访问的普通网页中初始化 PageEase Runtime。
- 接收经过运行时校验的规则和控制消息。
- 运行规则匹配和动作执行流程。
- 执行 DOM、CSS 和页面交互修复。
- 管理手动元素选择器、动态 DOM 观察和当前页面撤销记录。
- 与 Popup、Options 隔离；不负责显示扩展页面 UI。
- 在页面卸载、站点暂停或选择器退出时清理监听器、Observer 和临时节点。

所有页面 DOM 操作只发生在 Content Script 所属的页面上下文中。

### 3.6 Core

Core 是不依赖 Chrome API、Vue 或持久化实现的纯 TypeScript 模块，负责：

- 规则 schema 与纯数据校验逻辑。
- Host 和 Path 匹配。
- 规则优先级及冲突处理。
- 执行计划生成。
- 选择器生成与风险判断中的纯逻辑部分。
- 可复用的领域类型和常量。

DOM 执行器依赖页面上下文，属于页面运行时适配层，不应混入无浏览器依赖的核心匹配模块。

## 4. 依赖方向与逻辑边界

建议维持以下依赖方向：

```text
UI (Popup / Options)
        |
        v
Extension Services / Message Clients
        |
        v
Platform Adapters (browser APIs, storage)

Content Script -> Core + Page Runtime Adapters -> Current DOM
Background     -> Core types + Platform Adapters
Core           -> 不依赖 UI、浏览器 API 或 Storage
```

约束：

- Vue 组件不直接访问 `chrome.storage` 或页面 DOM。
- Background 不导入页面 DOM 执行器。
- Core 不导入 `chrome.*` API。
- 页面执行器不依赖 Popup 生命周期。
- 消息协议、存储 schema 和规则 schema 都需要运行时校验边界。

## 5. 建议工程组织

初期应优先采用一个可运行的 pnpm package，同时保持逻辑模块边界；不为目录形式过早拆成多个 workspace package。若依赖关系和团队规模确有需要，再拆分包。

```text
.
├── entrypoints/
│   ├── background.ts
│   ├── content.ts
│   ├── popup/
│   └── options/
├── src/
│   ├── core/
│   │   ├── domain/
│   │   ├── matcher/
│   │   ├── planner/
│   │   └── selectors/
│   ├── rules/
│   │   ├── schema/
│   │   └── registry/
│   ├── runtime/
│   │   ├── executors/
│   │   ├── picker/
│   │   └── undo/
│   ├── platform/
│   │   ├── browser/
│   │   └── storage/
│   └── shared/
│       ├── messages/
│       ├── types/
│       └── constants/
├── rules/
├── tests/
│   ├── fixtures/
│   ├── unit/
│   └── e2e/
├── docs/
└── wxt.config.ts
```

这是职责边界示例，不要求首个提交一次性创建所有目录或模块。

## 6. 关键运行流程

### 6.1 页面初始化与规则执行

1. Content Script 检查页面是否处于支持范围。
2. 读取全局设置、当前站点偏好和可用规则。
3. 若全局或站点修复已暂停，则不执行规则。
4. 对规则数据进行运行时校验；无效规则拒绝执行并产生本地诊断结果。
5. 按当前 URL 匹配 Host 和 Path。
6. 检查功能开关、规则优先级、风险级别和保护条件。
7. 生成有界执行计划。
8. 逐条执行动作；一个动作失败不得中止其他无关规则。
9. 生成 `applied`、`skipped` 或 `failed` 结果，供 UI 显示或在本地诊断中查看。
10. 为可撤销动作保留当前页面内存中的撤销操作。

匹配语义、动作字段和风险策略由规则规范定义。

### 6.2 Popup 操作与站点开关

1. Popup 请求当前标签页状态。
2. Background 查询活动标签页，并识别 URL、站点和页面是否可注入。
3. Background 检查所需权限；缺少权限时返回可解释状态，不伪报操作成功。
4. 用户改变站点或功能开关后，Background 持久化偏好并通知对应 Content Script。
5. Content Script 停止、启动或重新应用相应功能，并返回处理结果。
6. Popup 展示服务端（扩展内部）返回的实际状态和操作结果。

Popup 关闭不得导致已经发出的扩展级操作只完成一半，或让操作依赖 Popup 的内存状态。

### 6.3 手动元素选择

建议的页面运行时状态：

```text
idle
  -> selecting
  -> preview
  -> applied
  -> saved

selecting --Escape / cancel--> idle
preview   --cancel-----------> selecting
```

流程要求：

- Background 将启动请求发给当前标签页的 Content Script。
- Picker 在页面中创建独立高亮层，监听必要的 pointer、click 和 keyboard 事件。
- 使用事件路径识别候选元素；候选信息仅用于本地预览。
- 用户选择后，展示目标信息、匹配数量及风险提示。
- “仅隐藏一次”只修改当前页面运行时；“保存规则”还需要生成并校验规则，然后经 Repository 持久化。
- 操作结束或取消时移除高亮层和事件监听器。
- 不能选择扩展自身 UI；危险目标或过宽选择器应阻止保存或要求用户缩小范围。

选择器生成策略和保护目标的细节在规则规范中维护。

### 6.4 撤销

- 每项可撤销页面修改在执行时记录其必要的原始状态和恢复操作。
- 撤销回调只保存在当前标签页运行时内存，不写入 Storage。
- 刷新或页面卸载后，内存撤销记录自然失效；持久化规则会在页面初始化时重新评估和执行。
- 撤销某项动作失败时，应报告失败，不得误报成功。
- 暂停或关闭站点修复时，尽可能停止观察并撤销当前运行时中仍可恢复的修改。

## 7. 消息协议

### 7.1 设计原则

- 所有消息使用包含 `type` 的判别联合类型。
- 对消息类型和参数做运行时校验，不能只依赖 TypeScript 静态类型。
- 每种请求都有明确响应，包括成功数据或稳定错误码。
- 不向 Content Script 传递任意代码字符串。
- 消息响应不应包含页面正文、DOM 快照、剪贴板内容或其他不必要的敏感数据。
- 对无活动标签页、权限不足、无法连接 Content Script 和页面不支持等情况返回可识别错误。

### 7.2 初始消息集合

以下名称来自当前技术草案，作为协议设计起点：

| 消息                   | 用途                         | 典型方向                     |
| ---------------------- | ---------------------------- | ---------------------------- |
| `GET_TAB_STATUS`       | 获取活动标签页和当前站点状态 | Popup → Background           |
| `SET_SITE_ENABLED`     | 更新当前站点启停状态         | Popup → Background → Content |
| `SET_FEATURE_ENABLED`  | 更新站点级功能开关           | Popup → Background → Content |
| `START_ELEMENT_PICKER` | 启动当前页面元素选择器       | Popup → Background → Content |
| `STOP_ELEMENT_PICKER`  | 停止当前页面元素选择器       | Popup → Background → Content |
| `UNDO_LAST_ACTION`     | 撤销当前页面最近一次操作     | Popup → Background → Content |
| `GET_RULE_SUMMARY`     | 获取当前页面规则执行摘要     | Popup → Background / Content |

最终实现应将 `feature` 等字段限制为已定义的字面量联合，而不是接受任意字符串。

### 7.3 响应形状

建议响应使用明确的成功/失败联合：

```ts
type MessageResponse<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
      };
    };
```

稳定错误码便于 UI 映射本地化文案；错误消息不得包含敏感页面内容。

## 8. 本地存储

### 8.1 数据归属

浏览器持久化通过 `chrome.storage.local` 适配器和 Repository 访问。UI 组件不得直接调用浏览器 Storage API。

| 存储项                 | 内容                                                     | 说明                                                                                            |
| ---------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `settings`             | 全局启用、自动模式、自动修复、手动规则、日志、语言等设置 | 缺失或损坏时使用已定义默认值；含 `autoModeEnabled`                                              |
| `sitePreferences`      | 按 hostname 保存的站点启停及功能开关                     | hostname 需规范化；不同站点配置隔离；`configured` 由存储存在性派生，不落盘                      |
| `userRules`            | 以规则 `id` 为键存放的用户创建或导入的 `UserRuleRecord`  | 每次读取校验，单条无效记录隔离并报告，不在读取时静默删除                                        |
| `ruleOverrides`        | 内置规则 `id` 到启用状态的本地覆盖映射                   | 与规则自身 `enabledByDefault` 分开管理；缺失时回退默认值                                        |
| `executionLogs`        | 可选的本地执行日志（最多 100 条）                        | 只含时间戳、host、规则/动作 ID、状态与稳定错误码；可关闭和清除                                  |
| `storageSchemaVersion` | 本地数据 schema 版本（当前为 `3`）                       | 显式迁移；旧版本自动补齐 `autoModeEnabled: false`、`executionLogsEnabled: false` 并保留规则数据 |

建议的数据类型：

```ts
interface PageEaseSettings {
  enabled: boolean;
  autoModeEnabled: boolean;
  autoRepairEnabled: boolean;
  manualRulesEnabled: boolean;
  executionLogsEnabled: boolean;
  language: "en" | "zh-CN" | "system";
}

interface SitePreferences {
  hostname: string;
  enabled: boolean;
  configured: boolean; // derived from storage presence, not persisted
  features: {
    restoreSelection: boolean;
    restoreCopy: boolean;
    restoreContextMenu: boolean;
    cleanupOverlays: boolean;
  };
}

interface UserRuleRecord {
  id: string;
  rule: SiteRule;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}
```

`SiteRule` 的具体 schema 由规则规范定义，存储层不应另行维护一套不一致的规则类型。

### 8.2 Repository 接口职责

至少提供以下逻辑操作：

- `getSettings`、`updateSettings`
- `getSitePreferences`、`updateSitePreferences`
- `getUserRules`、`createUserRule`、`updateUserRule`、`setUserRuleEnabled`、`deleteUserRule`、`upsertUserRules`（导入写入，保留已有记录的启用状态和创建时间）
- `getRuleOverrides`、`setRuleOverride`、`clearRuleOverride`、`resetRuleOverrides`
- `getExecutionLogs`、`appendExecutionLogs`、`clearExecutionLogs`
- `clearAllData`

Repository 负责默认值、读写错误处理、数据校验和版本迁移。UI 不直接依赖底层存储键名。

### 8.3 一致性与恢复

- 读写失败必须可观察并返回错误状态，不能静默显示成功。
- 部分损坏的数据按记录隔离处理，不得导致所有无关设置或规则不可用。
- 清除数据前，应明确覆盖范围；成功后回到产品默认设置。
- schema 变更需递增版本并提供显式迁移或安全回退路径。
- 内存撤销回调不属于持久化数据。

## 9. 权限与注入边界

- 只声明实现功能所需的扩展权限。
- 当前页用户主动操作优先评估 `activeTab`。
- 自动跨页面运行若需主机访问权限，评估 `optional_host_permissions`，并在用户启用对应能力时说明和请求。
- 不默认申请 `<all_urls>`，除非后续产品决策与商店审核证明必要且用户得到充分说明。
- 不申请 cookies、history、webRequest 等无关权限。
- 对 `chrome://`、扩展商店及扩展自身页面不执行注入。
- 权限拒绝或页面不可注入时，显示受限状态，不应伪装成规则失败或成功。
- 具体 Manifest 字段和 WXT 配置须在实现时结合目标浏览器版本验证。

## 10. 页面规则执行与资源管理

### 10.1 DOM 修改

- 默认优先隐藏而不是删除元素。
- 隐藏操作应保留足以恢复的原始状态，不覆盖网站原有样式。
- 直接删除 DOM 只允许明确安全的网站规则使用。
- 避免全局选择器或全局 CSS 改写。
- 所有目标必须通过保护条件和匹配数量限制。

### 10.2 动态 DOM

只有存在需要处理动态内容的规则时，才创建 `MutationObserver`。实现应：

- 观察最小必要范围。
- 对新节点处理做节流或批处理。
- 避免 PageEase 自身的 DOM 修改造成观察循环。
- 设置扫描次数或时间预算。
- 在页面卸载、站点暂停或不再有动态规则时断开 Observer。

### 10.3 交互恢复边界

- **文本选择：** 优先针对已知受限容器恢复 `user-select`；保护表单控件、可编辑区域和编辑器，并在撤销时恢复原始 inline style。
- **复制：** 不全局吞掉所有 `copy` 事件；仅对明确的站点限制采用专属修复；不读取、记录或修改剪贴板内容。
- **右键：** 不默认阻止所有网站监听器；仅在用户明确启用或规则命中时处理；保护输入、编辑器和原生控件。
- **滚动：** 不无条件清除 `body` 的 `overflow`；先判断锁定状态并保存原始值；弹窗仍可见时不直接移除滚动锁。

## 11. 安全与隐私边界

### 11.1 信任边界

| 输入或组件             | 信任级别                             | 必需处理                                             |
| ---------------------- | ------------------------------------ | ---------------------------------------------------- |
| 内置规则               | 项目维护内容，但仍可能因版本变化失效 | Schema 校验、匹配范围和保护条件检查                  |
| 用户导入规则           | 不可信输入                           | 运行时校验、动作白名单、风险检查和匹配范围限制       |
| 当前网页 DOM           | 不可信且可动态变化                   | 仅在 Content Script 中按限定规则操作；隔离选择器错误 |
| Popup/Options 消息     | 扩展内部输入，但参数仍需验证         | 校验消息类型和字段，拒绝未知消息                     |
| 公开规则文件           | 外部数据，不是可执行代码             | HTTPS、版本校验、schema 校验；绝不执行其中的脚本     |
| 用户输入的选择器或设置 | 不可信输入                           | 使用受限规则，不拼接任意代码或任意正则               |

### 11.2 禁止事项

- 不使用 `eval`、`new Function` 或等价动态执行。
- 不下载或执行远程 JavaScript。
- 不将任意代码字符串发给 Content Script。
- 不读取或记录剪贴板内容。
- 不上传页面正文、DOM、截图、浏览历史或用户输入。
- 不把规则作者自报的风险等级视为唯一风险判定依据。

### 11.3 故障隔离

- 单条规则校验或执行失败，应记录可理解的本地结果并继续处理其他规则。
- 一个页面动作出错，不得使 Background 消息协调或 UI 状态整体失效。
- 诊断数据以完成用户支持所需的最小内容为限，不包含页面正文或用户输入。

## 12. 测试与质量策略

### 12.1 单元测试（Vitest）

覆盖：

- Host 精确匹配、子域名和 Path glob。
- 规则 schema 校验、优先级与冲突处理。
- 选择器生成和高风险目标保护。
- 存储默认值、错误处理和迁移。
- 执行器结果与撤销行为。

Core 测试不需要启动浏览器或访问 Chrome API。

### 12.2 DOM Fixture 测试

在稳定的 DOM fixture 中验证：

- 登录遮罩和固定悬浮组件。
- 文本选择限制和自定义右键处理。
- 动态插入的弹窗。
- 表单、编辑器和支付控件保护。
- 页面滚动锁定及恢复。

### 12.3 端到端测试（Playwright）

覆盖开发构建的扩展行为：

- Popup 查询当前站点和显示权限错误。
- 启动、取消手动选择器。
- 选择元素、预览并隐藏。
- 保存规则后刷新页面并验证规则生效。
- 撤销或禁用规则。
- 对不可注入页面显示明确提示。

真实网站 smoke test 只能作为补充，不能替代稳定 fixture 测试。

### 12.4 工程检查

每个开发阶段运行与改动相关的 lint、typecheck 和测试；发布前验证 Chrome/Edge 构建、权限声明和隐私说明与实际行为一致。

## 13. 实现状态与尚待决策事项

Phase 3–6 的实现补充：

- 页面执行器位于 `src/runtime/executors/`，撤销管理器位于 `src/runtime/undo/`，通用干扰检测器位于 `src/runtime/detector/`，Picker 与选择器生成位于 `src/runtime/picker/`，页面运行时控制器位于 `src/runtime/controller/`。
- 通用干扰检测 Step 1 与自动模式 Step 2 已实现：Popup 打开时本地分析并返回候选；候选卡片支持在网页中高亮并定位对应内容，Popup 不接收也不展示选择器或内部信号标签；Popup 顶部显式“开启自动模式”从用户点击申请 `http://*/*`、`https://*/*` 的 optional host permission（Options 常规页仅显示状态并引导到弹窗），授权后站点默认生效且可逐站暂停；后台在 `tabs.onUpdated` 完成时注入运行时并激活，仅对高置信度 `blocking-overlay` 自动 `hide-element`（可撤销、可记录日志），中置信度仅提示；在弹窗关闭自动模式或撤销权限时关闭自动模式。规格见 [`DETECTION.md`](DETECTION.md)。
- Popup 与 Options 已统一重设计：共享纸张底色/单一深青绿主色/统一圆角与开关样式；Options 使用分栏导航（常规 / 规则 / 导入导出 / 执行日志 / 版本与数据）。
- 已确认并实现：规则 `priority` 字段（可选整数、默认 `0`、参与排序和冲突处理）、`maxMatches` 默认 `20`/上限 `100`、`description` 与 `author` 可选、启用状态来源（内置 `ruleOverrides` 覆盖或 `enabledByDefault`；用户 `UserRuleRecord.enabled`）、使用 Zod 做运行时校验、选择器匹配数阈值 20、手动规则匹配当前 host 全路径、默认仅 `activeTab` + 显式可选主机权限模式、项目许可证 MIT。
- 生产内置规则集为空；远程规则更新未实现，`GET_APP_INFO` 返回更新检查状态 `disabled-pending-source-policy`。
- 测试使用 Vitest + jsdom 覆盖执行器、撤销、保护目标、选择器生成、Picker 状态机、通用检测器、自动运行协调、运行时控制器、存储迁移、导入导出与服务消息；仓库未配置真实浏览器 E2E 自动化。

以下事项仍不在本文档中擅自定案：

1. 规则公开分发的具体来源、签名/校验策略和更新失败回退行为。
2. `remove-element` 在 MVP 内置规则中的准入条件、白名单机制及是否允许任何自动执行（当前默认禁止）。
3. 更精细的自动识别启发式、误伤反馈闭环与内置站点规则的审阅来源。
4. 存储迁移失败时的用户恢复流程和备份策略（当前无效用户规则保留并报告诊断）。
5. Firefox 正式支持时间表（当前仅有评估文档，不承诺支持）。

这些事项需要在对应功能实现前通过产品或技术决策明确。

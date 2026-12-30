# PageEase 规则格式与执行规范

- **状态：** 草案（schemaVersion 1）
- **适用范围：** 内置规则与本地用户规则
- **依据：** [`PRD.md`](PRD.md) 与 [`ARCHITECTURE.md`](ARCHITECTURE.md)

> 规则是受限的声明式数据，不是脚本。规则只能请求本规范列出的动作，不能携带、下载或执行任意 JavaScript。

## 1. 设计原则

- 规则必须能被运行时 schema 校验。
- 每条规则有明确的匹配范围、动作、风险级别和启用状态。
- 默认不扩大到所有子域名；子域名匹配必须显式声明。
- 默认优先隐藏而不是删除页面元素。
- 保护输入框、编辑器、表单、支付区域、导航和安全提示。
- 规则失败应被隔离、可诊断，且不能阻断其他规则。
- 用户规则默认保存在本地；导入的数据视为不可信输入。
- 单条规则的作者声明和 `riskLevel` 不能替代运行时安全检查。

## 2. Schema 版本与规则对象

### 2.1 顶层字段

`schemaVersion` 表示规则数据格式版本，与规则自身的 `version` 不同。当前格式版本为 `1`。

| 字段               | 类型                          | 要求与含义                                 |
| ------------------ | ----------------------------- | ------------------------------------------ |
| `schemaVersion`    | `1`                           | 必填；规则格式版本                         |
| `id`               | string                        | 必填；稳定且唯一的规则标识                 |
| `name`             | string                        | 必填；用于管理界面展示的名称               |
| `description`      | string                        | 可选（schemaVersion 1 已确认）；非空字符串 |
| `version`          | string                        | 必填；规则自身版本                         |
| `author`           | string                        | 可选（schemaVersion 1 已确认）；非空字符串 |
| `license`          | string                        | 外部贡献规则必填；注明适用许可证           |
| `matches`          | `SiteMatch[]`                 | 必填；至少一个匹配条件                     |
| `enabledByDefault` | boolean                       | 必填；说明内置规则的默认启用状态           |
| `riskLevel`        | `"low" \| "medium" \| "high"` | 必填；规则声明的风险级别                   |
| `priority`         | number                        | 可选；整数，默认 `0`，数值越大越优先       |
| `actions`          | `RuleAction[]`                | 必填；至少一个动作                         |

`license` 仅对外部贡献的规则强制要求；内置规则应遵循项目选定的许可证政策。当前源材料未指定项目许可证。

SchemaVersion 1 的已确认决策：`description`、`author` 均为可选；`priority` 为可选整数，缺省按 `0` 处理。规则对象、匹配条件和动作对象均拒绝未知字段。规则的 `id` 与动作的 `id` 使用 1–100 位字母、数字、点、下划线或连字符，且以字母或数字开头；规则 `id` 全局唯一，动作 `id` 在所属规则内唯一。

### 2.2 域名与路径匹配

```ts
interface SiteMatch {
  host: string;
  includeSubdomains?: boolean;
  paths?: string[];
}
```

- `host` 是域名，不包含协议、端口、用户名、密码、query 或 hash；也不接受通配符、路径或空白。
- 比较前将 host 转为小写并移除末尾点；IDN 规范化为 punycode；支持 `localhost`、IPv4 与方括号 IPv6 字面量。
- 精确域名匹配优先于父域名对子域名的匹配；子域名匹配之间，域名标签更多的规则更具体。
- `includeSubdomains` 只有明确为 `true` 时才包含子域名；缺省按 `false` 处理；IP 字面量不参与子域名匹配。
- `paths` 仅匹配 URL pathname；缺省表示该 host 下的所有路径；提供时必须是非空数组。
- Path 使用受限 glob：必须以 `/` 开头、最长 512 字符；仅 `*` 是通配符，匹配任意长度字符（包含 `/`），其余字符按字面量匹配，整个 pathname 采用锚定匹配。`?`、`#`、反斜杠、空白和控制字符被拒绝；不得把规则提供的文本拼接为任意正则表达式。
- 路径具体度按字面字符数更多优先，其次通配符数量更少优先；未声明 `paths` 视为最宽泛。
- 不得匹配 URL 中的用户名、密码、query 或 hash。
- 对 `localhost`、IP 地址及国际化域名建立匹配测试。
- 浏览器内部页、扩展商店页面和扩展自身页面不参与规则匹配。当前排除所有非 `http:`/`https:` URL，以及 `chromewebstore.google.com`、`chrome.google.com/webstore`、`microsoftedge.microsoft.com/addons`、`addons.mozilla.org`。

### 2.3 动作字段

所有动作共有以下字段：

```ts
interface BaseRuleAction {
  id: string;
  type: RuleActionType;
  enabled: boolean;
}
```

选择器动作：

```ts
interface SelectorRuleAction extends BaseRuleAction {
  type: "hide-element" | "remove-element";
  selector: string;
  maxMatches?: number;
}
```

交互动作：

```ts
interface InteractionRuleAction extends BaseRuleAction {
  type:
    | "restore-selection"
    | "restore-copy"
    | "restore-context-menu"
    | "restore-scroll";
}
```

```ts
type RuleAction = SelectorRuleAction | InteractionRuleAction;
```

- 动作 `id` 在所属规则内唯一。
- `enabled: false` 的动作不执行。
- 选择器动作必须通过运行时选择器校验；无效选择器使该动作失败，不应中断其他动作。Schema 阶段先拒绝空选择器、控制字符、超过 500 字符以及仅由 `html`、`body`、`:root`、`*` 及其组合构成的整页选择器。
- `maxMatches` 可限制 selector 的目标数量。缺省值为 `20`，硬上限为 `100`；显式值必须是 1–100 的整数，超出范围在 schema 校验阶段拒绝。匹配数超过生效值时不得对部分目标悄悄执行；执行器会跳过该动作并报告 `MAX_MATCHES_EXCEEDED`。
- 选择器动作缺失 `selector`，或在交互动作上附加 `selector`、`maxMatches` 等额外字段时，该动作被拒绝。

## 3. 示例

```json
{
  "schemaVersion": 1,
  "id": "example-site-cleanup",
  "name": "Example Site Cleanup",
  "description": "Hide a known obstructive overlay on article pages.",
  "version": "1.0.0",
  "author": "PageEase Contributors",
  "matches": [
    {
      "host": "example.com",
      "includeSubdomains": false,
      "paths": ["/articles/*"]
    }
  ],
  "enabledByDefault": false,
  "riskLevel": "low",
  "actions": [
    {
      "id": "hide-known-overlay",
      "type": "hide-element",
      "selector": ".known-overlay",
      "enabled": true,
      "maxMatches": 1
    }
  ]
}
```

此示例表达格式，不代表 PageEase 已适配该网站，也不代表该选择器在真实页面上有效。外部贡献版本还必须声明 `license`。

## 4. 允许的动作与安全语义

### 4.1 `hide-element`

- 隐藏匹配元素；这是元素处理的默认动作。
- 优先使用 PageEase 自己的标记或专属样式，不覆盖网站原有 style。
- 记录撤销所需的原始状态。
- 受到保护元素规则和匹配数量限制约束。
- 不得使用通用全局选择器无差别隐藏页面内容。

### 4.2 `remove-element`

- 从 DOM 移除匹配元素，风险高于隐藏。
- 只允许明确安全、经过项目审阅的网站专属规则使用。
- MVP 默认禁止其自动执行；不得因为规则作者标注为 `low` 就放行。当前实现要求运行时上下文显式传入 `allowRemoveElement: true` 才会执行；正常规则运行始终不传该标志，因此 `remove-element` 在规则运行中结果恒为 `skipped` / `REMOVE_ELEMENT_NOT_ALLOWED`（受保护目标和 `maxMatches` 仍保留）。
- 用户导入规则和手动生成规则默认不得使用此动作；选择器保存规则固定生成 `hide-element`。
- 若未来要放宽这些限制，必须先明确产品策略、审核机制及撤销行为。

### 4.3 `restore-selection`

- 恢复已知受限容器中的合理文本选择。
- 不得对全页面无差别强制设置。
- 保护 `input`、`textarea`、`select`、`button`、`contenteditable` 和富文本编辑器。
- 记录并在撤销时恢复原始 inline style。

### 4.4 `restore-copy`

- 只用于明确的已知前端限制，优先使用网站专属规则。
- 不得全局吞掉所有 `copy` 事件。
- 不读取、记录或修改剪贴板内容。
- 不干预密码框、支付表单和编辑器。

### 4.5 `restore-context-menu`

- 只在用户明确启用功能或站点规则命中时执行。
- 不默认在所有页面阻止网站监听器。
- 输入框、编辑器和浏览器原生控件应保持正常。

### 4.6 `restore-scroll`

- 仅在明确目标下恢复页面滚动。
- 不得无条件删除 `body` 的全部 `overflow` 样式。
- 执行前判断是否存在实际的遮罩锁定状态，并保存原始值。
- 若相关弹窗仍可见，不得直接移除滚动锁。

### 4.7 动作白名单

schemaVersion 1 只允许：

- `hide-element`
- `remove-element`
- `restore-selection`
- `restore-copy`
- `restore-context-menu`
- `restore-scroll`

未知动作类型、额外的代码执行字段或任意脚本内容均应拒绝。禁止 `eval`、`Function`、远程 JavaScript 和未授权网络请求。

## 5. 风险评估与保护条件

### 5.1 声明风险级别

| 级别     | 含义                       | 自动执行要求                                   |
| -------- | -------------------------- | ---------------------------------------------- |
| `low`    | 明确指定的单个页面装饰元素 | 仍需通过 schema、目标保护和匹配数量检查        |
| `medium` | 可能改变页面交互或布局     | 需要用户启用；不得仅凭规则声明自动放行         |
| `high`   | 可能影响页面核心功能       | MVP 默认禁止自动执行；须采取额外确认或禁止策略 |

规则声明的风险级别是输入而非安全结论。运行时或导入审查还需考虑动作类型、目标范围、匹配数量和保护元素。实际风险高于声明时，按更高风险策略处理。

### 5.2 默认保护目标

以下元素默认禁止隐藏或删除，除非产品另行明确允许并提供额外保护：

- `html`、`body`。
- 主导航。
- 表单、按钮、输入框和可编辑区域。
- 支付区域。
- 安全提示。
- 扩展自身 UI。

不能可靠识别或判定的目标应跳过并提供诊断，不得以“最佳猜测”自动删除。

## 6. 规则选择与执行

### 6.1 执行前检查

按以下顺序处理：

1. 检查全局开关、站点开关和对应功能开关。
2. 加载内置规则及本地用户规则。
3. 运行时校验每条规则和动作；无效项拒绝执行并产生诊断。
4. 匹配 URL 的 host 和 pathname。
5. 过滤已暂停的规则和动作。
6. 检查风险级别、动作准入、保护条件和匹配数量。
7. 生成确定性的执行计划。
8. 逐个执行动作并分别产生结果。
9. 为可撤销动作保留当前页面内存中的撤销操作。

单条规则或动作失败不得阻断其他无关规则。执行结果使用 `applied`、`skipped` 或 `failed` 等可区分状态；界面不得把未验证或跳过的动作显示为成功。

### 6.2 匹配优先级与冲突

以下优先级规则已确认并实现为纯 Core 排序，不依赖文件加载顺序、对象键顺序或不稳定的浏览器 DOM 顺序：

1. 规则的 `priority` 从高到低；缺省值为 `0`。
2. 精确 host 匹配优先于通过 `includeSubdomains` 命中的父域子域匹配；同为子域匹配时，规则 host 的标签数更多者优先。
3. 显式声明 `paths` 优先于未声明；Path 通配模式按字面字符数更多者优先，其次通配符数量更少者优先。
4. 仍相同时，按规则 `id` 的稳定字典序排序。
5. 同一规则内按动作 `id` 的稳定字典序排序。

冲突策略：

- 选择器动作以规范化空白后的 `selector` 作为目标键；`hide-element` 与 `remove-element` 命中同一 `selector` 视为冲突。
- 交互动作以动作类型作为页面级目标键；同类型的重复交互动作视为冲突。
- 按上述顺序先出现的动作进入执行计划；后续冲突动作不进入计划，并产生 `ACTION_CONFLICT` 诊断，诊断包含低优先级动作的 `ruleId`、`actionId` 以及胜出方的 `ruleId`、`actionId`。
- 被禁用或未启用的规则与动作不参与冲突；未知 schema 版本或未知动作类型在注册阶段被拒绝，不能进入执行计划。
- 不同选择器可能在同一 DOM 元素上重叠，元素级重叠由动作执行阶段按同一顺序检测并产生诊断。

实现位置：`src/core/planner/rule-planner.ts`；规则注册与启用状态见 `src/rules/registry/rule-registry.ts`。

## 7. 动态页面规则

只有存在需要处理动态内容的规则时才创建 `MutationObserver`：

- 只观察所需的最小 DOM 范围。
- 对新增节点的匹配和执行进行节流或批处理。
- 防止 PageEase 自身的 DOM 修改触发无限循环。
- 设置扫描次数或时间预算。
- 站点暂停、页面卸载或不再存在动态规则时断开 Observer。
- 每个新增节点仍需执行相同的保护条件和匹配数量校验。

## 8. 手动选择器与规则生成

### 8.1 状态与操作

```text
idle
  -> selecting
  -> preview
  -> applied
  -> saved

selecting --Escape / cancel--> idle
preview   --cancel-----------> selecting
```

- 选择器高亮、预览及目标信息只在当前设备和页面中处理。
- 用户可以退出选择模式；退出时清理 overlay 与监听器。
- 点击候选元素后先展示预览、选择器和匹配数量，再让用户确认隐藏一次或保存规则。
- “仅隐藏一次”不创建持久规则；“保存规则”须先校验规则，再本地持久化。
- 不能选择扩展自身 UI；危险目标或过宽选择器应被阻止或要求缩小范围。

### 8.2 CSS 选择器生成

生成候选选择器时优先考虑：

1. 稳定且唯一的 id（排除明显动态生成的 id）。
2. 稳定的 `data-*` 属性。
3. 语义化属性组合。
4. 稳定 class 组合。
5. 有限层级的父子关系。

不得默认生成超长 `nth-child` 路径，不得仅靠随机 hash class 作为长期规则条件，也不得生成匹配全站大面积元素的选择器。

保存前必须在当前 `document` 上检查选择器，展示匹配数量，并应用保护元素规则。已确认的安全阈值：**匹配数量超过 `20` 时阻止“仅隐藏一次”和保存规则**（与 `maxMatches` 默认值一致）；匹配到受保护元素时同样阻止。选择器命中任一受保护元素时，预览会阻止执行并提示选择更具体的元素。

手动保存的本地规则固定使用以下范围：`matches: [{ host: 当前 hostname }]`（`includeSubdomains` 缺省 `false`，`paths` 缺省表示全路径）、`enabledByDefault: false`、`riskLevel: "low"`、动作 `hide-element`、`UserRuleRecord.enabled: true`，并在保存成功后立即执行一次隐藏（可撤销）。保存规则时同时为该站点开启 `cleanupOverlays` 功能开关，保证已保存规则满足功能开关条件。规则 `name` 使用当前界面语言的“本站点手动隐藏”加站点域名。

页面运行时的生效条件：全局 `enabled`、有效站点开关、对应站点功能开关和设置 `manualRulesEnabled` 同时为真（内置规则还要求 `autoRepairEnabled`；不自动修改用户开关）。站点功能开关默认全部开启，已有站点显式保存的值保持不变。未开启自动模式时，站点开关默认关闭；开启自动模式后，未单独配置的站点默认生效，用户在 Popup 的逐站暂停会写入显式站点偏好并覆盖默认值。页面刷新后：未授权自动模式时保持 `activeTab` 模型，打开 Popup（或启动 Picker）时后台注入 `page-runtime` 并应用规则；开启自动模式并授予可选主机权限后，后台在 `http(s)` 页面加载完成时自动注入并激活运行时。

MVP 先支持普通 DOM；开放 Shadow Root 和 closed Shadow Root 不在当前实现范围内。选择器生成器会忽略 `data-pageease-*` 扩展自身节点，并拒绝生成将选择器指向扩展 UI 的结果。

## 9. 导入、存储与更新

### 9.1 外部 JSON 校验

- 所有外部 JSON 在导入和执行前都必须运行时校验；TypeScript 类型不能替代校验。
- 拒绝未知 `schemaVersion`、未知动作、字段类型错误和不安全的匹配范围。
- 导入前展示校验错误和风险；非法规则不得保存或执行。
- 一条规则导入失败不得破坏已有规则。
- 存储读取时也需校验，避免本地数据损坏导致整个规则集不可用。

### 9.2 本地规则状态

- 用户规则及启用状态默认保存在本地。
- 规则自身的 `enabledByDefault` 描述内置规则的默认状态。内置规则的最终启用状态 = 本地持久化的 `ruleOverrides[ruleId]` 覆盖值（若存在），否则取 `enabledByDefault`。
- 用户规则以 `UserRuleRecord` 保存，`enabled` 字段是用户规则的启用状态来源，创建手动规则时默认 `true`；不读取规则的 `enabledByDefault` 决定用户规则启停。记录以规则 `id` 为键存储，并校验记录 `id` 与规则 `id` 一致。
- 规则覆盖状态与规则 JSON 分开管理：存储键 `ruleOverrides` 为 `Record<ruleId, boolean>`，`userRules` 为按键存放的 `UserRuleRecord`。
- 读取用户规则时逐条运行时校验；无效记录和单条动作错误产生诊断，但不阻断其他规则，也不在读取时静默删除无效用户规则。
- 手动规则默认不上传、不共享。
- JSON 导入/导出属于 P1 能力，不影响 P0 本地规则的保存、编辑、暂停和删除要求。

### 9.3 公开规则更新

规则更新只能获取公开规则数据，不得回传用户访问的网站，也不得包含或执行远程脚本。更新文件必须经过 HTTPS、版本和 schema 校验。规则来源、完整性校验机制、更新失败回退及审阅流程尚待确定；在这些机制确定前，不应将远程规则更新视为可信执行路径。

## 10. 错误与诊断

每条规则和动作至少应能区分：

- `applied`：动作已执行。
- `skipped`：规则未命中、被关闭、超出范围、受保护条件拦截或因风险策略跳过。
- `failed`：schema、选择器或执行过程发生错误。

诊断内容应包含足以定位问题的规则/动作标识、状态和稳定错误码。默认本地保存；不得包含页面正文、用户输入、剪贴板内容或截图。若记录最近执行信息，用户应能关闭和清除。

实现说明：

- 动作结果状态为 `applied`、`skipped`、`failed`；每条结果记录 `ruleId`（若存在）、`actionId`、动作类型、状态、稳定 `code`，以及可选的匹配/修改数量。
- 保护逻辑在运行时逐元素检查：`html`/`body`、主导航、表单控件、可编辑区域/编辑器、支付区域、安全提示和扩展自身 UI 会被过滤；全部目标受保护时结果 `skipped` / `ALL_TARGETS_PROTECTED`。
- 执行日志默认关闭（`executionLogsEnabled: false`）；开启后最多在本地保存最近 100 条，仅包含 `timestamp`、`host`、`ruleId`、`actionId`、`status`、`code`。用户可在设置页关闭并清除。
- 保存日志失败不会阻断规则执行。
- 存储 schema 当前为版本 3；旧版本设置会自动补齐 `autoModeEnabled: false`、`executionLogsEnabled: false` 并保留用户规则、覆盖和日志数据。
- 规则迁移入口 `migrateRuleToCurrent` 对当前 schemaVersion 直接通过，对未知/更新版本和缺失迁移路径分别返回 `UNSUPPORTED_SCHEMA_VERSION` / `MIGRATION_FAILED` 诊断；无效用户规则不会被静默删除。

## 11. 测试要求

### 11.1 Schema 与匹配

- 必填字段、未知字段、字段类型和未知 schema 版本。
- Host 精确匹配、子域名显式匹配及末尾点/大小写规范化。
- Path glob、无效模式，以及 query/hash 不参与匹配。
- `localhost`、IP 地址和国际化域名。
- 浏览器内部页、扩展商店和扩展自身页面排除。
- 规则优先级与冲突诊断的确定性。

### 11.2 执行与安全保护

- 每种允许动作的成功、跳过、失败和撤销。
- `remove-element` 的准入策略及默认禁止自动执行。
- 高风险规则默认不自动运行。
- 多目标选择器、`maxMatches` 超限和危险元素保护。
- 表单、输入框、编辑器、支付区域和安全提示不受误伤。
- 单条规则失败时其余规则仍正常处理。

### 11.3 页面与选择器

- 登录遮罩、固定悬浮组件和动态插入弹窗。
- 文本选择限制、右键处理和滚动锁恢复。
- Picker 的 Escape、取消、预览、确认及清理。
- 选择器稳定性、匹配数量预览和扩展 UI 自身排除。
- 不依赖真实网站 smoke test 替代稳定 fixture。

## 12. 实现前待确认项

以下事项已在 Phase 2–6 确认并实现：

1. 规则 `priority`：可选整数，默认 `0`，数值越大越优先；排序依次看 `priority`、host 具体度、path 具体度、规则 `id`、动作 `id`；同目标冲突时高优先级动作进入执行计划，低优先级动作跳过并产生 `ACTION_CONFLICT` 诊断。
2. `maxMatches`：默认 `20`，硬上限 `100`，显式值必须为 1–100 的整数；超限动作整体跳过并报告。
3. 顶层 `description` 与 `author`：均可选（提供时须为非空字符串）。
4. 启用状态来源：内置规则取本地 `ruleOverrides` 覆盖值或 `enabledByDefault`；用户规则取 `UserRuleRecord.enabled`。
5. 运行时 schema 校验：使用 `zod` 依赖，由同一份 schema 推导类型并进行校验。
6. 生产内置规则集：加载机制就绪，当前为空的内置规则集，不加入未验证的真实网站规则。
7. 手动保存规则安全阈值：匹配数 > 20 阻止保存/仅隐藏一次；手动规则范围当前站点全路径。
8. 刷新生效方式：保持 `activeTab` 无 host 权限模型，打开 Popup 或启动 Picker 时注入运行时并应用规则。
9. 项目许可证：MIT。
10. DOM 测试环境：Vitest 使用 `jsdom` devDependency。

以下信息仍待决策：

1. 高风险动作在用户手动确认后是否允许执行，尤其是 `remove-element` 的正式准入/白名单机制（当前 MVP 默认禁止自动执行）。
2. 公开规则源的完整性签名/校验、回滚及失败策略；在此之前不实现远程规则获取。
3. 外部规则贡献的正式审阅责任与发布流程细节（许可证已确定为 MIT，当前规则贡献指南见 `docs/RULE_CONTRIBUTING.md`）。

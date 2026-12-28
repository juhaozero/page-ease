# PageEase

PageEase 是一个隐私优先、开源的浏览器扩展，让网页重新变得易读易用。它结合保守的声明式规则引擎、手动元素选择器和本地规则管理，不是广告拦截器、付费墙绕过工具或内容抓取器。

## 功能

- **声明式规则：** schemaVersion 1 规则使用 Zod 运行时校验，支持精确域名匹配、显式子域名匹配、受限路径 glob、确定性优先级排序和冲突诊断。
- **Phase 3 动作执行器：** 默认 `hide-element`，以及 `restore-selection`、`restore-copy`、`restore-context-menu`、`restore-scroll` 和受保护的 `remove-element` 实现（MVP 自动执行默认禁用）。所有修改可通过页面内存中的撤销管理器恢复。
- **手动元素选择器（Phase 4）：** 悬停高亮、点击预览目标信息与匹配数量、受保护目标检查、“仅隐藏一次”（支持撤销）和“保存为此网站规则”。选择器优先使用稳定 id、`data-*` 属性、语义属性、稳定 class 组合或有限层级结构路径。
- **规则管理（Phase 5）：** 搜索、按站点/来源筛选、启停、JSON 编辑、确认删除、恢复内置规则默认状态、JSON 导入/导出（带校验和风险提示）、schema 迁移错误报告、可选本地执行日志以及清除全部本地数据。
- **保守干扰检测（Step 1）：** 打开 Popup 激活运行时后，本地 DOM 分析器会给出疑似阻塞遮罩、固定悬浮组件和弹窗提示的候选列表，显示置信度、覆盖比例与可解释信号，需用户点击确认隐藏。详见 [docs/DETECTION.md](docs/DETECTION.md)。
- **可选自动模式（Step 2）：** 弹窗顶部提供醒目的“开启自动模式”引导。点击后会申请可选的 `http://*/*`、`https://*/*` 主机权限；授权后 `http(s)` 页面会在加载时自动注入运行时，未单独配置的站点默认生效（可在弹窗按站点暂停），并仅自动隐藏高置信度阻塞遮罩（可撤销）。中置信度结果仍只提供建议。在弹窗中关闭自动模式会移除该可选权限。
- **国际化（Phase 6）：** 英文与简体中文界面。

## 隐私与权限

- 设置、站点偏好、用户规则、规则覆盖状态和可选执行日志全部保存在 `chrome.storage.local`。
- 日志仅包含规则 ID、动作 ID、状态码和站点域名，不包含页面正文、DOM 快照、用户输入、剪贴板内容或截图。日志默认关闭，并可随时清除。
- 无账号、无遥测、不执行远程代码、不上传任何数据。
- 必需权限仅为 `storage`、`activeTab` 和 `scripting`。`optional_host_permissions`（`http://*/*`、`https://*/*`）只有在用户明确开启自动模式时才会申请，关闭自动模式时会移除，也可在浏览器扩展设置中撤销。不包含必需的 host 权限、`<all_urls>`、`cookies`、`history` 或 `webRequest`。
- 未开启自动模式时，页面运行时只在你点击扩展时注入；开启自动模式后，会在访问的 `http(s)` 页面加载时自动注入，除非你在 Popup 中暂停该站点。
- `chrome://`、`edge://` 等内部页和扩展商店页面不会注入。详见 [PRIVACY.md](PRIVACY.md)。

## 开发

```sh
pnpm install
pnpm dev
```

生产构建：

```sh
pnpm build
```

Chrome MV3 构建输出在 `.output/chrome-mv3/`。可在 `chrome://extensions` 或 `edge://extensions` 开启开发者模式后加载该目录（解压扩展）。Firefox 兼容性评估见 [docs/FIREFOX_COMPATIBILITY.md](docs/FIREFOX_COMPATIBILITY.md)，当前不承诺正式支持 Firefox。

## 质量检查

```sh
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
pnpm check:manifest
```

`pnpm check:manifest` 校验生产 manifest 保持最小必需权限，并限制可选主机权限仅为 `http://*/*` 与 `https://*/*`。

## 使用

1. 在网页上打开 Popup。
2. 开启“在此网站启用 PageEase”和需要的网站功能。
3. 在设置页开启“启用 PageEase”，并按需开启“自动修复”（内置规则与高置信度自动清理）或“启用手动规则”（已保存用户规则）。如需无需打开 Popup 即全站自动运行，请打开弹窗顶部点击“开启自动模式”，并在浏览器弹窗中允许访问网站；授权后站点默认生效，可在弹窗按站点暂停。
4. 在页面上可通过 Popup 的“选择页面元素”手动选择，也可查看“检测到的疑似干扰”候选并点击“隐藏”。开启自动模式后，高置信度阻塞遮罩会自动隐藏（可撤销），中置信度候选仍需确认。
5. 可用“撤销最近操作”或提示条中的“撤销”按钮恢复最近修改。
6. 在设置页管理规则、导入/导出 JSON、查看诊断与版本信息、开关/清除执行日志或清除全部本地数据。

手动保存的规则匹配当前站点全部路径，并受全局开关、有效站点开关和“启用手动规则”共同门控。暂停站点或关闭对应开关后，Popup 或自动模式刷新页面运行时会撤销由规则应用的修改。

## 参与贡献

提交 PR 前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)；规则贡献请阅读 [docs/RULE_CONTRIBUTING.md](docs/RULE_CONTRIBUTING.md)。安全问题请按 [SECURITY.md](SECURITY.md) 报告。

## 许可证

[MIT](LICENSE) © PageEase Contributors

# PageEase Chrome Web Store 提审清单

本清单用于在 Chrome Web Store Developer Dashboard 提交或更新 PageEase（Chrome MV3）。本次只准备简体中文与 English 两种语言的商品详情与商店图片，版本保持 `0.0.1`，不升级版本号。所有文件均留在工作区，未提交 Git。

## 1. 上架包文件

| 用途                  | 路径                                                                                              | 说明                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 商品详情文案          | `store-listing.md`                                                                                | zh-CN / en 的名称、简短说明与商品详情长描述，可直接粘贴                       |
| 商店截图              | `store-assets/screenshots/zh-CN/`、`store-assets/screenshots/en/`                                 | 每种语言 5 张，1280×800，24-bit RGB PNG，无透明通道                           |
| 小宣传图              | `store-assets/promo/small-tile-440x280-zh-CN.png`、`store-assets/promo/small-tile-440x280-en.png` | 440×280，24-bit RGB PNG                                                       |
| 顶部宣传图（Marquee） | `store-assets/promo/marquee-1400x560-zh-CN.png`、`store-assets/promo/marquee-1400x560-en.png`     | 1400×560，24-bit RGB PNG                                                      |
| 商店图标              | `public/icon/128.png`                                                                             | 随扩展包一起提交（128×128），无需在商品详情单独上传                           |
| 隐私说明              | `PRIVACY.md`                                                                                      | 提交前需确认可公开访问（见下方链接）                                          |
| 扩展压缩包            | `.output/pageease-chrome-mv3-0.0.1.zip`                                                           | 运行 `pnpm zip` 后生成，`manifest.json` 位于压缩包根目录；`.output/` 已被忽略 |

图片上传顺序与文件名见 `store-assets/README.md`。截图 02 使用虚构演示页面（慢读手记 / Field Notes），示例域名为 `news.example.com`、`blog.example.com`，不含真实用户数据。

## 2. 提交前准备

- [ ] 运行 `pnpm build` 与 `pnpm zip`，确认生成 `.output/pageease-chrome-mv3-0.0.1.zip`。
- [ ] 运行 `pnpm check:manifest`，确认权限仍为 `storage`、`activeTab`、`scripting`，可选主机权限仅为 `http://*/*`、`https://*/*`（仅自动模式使用）。
- [ ] 确认 `PRIVACY.md` 中的隐私说明与当前行为一致：仅使用 `chrome.storage.local`、无远程请求、无遥测、执行日志默认关闭且最多保留 100 条。
- [ ] 确认隐私政策 URL、支持 URL 可公开访问（建议用无痕窗口打开检查）。
- [ ] 准备好开发者联系邮箱（仓库未记录，需在后台填写）。
- [ ] 确认开发者账号的欧盟交易者（trader / non-trader）声明按实际情况填写。

## 3. 商品详情（Store listing）填写

### 基本信息

| 字段           | 建议填写                                                                                                                                |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 语言           | 添加 / 更新 `中文（中国）` 与 `English`（后台默认语言可保持 English；如默认语言不是 zh-CN，把英文填默认、中文填本地化版本）             |
| 名称           | `PageEase`（两种语言相同）                                                                                                              |
| 简短说明       | 粘贴 `store-listing.md` 中对应语言的「简短说明 / Short description」                                                                    |
| 商品详情       | 粘贴 `store-listing.md` 中对应语言的「商品详情（长描述）/ Detailed description」                                                        |
| 类别           | Productivity（效率）；如后台无此选项，选 Tools（工具）                                                                                  |
| 网站           | `https://github.com/juhaozero/page-ease`                                                                                                |
| 支持网址       | `https://github.com/juhaozero/page-ease/issues`                                                                                         |
| 隐私政策网址   | `https://github.com/juhaozero/page-ease/blob/main/PRIVACY.md`（确认仓库公开；如不公开，请将 `PRIVACY.md` 托管到可公开访问的页面后替换） |
| 开发者联系邮箱 | 填写你的常用邮箱（后台必填）                                                                                                            |
| YouTube 视频   | 留空                                                                                                                                    |

### 图片上传

| 位置           | 简体中文（zh-CN）                                          | English (en)                                            | 规格         |
| -------------- | ---------------------------------------------------------- | ------------------------------------------------------- | ------------ |
| 屏幕截图 1     | `store-assets/screenshots/zh-CN/01-popup-cleanup.png`      | `store-assets/screenshots/en/01-popup-cleanup.png`      | 1280×800 PNG |
| 屏幕截图 2     | `store-assets/screenshots/zh-CN/02-element-picker.png`     | `store-assets/screenshots/en/02-element-picker.png`     | 1280×800 PNG |
| 屏幕截图 3     | `store-assets/screenshots/zh-CN/03-auto-mode-settings.png` | `store-assets/screenshots/en/03-auto-mode-settings.png` | 1280×800 PNG |
| 屏幕截图 4     | `store-assets/screenshots/zh-CN/04-fix-rules.png`          | `store-assets/screenshots/en/04-fix-rules.png`          | 1280×800 PNG |
| 屏幕截图 5     | `store-assets/screenshots/zh-CN/05-privacy-local.png`      | `store-assets/screenshots/en/05-privacy-local.png`      | 1280×800 PNG |
| 小宣传图       | `store-assets/promo/small-tile-440x280-zh-CN.png`          | `store-assets/promo/small-tile-440x280-en.png`          | 440×280 PNG  |
| Marquee 宣传图 | `store-assets/promo/marquee-1400x560-zh-CN.png`            | `store-assets/promo/marquee-1400x560-en.png`            | 1400×560 PNG |
| 商店图标       | 随扩展包（`public/icon/128.png`）                          | 随扩展包（`public/icon/128.png`）                       | 128×128 PNG  |

Chrome Web Store 每种语言最多 5 张截图，上表 5 张即为完整上传集合；如果之后要替换某一张，保持顺序 1–5 不变即可。

## 4. 隐私权（Privacy practices）填写

以下英文内容可直接粘贴到对应输入框；中文说明供核对。

### 单一用途说明（Single purpose description）

```text
PageEase helps users remove distracting or blocking elements from web pages they visit and restore normal page interaction. Users can hide elements temporarily or save declarative rules for a site, using a manual element picker or an optional Auto mode that requests website access only when enabled.
```

中文核对：PageEase 用于移除用户访问网页上的干扰或遮挡元素、恢复页面正常交互；用户可用手动元素选择器临时隐藏，或将声明式规则保存到站点；可选的自动模式仅在用户开启时申请网站访问权限。

### 权限理由（Permission justification）

- `storage`：

```text
Required to save user settings, per-site switches, user-created or imported rules, rule overrides, and optional execution logs locally using chrome.storage.local. No data leaves the device.
```

- `activeTab`：

```text
Used when the user clicks the PageEase toolbar icon so the popup can inspect and act on the current page (inject the bundled local page runtime, preview candidates, start the picker, and undo changes) without requesting broad host access.
```

- `scripting`：

```text
Used to inject PageEase's bundled local page runtime (page-runtime.js) into the current page after a user action, or into http(s) pages when the user explicitly enables Auto mode. The injected code is packaged with the extension; no remote scripts are loaded.
```

- 可选主机权限 `http://*/*`、`https://*/*`（`optional_host_permissions`）：

```text
Declared as optional host permissions and not granted by default. Requested only when the user explicitly clicks to enable Auto mode. When granted, PageEase runs its bundled local runtime on http(s) pages the user visits, applies saved rules, and automatically clears only high-confidence blocking overlays (undoable, with per-site pause). Turning Auto mode off removes the permission, and it can also be revoked in browser settings. Browser internal pages and extension galleries are excluded.
```

- 远程代码（Remote code）：

  - 选择 **No, I am not using remote code**。
  - 说明：所有代码随扩展打包，不使用 `eval` 或 `new Function`，不加载远程脚本；扩展没有任何外部网络请求，远程规则更新功能保持禁用。`host_permissions`、`content_scripts`、`cookies`、`history`、`webRequest` 均未声明。

### 数据使用（User data）

- 在数据披露处选择与当前隐私说明一致的选项：**PageEase 不收集或使用用户数据**（后台表述为 “This product does not collect or use user data” 类似选项）。
- 核对原因：设置、站点开关、规则、可选日志都只存在 `chrome.storage.local`，不会上传到开发者服务器；执行日志仅记录时间、站点、规则、动作、状态码，默认关闭且最多 100 条；页面内容仅在本地浏览器中处理，不上传。
- 勾选三项开发者认证：不会为未获批准的用途出售或转让数据；不会用于与产品核心功能无关的用途；不会用于确定信用度或放贷。

## 5. 分发（Distribution）

- [ ] 可见性：Public（公开）
- [ ] 定价：免费，无应用内购买
- [ ] 地区：按你的计划选择（通常全部地区）
- [ ] 语言：中文（中国）、English
- [ ] 确认不包含付费推广、账号登录或外部服务依赖

## 6. 审核测试说明（Test instructions）

可直接粘贴以下英文说明（供 Chrome Web Store 审核人员使用）：

```text
No account or login is needed.

1. Install PageEase. Open any normal http(s) page (for example https://example.com) and click the PageEase toolbar icon.
2. The popup opens. Toggle "Enable PageEase on this website" if needed, review the cleanup suggestions, and click "Choose what to hide". Click any non-protected page element to preview it, then choose "Hide once" (with Undo in the toast) or "Save as a rule for this site".
3. Open Settings from the top-right link in the popup. In Basics, enable "Enable PageEase", "Automatic repairs" and "Enable manual rules". In Fix rules you can search, edit, delete, import and export saved rules. Activity log is off by default and only stores time, host, rule/action ids, status and result code, up to 100 entries.
4. Optional Auto mode: in the top card of the popup click "Turn on" and accept the browser permission prompt. Open or refresh any http(s) page; high-confidence full-page blockers are hidden automatically and can be undone from the popup. Pause a site with the site switch in the popup, or click "Turn off auto mode" to remove the optional site permission.
5. Protected elements such as inputs, buttons, forms, editors and navigation are never hidden or saved as rules.

Notes: PageEase makes no network requests, uses no remote code, and has no account or telemetry. The only browser permission prompt comes from enabling optional Auto mode.
```

中文核对：无需账号；在任意普通页面点击扩展图标；弹窗中可切换站点开关、隐藏疑似干扰、用选择器预览并「仅隐藏一次」或保存规则；设置页可管理规则、导入导出、查看处理记录（默认关闭）；自动模式仅在点击「开启」并同意浏览器权限提示后生效，可撤销、可按站点暂停、关闭后移除可选权限；受保护元素不可隐藏或保存。

## 7. 提交后检查

- [ ] 商品详情页在 zh-CN 与 English 下均能正确显示名称、简短说明、长描述
- [ ] 5 张截图顺序与本地文件一致（01 → 05），小宣传图与 Marquee 已保存
- [ ] 隐私权页面显示「不收集或使用用户数据」，权限理由与远程代码声明已保存
- [ ] 链接（网站、支持、隐私政策）可在无痕窗口打开
- [ ] 从商店安装后做一次快速验证：弹窗打开、选择器隐藏与撤销、保存规则并刷新生效、导入/导出、自动模式授权与关闭移除权限、清除全部本地数据

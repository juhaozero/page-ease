# PageEase 商店图片素材

本目录是 Chrome Web Store 上架用图片，全部为 24-bit RGB PNG、无透明通道，尺寸符合 Chrome Web Store 要求。当前提供简体中文（`zh-CN`）与 English（`en`）两套。

## 截图（每语言 5 张，按上传顺序）

| 序号 | 文件                                             | 内容                                                            | 来源                                                                   |
| ---- | ------------------------------------------------ | --------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 1    | `screenshots/<locale>/01-popup-cleanup.png`      | 弹窗概览：疑似干扰列表、隐藏入口与本地隐私标识                  | 由当前 0.0.1 构建的真实弹窗 UI 截图合成（示例站点 `news.example.com`） |
| 2    | `screenshots/<locale>/02-element-picker.png`     | 页面元素选择器：页面高亮、预览面板、仅隐藏一次 / 保存为本站规则 | 在虚构演示文章页上运行当前页面运行时的真实选择器截图                   |
| 3    | `screenshots/<locale>/03-auto-mode-settings.png` | 设置页「基础设置」：自动模式状态与运行开关                      | 当前 0.0.1 构建的设置页真实界面（示例数据）                            |
| 4    | `screenshots/<locale>/04-fix-rules.png`          | 设置页「修复规则」：搜索、筛选、编辑与删除规则                  | 当前 0.0.1 构建的设置页真实界面（示例规则）                            |
| 5    | `screenshots/<locale>/05-privacy-local.png`      | 隐私与权限说明：本地运行、最小权限、可清除数据                  | 由设置页「关于与数据」真实界面与权限说明卡片合成                       |

`<locale>` 为 `zh-CN` 或 `en`。尺寸均为 1280×800。

## 宣传图

| 用途                    | 文件                                 | 尺寸     |
| ----------------------- | ------------------------------------ | -------- |
| 小宣传图（zh-CN）       | `promo/small-tile-440x280-zh-CN.png` | 440×280  |
| 小宣传图（en）          | `promo/small-tile-440x280-en.png`    | 440×280  |
| Marquee 宣传图（zh-CN） | `promo/marquee-1400x560-zh-CN.png`   | 1400×560 |
| Marquee 宣传图（en）    | `promo/marquee-1400x560-en.png`      | 1400×560 |

## 说明

- 商店图标沿用 `public/icon/128.png`（随扩展包提交），本目录不重复存放。
- 截图中的站点、规则名称、邮箱占位和文章内容均为虚构示例，不含真实用户数据或真实搜索结果。
- 详细填写步骤与可粘贴的审核文案见仓库根目录 [`store-submission.md`](../store-submission.md)，商品详情文案见 [`store-listing.md`](../store-listing.md)。

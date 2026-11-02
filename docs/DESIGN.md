# Look 视觉系统 · 墨与纸（Ink & Paper）

> 一句话：**内容面是纸，工作区是墨，只有一个朱砂色。**
> 所有数值以 `apps/web/src/app/globals.css` 为唯一来源，组件里不许再写裸色值。

## 1. 颜色

| 令牌 | 浅色（纸） | 深色（墨） | 用途 |
| --- | --- | --- | --- |
| `--background` | `#f4f4f1` | `#131519` | 页面底 |
| `--card` | `#fbfaf7` | `#1a1d22` | 卡片/面板 |
| `--foreground` | `#16181c` | `#f0ede6` | 正文墨色 |
| `--muted-foreground` | `#63615c` | `#a8a49b` | 次级信息（≥4.5:1） |
| `--border` | `#dfdcd2` | `#2b2f36` | 1px 细线，唯一分隔手段 |
| `--accent` | `#b23a26` | `#d8563a` | 朱砂：当前在哪 / 可以点我 |

规矩：
- 朱砂只做**状态与动作**，不做装饰；一屏里出现超过 4 处就是滥用。
- 任何 `bg-accent` 的字色由 `.bg-accent` 兜底为 `--accent-foreground`（对比度 5.4:1）。
- 不用渐变字、不用光晕/glow、不用玻璃拟态。

## 2. 字

| 用途 | 字体 | 类 |
| --- | --- | --- |
| 大标题 | Instrument Serif（拉丁）+ 系统宋体（中文） | `.type-display` |
| 中标题 | 同上 | `.type-display-sm` / `.type-h3` |
| 正文 | Instrument Sans + 系统黑体 | `.type-lede` / 默认 |
| 编号·标注·数字 | JetBrains Mono | `.type-label` |

- 大标题字号 `clamp(2.55rem, 5.3vw, 5rem)`，行高 1.12，字距 -0.008em（中文不吃负字距）。
- 每行汉字数固定，宽度不够就改文案，不许让标题自动换行。
- 正文最小 12.5px；功能文字最小 11px（检测器地板）。

## 3. 面

- 圆角：`--radius: 0.375rem`（6px）；按钮/输入 3px，卡片 4px。不允许胶囊按钮。
- 阴影只用于"浮起来的层"：`0 1px 2px` 接触影 + 大范围低透明扩散影。
- 分隔只用 1px 细线（`.hair-t` / `.hair-b`）。

## 4. 动效

| 档 | 时长 | 用途 |
| --- | --- | --- |
| micro | 110ms | 按下反馈 |
| 1 | 180ms | 颜色/描边变化 |
| 2 | 260ms | 面板展开、下划线 |
| 3 | 380ms | 内容入场 |
| 4 | 560ms | 页面级过渡 |

- 缓动：`--ease-out-quint`（默认）、`--ease-spring`（有回弹的位移）、`--ease-in-soft`（退场）。
- 入场只用 CSS（`.enter` + `--enter-delay`），**不用 JS 控制 opacity**：动画没跑完也必须看到内容。
- 只做四件事：出现、按下、切换、跟随。禁止无限循环的装饰动画。
- 全部在 `prefers-reduced-motion` 下关闭。

## 5. 入口结构

- 侧栏 84px，分「创作 / 工作」两组，组间一条 1px 线 + 10px 等宽组标题。
- 选中态：浅底块 + 朱砂图标 + 左侧 2px 朱砂竖线（`layoutId` 滑动）。
- 侧栏顶部：`+` 新建画布（唯一实心块）、⌘K 命令面板。
- 全站命令面板：⌘K / Ctrl+K，子序列匹配（打 `gzx` 命中"工作台"），↑↓ + ↵ + Esc。

## 6. 验收

```bash
# 反模式检测（impeccable 引擎）
.claude/skills/impeccable/scripts/bin/windows-x64/impeccable.exe detect http://localhost:8080/
```

写代码前先读本文件；改令牌只改 `globals.css`。
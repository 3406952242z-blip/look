# Lovart vs Look 能力差距审计（修正版）

日期：2026-11-06 ｜ 分支：recovery/windows-dev-20261027

**L 侧（Lovart）** = 官方页面正文逐页取证（features / tools / docs / pricing / changelog）：39 条机制 + 10 条未查证。
**O 侧（Look）** = 本仓代码接线证据，逐条给出文件与行号。

> ## 修正说明（重要）
>
> 本文件第一版有 5 条结论是错的。原因是只在 `agent/`、`canvas-tool-menu` 两处 grep 就下了
> 「不存在」的判断，没有查 `components/canvas/image-edit-modal.tsx` 与 `lib/canvas-review.ts`。
>
> | 第一版写的 | 实际 | 证据 |
> |---|---|---|
> | 「巡检代码不存在」 | **存在且完整** | `web/src/lib/canvas-review.ts:183` `reviewCanvas()`；`:372-429` 查 requiredText / forbiddenText / brandColors；`canvas-review-panel.tsx`；`app/canvas/page.tsx:1665` 已把 brief 传进去 |
> | 「评论→改稿没有桥」 | **有，逐条可用** | `canvas-share-panel.tsx` `requestRevision()` → `window` 事件 `look:send-message` → `chat-sidebar.tsx:395-408` |
> | 「扩图完全没有」 | **有** | `image-edit-modal.tsx` 模式 `outpaint`，按 Scale 扩四周由 AI 补 |
> | 「Edit Text / 拆层完全没有」 | **有** | 同文件模式 `text`（框选改字、保留原字体）与 `layer`（主体分离成透明层） |
> | 「@ 引用未查证」 | **有，三类** | `packages/shared/src/contracts.ts` mention 联合：`image-model` / `brand-kit-asset` / `skill` |

---

## 一、已经有、且接线确认（不是「文件在」，是跑得通）

| 能力 | 实现位置 | 说明 |
|---|---|---|
| 产物巡检（对照 brief） | `lib/canvas-review.ts` + `canvas-review-panel.tsx` | 逐元素查必含文字 / 禁含文字 / 品牌色，可定位元素、可一键修 |
| 元素级评论 | `share-service.ts`（`canvas_comments.element_id`）+ 两套 UI | 业主端 resolve、公开端留言；`allow_comments` 关闭时 403 |
| 评论 → 改稿 | `look:send-message` 事件 → 既有 chat → 既有 `propose_plan` 闸门 | 无第二套审批态 |
| 图内改文字 | `image-edit-modal` 模式 `text` | 框选 → 输入新字 → 按原样式替换 |
| 图层拆解 | 模式 `layer` | 主体分离成透明背景新层，可单独移动/下载 |
| 扩图 | 模式 `outpaint` | 四周按比例扩展、AI 补区域 |
| 换背景 / 局部重绘 | 模式 `background` / `inpaint` | — |
| 小工具（放大 / 去背 / 样机） | `assets-page.tsx` `toolLabels` | `upscale` / `remove-background` / `mockup`（入口在素材库，见三-3） |
| SVG 导出 | `web/src/lib/svg-export.ts` | **真矢量** + 文字转曲开关 + vtracer 描摹；Lovart 只能描摹且画布上不能编辑矢量 |
| PSD 分层导出 | `server/src/features/export/psd-export.ts` | ag-psd，含压缩开关，文字层带预渲染位图 |
| ZIP 批量 / PDF | `export/zip.ts` / canvas 页导出 | PDF 一元素一页、宽图自动横版 |
| 多尺寸派生 | `app/canvas/page.tsx:446-462` | `crop` 几何裁剪 + `customData.derivedFrom` / `derivedAspect`，零成本可撤销 |
| 委托（定时产出） | `features/commissions/*` + `worker.ts` | recurring/once、`dryRun` 试运行**不动排期**、积分不足跳过并写原因、并发 2 |
| 批量出图 | `agent/tools/image-generate.ts` | `count` 参数，工具内部顺序排队 N 个单张任务 |
| 计费单点 | `credits/tier-guard.ts` `calculateCreditCost` | 报价与实际扣费同一函数 |
| 成本闸门 | `agent/tools/propose-plan.ts` + `ask-user-questions.ts` | 先给方案再生成 |
| Brand Kit 生效 | `image-generate.ts:541+` | 真被下游读取：色值进 prompt、logo 作参考图 |
| 可画连接器 | `features/canva/*`、`http/canva.ts` | PPTX 解析成图层；**缺 `CANVA_CLIENT_ID`，自动刷新是死的** |
| 技能蒸馏 + 市场 | `http/skills-distill.ts`、`skills-marketplace.ts` | 一次成功会话存成技能并落库 |

## 二、本轮已修（4 个 commit，双端 tsc 全绿）

| commit | 修了什么 | 为什么算真缺口 |
|---|---|---|
| `5930e51` | **brief 注入 agent 上下文**（`<project_brief>`） | 巡检在前端有，agent 看不到 brief，生成时不遵守，只能事后人工点巡检。与 `project_style` 同路径解析注入；`renderBriefBlock` 纯函数 + 6 条单测 |
| `5c533c9` | 委托运行历史显示 `credits_spent` | 后端一直记，`runs()` 没 select、前端类型也没有 → 用户看不到钱花在哪 |
| `323b149` | 多条未解决评论**合并成一次改稿** | 原来只能逐条点，客户一次留五六条会把对话切碎、agent 反复推翻自己 |
| `c3e5858` | **同链接回看历史版本** | `canvases.revision` 只是乐观锁计数器；客户说「上一版更好」时回不去。新增 `canvas_versions` 快照表 + 4 个端点 + 两端 UI |

验证记录（真实输出）：
- `canvas_versions` 落库：7 列（id / canvas_id / project_id / label / content / created_by / created_at）、3 条 RLS 策略（SELECT / INSERT / DELETE）、RLS 已开启、迁移已登记。
- 路由在线验证：`GET /api/canvases/x/versions` → **401**（鉴权生效）；`GET /api/share/<假 token>/versions` → **404 share_not_found**（请求到达业务层）。
- 正向链路（真 token → 200）**未完成**，原因见「五、阻塞」。

## 二·五、第二批已修（环境 + 3 项）

| commit | 内容 | 验证 |
|---|---|---|
| `450c388` | 服务端 Supabase REST 可走本机代理（Node 22.12 的 undici 不读 `HTTPS_PROXY`） | 带代理起 API：真实 token 的版本列表 / 单版本均 **200** |
| `0317b61` | 画布内放大 2x/4x（AI 编辑弹窗第 6 个模式） | web tsc 0；复用已单测的 `upscaleImage` |
| `3473f9d` | 输入框 @ 画布元素（mention 第 4 类，菜单新增「On Canvas」） | shared 重建后双端 tsc 0；server 105 tests |
| `87c017d` | **导出 PPTX（真文本层）** | 真机 200 / 71,139 bytes / 17 文字层 / zip 内 35 个 `<a:t>`；单测 7 条 |

> 下面「三、真缺」表里的 **1（PPTX）、3（画布内放大）、4（@ 元素）已在第二批做完**，
> 仅 **2（Design Research 后台触发）** 仍未做。

## 三、真缺（原 4 项，现剩 1 项）

| # | 缺口 | 他们的机制 | 我们的现状 | 一句话根因 | 成本 |
|---|---|---|---|---|---|
| 1 | **PPTX 可编辑文字导出** | Slides → `PPTX with editable text` | `decks.ts` 存的是自包含 HTML deck；PPTX 只有**导入**解析（`pptx-layers.ts`），无反向导出；仓库无 pptxgenjs | 交付以「文件下载」为中心，缺「可编辑文档」这一档 | 1–2 天 |
| 2 | Design Research 后台触发 | 用户离开时后台按项目预研，产出带引用 + 情绪板，1/2/4/5 次/天 | `design-research` 工具 + `/api/research` 有，`worker.ts` 里**没有** research 调度 | 调研只是对话内工具，缺「不占用对话」的那一半 | 1 天 |
| 3 | 画布内放大入口 | 画布顶栏 Upscale 选中即用 | `upscale` 只在素材库页（`assets-page` `toolLabels`） | 结构差：能力在、入口在别处 | 半天 |
| 4 | 画布元素引用（@ element） | `@` 可引用画布元素 | mention 三类：model / brand-kit-asset / skill，无 element | 引用体系缺一种对象 | 1 天 |

**刻意不做的对标项**（写在这里，免得下一轮又抄一遍）：
Lovart 的「单次运行 credit 上限」——我们一次委托固定产出一张图，上限就是常数伪装成控件；
把 `creditsSpent` 显示到历史里才是真需求（已在 `5c533c9` 做掉）。

另有 2 条「做了但没通」：
- Canva 连接器缺 `CANVA_CLIENT_ID`（`.env.local` 无此键），自动刷新链路死，只能手贴 token。
- `read_local_folder` 工具需 `LOOMIC_DOCS_ROOT` 才注册，当前未设 → 「资料驱动策划」整条不生效。

## 四、未查证（不进对比表当事实）

原生智能对象 / 调整层 / 蒙版；实时多人协同（只确认到异步评论 + 同链接版本）；画布上限（元素数 / 单文件体积 / 最大像素）；
REST API 端点 / 鉴权 / 限流 / 单价；外部连接器（Figma / Canva / Slack 均无官方页）；
**导出是否计费、多尺寸派生是否免费**（官方全无表述，此前「明说不计费」的说法不成立）；CMYK / 300DPI；
审批状态机（不存在，`/tools/design-approvals` 是内容生成页）；Team 席位权限；单次任务积分硬顶；
Free 档「30/d」含义；Word 导出（features 文案提到、导出文档没有）。

## 五、阻塞（环境，不是代码）

**这台机器上 Node 侧到 Supabase REST 连不通**：`fetch` 直接 `ECONNRESET`；`curl` 不加代理 HTTP 000，
加 `-x http://127.0.0.1:7890` 则 200。pg（pooler 5432）正常。Node 22.12 的 undici **不读** `HTTPS_PROXY`，
`NODE_USE_ENV_PROXY=1` 在 22.12 上尚未生效。

后果：本地起 API 后，分享页与版本接口读库全部失败 → 对**真实存在的 token** 也返回 `share_not_found`。
也就是说**本机 web/API 的分享链路目前依赖代理才能用**，值得单独查一次（是一直如此，还是网络策略变了）。

要在本机做完端到端验证，二选一：
1. 给服务端 `fetch` 装代理（undici `ProxyAgent`，或 supabase-js `global.fetch`）——改代码；
2. 换一台不走这条限制的机器 / 网络跑一次「发布 → 回看」。

## 六、施工顺序（按性价比）

1. PPTX 导出（1–2 天，交付硬缺口）
2. 画布内放大入口（半天，纯 UI 位置）
3. Research 后台调度（1 天，先核 worker）
4. @ 画布元素（1 天，动 schema + UI + 工具参数）
5. 环境：Node → Supabase 代理问题（半天，否则上面每一项都验不了）

---

## 附：Lovart 侧关键数值（供对标，出处见子代理原始抓取）

单次输入上限 10 文件 / 10 元素；Touch Edit 单次最多 10 标记；Brand Kit 档位 5/10/30/100；
巡检 2/4/8/10 次/天；Research 1/2/4/5 次/天；并发 2/4/8/10；订阅 2,000 / 3,500 / 11,000 / 27,000 credits 每月；
Frame 默认 1024×1024；Upscale 2K/4K/8K；视频标准约 5 秒、原生 720p/1080p。
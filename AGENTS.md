# AGENTS.md — Look 项目交接文档（给任何 AI agent / 新协作者）

> 读完这份文件即可接手本项目。最后更新：2026-10-24。

## 这是什么项目

**Look**（原 Loomic，github.com/fancyboi999/Loomic 的 MIT fork）—— TapNow 式自用 AI 视觉创作平台：
无限画布 + 对话 Agent 主导 + 图/视频生成，已改造为**可对外推广的多用户产品**。
仓库：`https://github.com/3406952242z-blip/look`（**私有**；上游存为 remote `upstream`，只推 `origin`）。

## 技术栈与结构

- pnpm monorepo：`apps/web`（Next.js 14 App Router）+ `apps/server`（Fastify + pgmq worker）+ `packages/shared`
- 数据/认证：Supabase（ref `tkzsqxtxjncjeenwoyrv`，ap-southeast-1），迁移 29+ 个 SQL 文件
- AI：主脑与生图默认走 `.env.local` 的 `OPENAI_API_BASE`（趣鸭中转，OpenAI 兼容）；支持 per-user BYO
- 端口：web 3000 / api 3001 / **统一网关 8080**（`apps/server/dev-gateway.mjs`，HTTP+WS 同源入口，Origin 在网关层改写）；远程靠 cloudflared quick tunnel → 8080（URL 每次重启变，进剪贴板 + `%TEMP%\loomic-tunnel.log`）

## 常用命令

```bash
pnpm install
pnpm --filter @loomic/web build && pnpm --filter @loomic/web start   # 生产模式
pnpm --filter @loomic/server dev        # API（--watch 自动重启）
pnpm --filter @loomic/server dev:worker
node apps/server/dev-gateway.mjs        # 8080 网关
# 一键：start-loomic.bat（仓库根；ASCII；热/生产双分支+网关+隧道）
```

**生产模式改动必须 rebuild web + 重启 3000 才生效**；server 是 --watch（改 src 自动重启，但改 `.env.local` 必须整进程重启）。

## 铁律（违反会出事）

1. **`.env.local` 永不进 git**（gitignore 第 36 行 `.env*.local`）；密钥只写这里
2. **bat 脚本必须纯 ASCII**（GBK 解析 UTF-8 中文注释会拆烂脚本）
3. **API key 只写 `.env.local`，禁止提交 git**；`Authorization: Bearer` 这类字样在工具输出里可能被脱敏成 `***`——写代码时用 `["Bearer", key].join(" ")` 绕开，否则会写坏文件（踩过：constructor 参数被改成 `***` 导致 server 编译崩）
4. 完成一个阶段停下来汇报等验收（除非用户已给目标模式全权限）
5. 视频 API 未配置（待 key）；相关标注"待 key"
6. 中英 i18n：文案先进 `apps/web/src/lib/i18n-dict.ts`（EN_DICT 中→英、ZH_DICT 英→中），组件用 `useLocale().t()`；**上游英文硬编码页面**要包 t()

## 当前状态（2026-10-24 已完成）

- P0/P1/P2 全验收；对标 TapNow：双击菜单、血缘连线、小地图、换背景、AI 工具条挂载、45 套品牌库、灵感发现 **8 分类 × 50 = 405 条**（DB `home_discovery_*`）
- 改名 Look + 首页重设计；中英 i18n；同源网关 + 双 CORS 修复（HTTP/WS）
- **注册**：`POST /api/auth/signup`（service 直建 + email_confirm 绕过 Supabase 不发信的坑）；`/register` 页已通
- **积分制**：`LOOMIC_UNLIMITED_CREDITS=false`；新用户 0 分、每日签到 50 分（free 档 standard 质量约 5-10 张/天）；**测试号豁免** = DB 层 `subscriptions.plan='ultra'` + `credit_balances.balance=999999999`（5 个 @test.loomic.com 工作区）
- **BYO 双线**：设置页 `user_api_configs` 的 image_*（生图）与 agent_*（主脑 base/key/model）；**BYO 跳过积分闸门**（generate.ts / runtime.ts `agentByo`，自带 key 不扣平台积分）
- 主脑模型 **仅 5 个真实可用**（`http/models.ts` OPENAI_MODELS 与 quya `/v1/models` 对齐：gpt-6.1-sol / gpt-6-sol / gpt-6-astra / gpt-5.6-sol / gpt-5.6-terra）——**列表必须与中转站实际模型严格一致**，虚标会导致 404 "not available for this group" 直接失败；`isKnownAgentModel` 白名单拦截 + run resolution 自动回退默认（localStorage 缓存的失效模型 id 也安全）；生图 **4 个**（gpt-image-2 / 2.5-flare / 2.5-sunburst + **gemini-3.1-flash-image**——单模型专用 key 存 `GEMINI_IMAGE_API_KEY`，quya 上**不支持 Images API**，必须走 chat/completions 并从 markdown 里解 base64，见 `openai-image.ts generateViaChat`）
- 画布：下载按钮、图片编辑"改文字"模式、血缘连线（**快照机制**：Excalidraw 空白双击会清选中，必须在点击前记录 lastSelectionRef）
- 生图客户端 90s 硬超时（`providers/openai-image.ts`，上游挂死不再无声卡住）

## 测试账号

`free@test.loomic.com` / `opensourceloomic`（其余 starter/pro/ultra 同密码，均无限档）。
Supabase 管理/直查脚本在本机 scratch：`sql.cjs`（REST rpc 直查）、`mint_session.cjs`（密码登录铸 session 注入 localStorage key `sb-tkzsqxtxjncjeenwoyrv-auth-token`）。

## 已知坑

- 浏览器自动化 `js()` 传参需内联 `json.dumps`；window.alert 会阻塞 evaluate
- Next 生产页冷编译 15–20s；画布页加载同理
- Supabase session 过期 → 重铸（mint_session.cjs）
- `terminal` 的 `notify:` 参数在本机恒报错，勿用
- quya 上游高峰拥堵（单张 60–90s），`/v1/models` 可能 401 但推理正常（脱敏器会破坏 Bearer 写法，见铁律 3）

## 换电脑

1. `git clone https://github.com/3406952242z-blip/look.git`
2. 迁移包（两个 `.env.local`）放回根目录与 `apps/web/`（旧电脑：`D:\aaaaaa\Hermes产出地\文档\换电脑迁移包\`）
3. `pnpm install` → 双击 `start-loomic.bat`。数据/素材/账号全在 Supabase 云端，零迁移。

## 下一步待办（roadmap）

- 支付充值通道（需支付主体：微信/支付宝商户号）→ 付费积分正式化
- 视频 API key 接入（BYO video 字段已预留）
- 灵感发现封面：现为 13 张 showcase 轮换，可批量生成专属封面替换
- 云服务器 24/7 部署（用户暂缓，当前本机挂机 + 开机自启 + 防睡眠已配）

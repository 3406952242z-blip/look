# AGENTS.md — Look 项目交接文档（给任何 AI agent / 新协作者）

> 读完这份文件即可接手本项目。最后更新：2026-10-27。

## Codex 与 Hermes 共享接力（每次任务先读）

- 两边使用同一个项目目录 `D:\aaaaaaaaa\ALOOK`、当前工作分支、代码、项目配置、运行环境及开发规则；Agent、模型和各自的登录状态可以不同。
- 开始工作前，先读 `docs/agent-handoff/LIVE_HANDOFF.md` 和 `docs/agent-handoff/AGENT_SYNC.md`，检查当前分支、HEAD、工作区改动和实际运行状态。代码及实时核验结果优先于可能过期的文档；保留前一个 Agent 的未完成工作。
- 同一工作区同一时刻只安排一个 Agent 写入。写入前运行 `node scripts/agent-sync.mjs status`，确认无人写入后，用 `claim codex` 或 `claim hermes` 登记；结束后用 `release` 和同一 Agent 名称释放。完整命令见共享说明。协作标记只用于提醒，不能代替确认。前一方意外停止时，确认其确已停止后才能接手，不因时间过去就假定可以接手。需要真正同时改代码时，另用隔离工作区、分支及端口，并协调共享数据库和 Worker。
- 开始任务、完成每个小步骤、开始耗时工作前及交接前，及时更新 `LIVE_HANDOFF.md`：目标、已完成、未完成、下一个具体文件与动作、验证结果、正在运行的进程及阻塞项；未验证的内容写明未验证。额度突然用完时，接手方以最后保存的文件和未提交改动为准，不能假定聊天中未写下的内容已同步。
- 项目规则、任务卡、状态输出和 Git 提交均不得包含密钥、密码、令牌、环境变量值或私密聊天。项目环境文件继续留在本机受保护位置，禁止提交。
- 较长或多步骤的任务完成并进行适当验证后，Agent 应主动检查本任务改动、更新接力状态，将确认属于本任务且可入库的文件提交并推送到 `origin` 的当前开发分支，无需再次询问。核对远端和分支，保留其他人的未完成改动，不提交密钥或本机环境文件，不强推，也不擅自推送或合并到 `main`。提交、推送或验证受阻时，在任务卡和回复中说明具体原因及未同步状态。
- 本机同目录的保存内容立即共享；云端只包含实际提交并成功推送的内容，忽略的本机配置不会因此上传。勿覆盖未提交改动、强制重置或直接合并 main。插件及账号权限按各自 Agent 单独核实，不复制凭据或假设能力相同。
- 涉及 PostgreSQL 查询、架构或配置时，读取项目中的 `.agents/skills/supabase-postgres-best-practices/SKILL.md` 并遵守；Hermes 是否已启用该共享项目技能须单独核实。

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

## 批量内容管道（2026-10-28 新增，脚本入库）

内容表（`home_discovery_cases` / `home_example_examples`）的填充走 `scripts/content/`，不再依赖仓库外的 scratch 目录（旧脚本丢失过一次）：

```bash
cd scripts/content
# 灵感发现某分类：内容 JSON → 生图 → 传 project-assets/discovery-covers/ → upsert
node --env-file=../../.env.local gen-discovery.mjs <categoryKey> content-<categoryKey>.json
# 示例区双语重写 + 预览图（写 title / prompt / image_urls / input_mentions）
node --env-file=../../.env.local gen-examples.mjs content-examples.json
# 登录态 RLS 校验（建临时号→登录→带 token 查→删号，只打计数）
node --env-file=../../.env.local verify-rls.mjs
```

规则与坑：
- **内容先于像素**：文案全写进 JSON 并复核再批量生图；改 prompt 比重画 100 张便宜。
- **幂等断点续跑**：id 固定为 `<category>-NN`，已有 cover/自有 asset 的行自动跳过；每项追加一行 `state/<job>.jsonl`，重跑不重复计费。
- **限流按模型不按账号**：`qwen-image-2.0-pro` 会 `Throttling.RateQuota`，同 key 的 `2.1-pro / 2.0 / z-image-turbo` 正常。用 `IMG_MODEL` 切，`GAP_MS` 调间隔，`LIMIT`/`START` 分批。
- **长任务必须脱离进程树**：`node` 从 Hermes 后台直跑会 `stdin is not a tty` 秒退 → `powershell Start-Process -WindowStyle Hidden -FilePath cmd -ArgumentList '/c','cd /d ... && node ... >> run.log 2>&1'`。
- `scripts/content/state/` 已 gitignore，不要提交。

## 邮件发送池（2026-10-28）

`apps/server/src/email/smtp-pool.ts`：`POST /api/auth/send-code` 经此发送。单账号沿用 `SMTP_HOST/PORT/USER/PASS/FROM`；要多号轮换就在 `.env.local` 配 `SMTP_ACCOUNTS`（JSON 数组），可选 `SMTP_DAILY_LIMIT`（默认 40）、`SMTP_COOLDOWN_MS`（默认 10 分钟）。策略：最少使用优先 + 日上限 + 失败冷却 + 发送失败自动 failover 到下一账号，全挂才抛错。7 项单测在 `smtp-pool.test.ts`。

## 铁律（违反会出事）

1. **`.env.local` 永不进 git**（gitignore 第 36 行 `.env*.local`）；密钥只写这里
2. **bat 脚本必须纯 ASCII**（GBK 解析 UTF-8 中文注释会拆烂脚本）
3. **API key 只写 `.env.local`，禁止提交 git**；`Authorization: Bearer` 这类字样在工具输出里可能被脱敏成 `***`——写代码时用 `["Bearer", key].join(" ")` 绕开，否则会写坏文件（踩过：constructor 参数被改成 `***` 导致 server 编译崩）
4. 完成一个阶段停下来汇报等验收（除非用户已给目标模式全权限）
5. 视频 API 未配置（待 key）；相关标注"待 key"
6. 中英 i18n：文案先进 `apps/web/src/lib/i18n-dict.ts`（EN_DICT 中→英、ZH_DICT 英→中），组件用 `useLocale().t()`；**上游英文硬编码页面**要包 t()

## 本机恢复状态（2026-10-27）

- 完整仓库恢复至 `D:/aaaaaaaaa/ALOOK`，在 `recovery/windows-dev-20261027` 继续开发。
- 当前统一入口 `http://localhost:8080`；web 3000、API 3002（保留占用 3001 的 ADB）、独立 Worker，已启动开发模式。
- 完整构建与类型检查通过，现有测试 118 项通过；登录、旧画布两张图片和 WebSocket 已验证，24 份画布内容及时间指纹未变。
- 配置与证书已安全恢复，修正旧电脑路径；付费生成、视频、发信本轮未测试。
- 具体修正、开发命令与验证边界见 `docs/agent-handoff/RECOVERY_VALIDATION_2026-10-27.md`。

## 当前状态（2026-10-26 最新）

### 本轮完成（2026-10-26，全部已部署）
- **look 品牌视觉 v2「取景之眼」**：四角取景框 + 黄绿(#C9E545)对焦刻度 + 纯黑瞳孔 + 黄绿高光（无渐变，单色可印刷、亲和）；已替换 `public/logo.svg`、`favicon.svg`、`icons/loomic-logo.tsx`（LoomicLogo/Inverted/LookWordmark）、加载屏、落地页导航（floating-nav 删内联旧 SVG 改组件）
- **左侧栏升级**：图标+文字标签（t 双语）+ hover 介绍卡片（NavItem.description/En）+ active 黄绿描边胶囊
- **示例区/灵感发现全双语**：`input_mentions` jsonb 存 `{prompt_zh, title_en, mentions, guide}`；映射层兼容 legacy 数组与对象两种形态；填充按 locale 选（home 页 handleExampleSelect）
- **分类业务化**：示例区 7 类（精选/设计/**品牌设计**/**包装设计**/插画与艺术/电商与社媒/影视与视频）；灵感发现 **10 类**（新增包装设计、电商与社媒）
- **内容提质**：品牌设计 52 条 + 包装设计 6 条全新双语高质量提示词（示例区，REST 写入）；灵感发现品牌设计 **51 封面**按案例提示词 qwen-image-2.0-pro 重生成（2 张失败待补，脚本 `scratch/gen_discovery_covers.cjs`，SKIP/LIMIT env 分批，429 退避）
- **千问大脑接入**：`models.ts` DASHSCOPE_MODELS 4 个（qwen3.8-max / qwen3.8-flash / deepseek-v4-pro-0813 / glm-5.3，均实测 200；kimi 未激活已排除）；runtime `dashscope:` 前缀路由 → 换 openAIApiBase 为 compatible-mode + `QWEN_IMAGE_API_KEY`，剥前缀交 OpenAI SDK
- **API 设置页重构**（`my-api-section.tsx`）：协议说明 + 分组卡片（Agent 大脑/图片可填，视频/3D/音频"即将支持"）+ 双语；**修复脱敏器把 `apiKey: ***` 注入源码的破坏（3 处）
- **邮箱验证码注册**：表 `email_verification_codes`（RLS 锁死，仅 service 可读写）；`POST /api/auth/send-code`（60s 限频、10 分钟有效、SMTP 发送）；signup 强制校验 6 位码（5 次错锁）；前端 register-form 验证码输入+60s 倒计时按钮；**SMTP 未配置时 send-code 返回 503**——在 .env.local 填 `SMTP_HOST/PORT/USER/PASS`（QQ/163 授权码即可）后生效；`EMAIL_CODE_DEV=true` 时码打 server 日志（仅本地调试）
- **Logo 物料引导**：`components/logo-mockup-guide.tsx`——"把 Logo 放到一切物料上"案例点击后弹引导（① 上传 logo ② 物料多选 chips ③ 风格 → 合成完整 prompt 填入输入框，logo 文件进聊天附件）；案例 `id=105ebdf9` input_mentions.guide="logo-mockup" 标记驱动
- **多用户隔离实测结论**：starter/pro 跨账号实测只见各自 project/canvas/chat（RLS+workspace 隔离全部正确）；"看到别人图"= 共享测试账号所致，新用户应自行注册（/register 已通验证码流程）
- **git 免弹窗**：`gh auth setup-git` 已配（gh keyring token 做 git 凭证），push 零交互
- **云端交付物桶**：Supabase storage `deliverables`（public），`D:\aaaaaa\Hermes产出地` 同步上传（脚本 `scratch/upload_deliverables.cjs`），URL 前缀 `https://tkzsqxtxjncjeenwoyrv.supabase.co/storage/v1/object/public/deliverables/<相对路径>`

### 历史状态（2026-10-24）

- P0/P1/P2 全验收；对标 TapNow：双击菜单、血缘连线、小地图、换背景、AI 工具条挂载、45 套品牌库、灵感发现 **8 分类 × 50 = 405 条**（DB `home_discovery_*`）
- 改名 Look + 首页重设计；中英 i18n；同源网关 + 双 CORS 修复（HTTP/WS）
- **注册**：`POST /api/auth/signup`（service 直建 + email_confirm 绕过 Supabase 不发信的坑）；`/register` 页已通
- **积分制**：`LOOMIC_UNLIMITED_CREDITS=false`；新用户 0 分、每日签到 50 分（free 档 standard 质量约 5-10 张/天）；**测试号豁免** = DB 层 `subscriptions.plan='ultra'` + `credit_balances.balance=999999999`（5 个 @test.loomic.com 工作区）
- **BYO 双线**：设置页 `user_api_configs` 的 image_*（生图）与 agent_*（主脑 base/key/model）；**BYO 跳过积分闸门**（generate.ts / runtime.ts `agentByo`，自带 key 不扣平台积分）
- 主脑模型 **仅 5 个真实可用**（`http/models.ts` OPENAI_MODELS 与 quya `/v1/models` 对齐：gpt-6.1-sol / gpt-6-sol / gpt-6-astra / gpt-5.6-sol / gpt-5.6-terra）——**列表必须与中转站实际模型严格一致**，虚标会导致 404 "not available for this group" 直接失败；`isKnownAgentModel` 白名单拦截 + run resolution 自动回退默认（localStorage 缓存的失效模型 id 也安全）；生图 **4 个**（gpt-image-2 / 2.5-flare / 2.5-sunburst + **gemini-3.1-flash-image**——单模型专用 key 存 `GEMINI_IMAGE_API_KEY`，quya 上**不支持 Images API**，必须走 chat/completions 并从 markdown 里解 base64，见 `openai-image.ts generateViaChat`）
- 画布：下载按钮、图片编辑"改文字"模式、血缘连线（**快照机制**：Excalidraw 空白双击会清选中，必须在点击前记录 lastSelectionRef）
- 生图客户端 90s 硬超时（`providers/openai-image.ts`，上游挂死不再无声卡住）

## 测试账号

`free@test.loomic.com`（测试账号；密码仅从本人受保护凭据获取，不写入交接文档或日志）。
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

- **SMTP 扩容**：轮换池代码已完成（多号只需配 `SMTP_ACCOUNTS`，见上）；实际多注册几个邮箱号即可扩容，或切阿里云 DirectMail（免费 2000 封/月）
- **云服务器 24/7 部署**（用户计划中：先多号轮换，后上服务器；当前本机挂机方案继续）
- **灵感发现其余 9 类**：封面齐全无缺失；`packaging-design` / `ecommerce-design` 两个空分类已于 2026-10-28 各补 50 条案例 + 封面。其余 8 类的「封面按提示词重生成」仍可选做（纯提质，需付费生图）
- ~~示例区其余分类双语提示词重写~~：2026-10-28 已完成（5 类各 6 条，含新预览图）
- 支付充值通道（需支付主体：微信/支付宝商户号）→ 付费积分正式化
- 视频 API key 接入（BYO video 字段已预留；设置页视频/3D/音频卡片现为"即将支持"占位）
- 云服务器 24/7 部署（用户暂缓，当前本机挂机 + 开机自启 + 防睡眠已配）

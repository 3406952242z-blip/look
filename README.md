<p align="center">
  <img src="apps/web/public/logo.svg" alt="Look Logo" width="80" />
</p>

<h1 align="center">
  Look
</h1>

<p align="center">
  Open-source alternative to <b>Lovart</b> / <b>Canva AI</b><br/>
  Canvas-based AI creative workspace — no timeline, no templates, just talk.
</p>

<p align="center">
  <img width="900" src="docs/images/look-app-window.png" alt="Look workspace" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-15-black?logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Fastify-5-000000?logo=fastify" alt="Fastify" />
  <img src="https://img.shields.io/badge/LangGraph-1.2-1C3C3C?logo=langchain&logoColor=white" alt="LangGraph" />
  <img src="https://img.shields.io/badge/Supabase-PostgreSQL-3FCF8E?logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/Excalidraw-Canvas-6965DB?logo=excalidraw&logoColor=white" alt="Excalidraw" />
  <img src="https://img.shields.io/badge/Turborepo-Monorepo-EF4444?logo=turborepo&logoColor=white" alt="Turborepo" />
  <img src="https://img.shields.io/badge/pnpm-10-F69220?logo=pnpm&logoColor=white" alt="pnpm" />
</p>

<p align="center">
  <img width="900" src="docs/images/look-example.png" alt="Generated result" />
</p>

---

## 💡 Look 是什么

CapCut 刚推出了 Video Studio——基于画布的 AI 视频制作空间，Lovart 做的是 AI 设计 Agent，Canva 也在往 AI 方向猛推。这类产品的共同点：闭源、数据不在你手里、定价你说了不算。

Look 做的是同一件事，但完全开源。你在无限画布上跟 AI 对话，它直接生成图片、视频，摆好位置，调好样式。不需要时间轴，不需要模板，不需要学 prompt 工程。说"把左边那张换成暖色调"，AI 就懂了。

从构思、角色设定、故事板、场景生成、细节打磨到导出——整个创作流程在一个画布上完成。底层是 LangGraph 驱动的 Agent，接了 Google Gemini / Vertex AI / OpenAI / Replicate 十几个模型（包括 Veo 3.1、Kling、Seedance、Sora 等），图片视频都能生。

开源，可以自己部署，数据全在你手里。

<p align="center">
  <img width="900" src="docs/images/look-pricing.png" alt="Pricing" />
</p>

---

## 🖥️ 桌面版：一个安装包，全程离线

不想配 Supabase、不想租服务器？**Look 有桌面安装包**：双击安装，本地自动拉起 PostgreSQL + PostgREST + API + 界面，作品存在你自己的硬盘上，断网也能打开继续改。

<p align="center">
  <img width="900" src="docs/images/look-app-window.png" alt="Look 桌面版主界面" />
</p>

- **零云端依赖**：`apps/desktop/runtime/` 在本地起一套单用户栈。网关用 `/rest/v1`、`/storage/v1`、`/auth/v1` 三个前缀复刻 Supabase 接口（监听 54321），前端代码一行不改就能跑。
- **数据在你机器上**：Windows 下在 `%APPDATA%\Look\data` —— `pg/`（数据库）、`storage/`（作品文件）、`logs/`（日志）。卸载不会删你的作品。
- **首次启动自动建号登录**，没有注册流程；想换回登录表单，手动退出一次即可。
- **唯一还需要联网的**：模型 API key。生图/生视频必须调云端模型，这部分绕不过去。

**第一次使用：填一个模型 key**

装好打开，画布就能用（项目、生成画布、导出、本地 AI 对话都不需要 key），只有生图/生视频要你自己配一个服务商。第一次启动会在下面这个位置自动生成一份带注释的配置模板：

```
%APPDATA%\Look\data\env.local
```

打开它，把 key 填在对应位置（三选一，阿里云百炼最省事），保存后重启应用：

```bash
# ① 阿里云百炼 DashScope —— https://bailian.console.aliyun.com
QWEN_IMAGE_API_KEY=你的key

# ② 任意 OpenAI 兼容网关 / 官方
# OPENAI_API_KEY=你的key
# OPENAI_API_BASE=https://api.openai.com/v1

# ③ Google Gemini
# GEMINI_IMAGE_API_KEY=你的key
```

> 这个文件只在你本机，不会上传也不会进版本库。卸载应用时它会被保留，重装接着用。

**下载**：从 [Releases](../../releases) 取最新的 `Look-Setup-*.exe`（Windows x64，安装包约 300 MB）。

自己打包（Windows）：

```bash
pnpm install
node scripts/build-desktop.mjs              # 构建 standalone 前端（必须前台跑，需要 TTY）
node scripts/prepare-desktop-resources.mjs  # 收拢运行时资源
pnpm --filter @loomic/desktop exec electron-builder --win --x64
```

产物在 `dist-desktop/`：NSIS 安装包 + `win-unpacked` 免安装目录。构建脚本和运行时全部进仓库，没有隐藏步骤。

## 🧭 走一遍

<table>
<tr>
<td width="50%"><img src="docs/images/look-app-window.png" alt="首页" /><br/><sub><b>首页</b> —— 一句话起手。挑一个技能，或者直接说要什么。</sub></td>
<td width="50%"><img src="docs/images/look-projects.png" alt="项目" /><br/><sub><b>项目</b> —— 每个项目一块画布，生成的东西都留在里面，不散落。</sub></td>
</tr>
<tr>
<td><img src="docs/images/look-canvas.png" alt="画布" /><br/><sub><b>画布</b> —— 无限画布 + 右侧对话。AI 能看图、能排版、能照品牌规范改。</sub></td>
<td><img src="docs/images/look-brand.png" alt="品牌套件" /><br/><sub><b>品牌套件</b> —— 配色、字体、版式一次定死，新项目直接套。</sub></td>
</tr>
<tr>
<td><img src="docs/images/look-skills.png" alt="技能" /><br/><sub><b>技能</b> —— 29 个预置工作流：品牌手册、中文排版检查、电商主图、分镜镜头语言……说清要什么就出图。</sub></td>
<td><img src="docs/images/look-pricing.png" alt="套餐" /><br/><sub><b>套餐</b> —— 五档额度。自己部署时额度全部解锁，不连作者的账。</sub></td>
</tr>
</table>

## ✨ Features

🗣️ **对话式画布设计**
- 在无限画布上和 AI 对话，直接生成、编辑、排版
- 多轮对话迭代，说"把左边那张图换成暖色调"就行
- Agent 看得懂画布上下文，知道你在说哪个元素

🖼️ **图片生成（15+ 模型）**
- Google Imagen 4 / Gemini Image / Vertex AI
- OpenAI DALL-E 3 / GPT Image
- Replicate: Flux Kontext, SDXL, Recraft, Seedream...
- 填自己的 API Key，按需组合

🎬 **视频生成**
- Google Veo 3.1 / 3.0 / 2.0（文生视频、图生视频）
- Replicate: Kling, Seedance, Wan, Sora, Hailuo...
- 支持原生音频生成

🎨 **无限画布**
- 基于 Excalidraw，自由拖拽、缩放、分层
- AI 生成的素材直接落在画布上，不用手动导入
- 导出、截图、分享

🏷️ **Brand Kit**
- 设定品牌色、字体、Logo
- AI 生成时自动遵循品牌规范
- 集成 Google Fonts

💰 **积分 & 付费**
- 内置积分系统，按量计费
- LemonSqueezy 订阅集成
- 免费用户每天有基础额度

🧩 **可扩展技能系统**
- Markdown 定义 workspace 技能
- 按项目扩展 Agent 能力

---

## 🏗️ Architecture

```
┌─────────────┐     WebSocket / REST      ┌─────────────────┐
│   Next.js   │ ◄──────────────────────►  │  Fastify API    │
│   Frontend  │                           │  + LangGraph    │
│  (Vercel)   │                           │  Agent (Railway) │
└─────────────┘                           └────────┬────────┘
                                                   │ PGMQ
                                          ┌────────▼────────┐
                                          │    Worker(s)     │
                                          │  Image / Video   │
                                          │  Generation      │
                                          │  (Railway)       │
                                          └────────┬────────┘
                                                   │
                                          ┌────────▼────────┐
                                          │    Supabase      │
                                          │  PostgreSQL      │
                                          │  Auth / Storage  │
                                          └─────────────────┘
```

| Component | Tech | Role |
|-----------|------|------|
| **Frontend** | Next.js 15 + React 19 + Tailwind CSS 4 | Canvas UI, chat panel, workspace |
| **API Server** | Fastify 5 + LangGraph | Agent runtime, WebSocket, REST API |
| **Worker** | Node.js poll-based consumer | Async image/video generation jobs |
| **Database** | Supabase (PostgreSQL) | Data, auth, storage, job queue (PGMQ) |
| **Canvas** | Excalidraw 0.18 | Infinite canvas rendering |
| **AI** | LangChain + LangGraph | Agent orchestration, tool calling |
| **Queue** | PGMQ | Reliable async job processing |

---

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Monorepo | Turborepo + pnpm |
| Frontend | Next.js 15 (App Router), React 19, Tailwind CSS 4 |
| Canvas | Excalidraw |
| Backend | Node.js, Fastify 5, TypeScript |
| AI Framework | LangChain 1.2, LangGraph 1.2 |
| LLM Providers | OpenAI, Google Gemini, Google Vertex AI |
| Image Generation | Imagen, DALL-E, Replicate (13+ models) |
| Video Generation | Google Veo 3.x, Replicate (Kling, Sora, Seedance, etc.), Metaso MiniMax H3 |
| Database | PostgreSQL (Supabase) |
| Auth | Supabase Auth (Magic Link + OAuth) |
| Storage | Supabase Storage (S3-compatible) |
| Queue | PGMQ (PostgreSQL native) |
| Payments | LemonSqueezy |
| Linting | Biome |
| Testing | Vitest |

---

## 🆚 这个 fork 在原版之上做了什么

> 上游项目：[fancyboi999/Loomic](https://github.com/fancyboi999/Loomic)（MIT）。地基是他们的，建议同时给原版一个 star。

如果你正在两个仓库之间做选择，这张表就是全部答案：

| 方面 | 本仓库的做法 |
| --- | --- |
| **画布存储** | 图片字节存进 Supabase Storage，文档里只留 `oss://` 标记，打开时才换成限时签名 URL。五十张图的画布不再把几 MB base64 塞进浏览器。 |
| **可交付导出** | 分层 **PSD**、**文字转曲的 SVG**（接收方不需要装字体）、**PDF**，以及 ZIP 批量导出。 |
| **Canva 连接器** | 设计经 PPTX 往返，图层再解析回画布。 |
| **自托管字体** | 一套 OFL 字体由 API 提供，导出时按需做字形子集化，不同机器上输出一致。 |
| **套餐配额闸门** | 项目数与品牌套件数在服务端 `plan-limits.ts` 拦截，HTTP 接口和 Agent 工具撞的是同一堵墙——只在前端做的限制不算限制。 |
| **兑换码** | 在生成码流程之上加了积分兑换。 |
| **中英运行时切换** | 字典以中文原文为 key，新增文案必须双侧补齐。 |
| **自己的埋点** | 一张 `analytics_events` 表、一个任何异常都回 `204` 的批量 `POST /api/events`（埋点绝不影响主流程）、`scripts/funnel.mjs` 一屏打印漏斗。不引第三方 SDK，不需要 cookie 同意书。 |

### 📖 深入阅读

- [从 base64 到对象存储：一次画布数据模型的改造](docs/blog/canvas-storage-architecture.md) — storage-first 改造、两套写入约定打架、以及三个"不报错"的坑（PostgREST 静默 0、RLS 假空表、`undefined` 字段被 JSON 吞掉）

## 🚀 Getting Started

### Prerequisites

- **Node.js** >= 20
- **pnpm** >= 10 (`npm install -g pnpm`)
- **Supabase CLI** (`brew install supabase/tap/supabase`)
- A [Supabase](https://supabase.com) project (free tier works)
- At least one AI API key (Google or OpenAI)

### 1. Clone & Install

```bash
git clone https://github.com/3406952242z-blip/look.git
cd look
pnpm install
```

### 2. Set Up Supabase

Create a Supabase project at [supabase.com](https://supabase.com), then apply migrations:

```bash
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

This creates all required tables, RLS policies, storage buckets, and the PGMQ job queue.

### 3. Configure Environment

```bash
cp .env.example .env.local
```

Edit `.env.local` with your credentials:

```bash
# ── Required: Supabase ──────────────────────────────────────
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
SUPABASE_DB_URL=postgresql://postgres:pw@db.your-project.supabase.co:5432/postgres
SUPABASE_PROJECT_ID=your-project-ref
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key

# ── Required: At least one AI provider ──────────────────────
LOOMIC_AGENT_MODEL=google:gemini-2.5-flash     # or openai:gpt-4o
GOOGLE_API_KEY=your-google-api-key             # for Gemini + Imagen + Veo
# OPENAI_API_KEY=your-openai-key               # alternative: OpenAI provider

# ── Optional: More generation providers ─────────────────────
# REPLICATE_API_TOKEN=                          # 13+ image/video models
# METASO_API_KEY=                               # MiniMax H3 video
# METASO_API_BASE=https://metaso.cn/api/minimax/
# GOOGLE_VERTEX_PROJECT=                        # Vertex AI (service account)
# GOOGLE_VERTEX_LOCATION=global                 # global for image/LLM
# GOOGLE_VERTEX_VIDEO_LOCATION=us-central1      # us-central1 for video
# GOOGLE_APPLICATION_CREDENTIALS=               # path to SA JSON
```

The database URL above is a direct connection and requires IPv6. If your network does not support IPv6, copy the **Session pooler** URI (port 5432) from your Supabase project's **Connect** dialog into `SUPABASE_DB_URL`. Its host and username differ from the direct connection. Leave `SUPABASE_JWT_SECRET` empty for remote token verification, or set it to a single public JWK object (not a JWKS `{"keys":[...]}` object).

Next.js reads `apps/web/.env.local` separately. Copy `apps/web/.env.local.example` to that path, then set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to the same public values as the root `.env.local`. Leave `NEXT_PUBLIC_SERVER_BASE_URL` **empty** — the browser then calls the same origin through the dev gateway on port 8080, which keeps phone, LAN and domain access working. Only set it when the web app and the API genuinely live on different hosts (e.g. `https://your-api.up.railway.app`). Hard-coding `http://localhost:3002` there makes every device except the dev machine try to reach its *own* localhost, which is the single most common "works on my machine" failure in this setup.

Google sign-in needs separate OAuth credentials; `GOOGLE_API_KEY` is only for AI models. To enable the **Continue with Google** button, create a **Web application** OAuth client in Google Auth Platform. Set `http://localhost:3000` as an authorized JavaScript origin and `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback` as an authorized redirect URI. Add the client's ID and secret under **Supabase Dashboard → Authentication → Sign In / Providers → Google**, then enable the provider. In **Authentication → URL Configuration**, allow `http://localhost:3000/auth/callback` as a redirect URL. You can use the seeded placeholder accounts without configuring Google OAuth — the password is whatever you passed as `SEED_PASSWORD`.

> **Note**: See [Environment Variables Reference](#environment-variables-reference) for the full list.

### 4. Local Development Accounts (optional)

To click through paid-plan features on your own machine, create four placeholder accounts in **your own** Supabase instance. You supply the password — the script exits if you don't:

```bash
SEED_PASSWORD='pick-something-long' pnpm seed
```

| Email | Plan | Ledger credits |
|-------|------|----------------|
| `free@test.loomic.com` | Free | 50 |
| `starter@test.loomic.com` | Starter | 1,200 |
| `pro@test.loomic.com` | Pro | 5,000 |
| `ultra@test.loomic.com` | Ultra | 15,000 |

**These are not free credits from this project.** What the `Credits` column actually is:

- A row written into *your* `credit_balances` table with *your* service-role key. It is bookkeeping — nobody funded it.
- Every generation those accounts run is billed to **the AI provider key you put in `.env.local`**. This repo ships no keys and never falls back to anyone else's account.
- We do not run, host, or pay for your instance, and there is no official hosted demo to test against.

> ⚠️ **Do not run `pnpm seed` on an instance reachable from the internet.** These accounts skip payment entirely, and this file tells the world exactly which tiers they get. Keep it on `localhost`.

Use **password sign-in** on `/login` with the password you chose. The login-link option only works for an email account that already exists; use `/register` to create a new account.

### 5. Start Development

```bash
pnpm dev
```

This starts all services simultaneously:

| Service | URL | Description |
|---------|-----|-------------|
| Web | http://localhost:3000 | Next.js frontend |
| API Server | http://localhost:3002 | Fastify API + WebSocket |
| Worker | — | Background job processor |

Open http://localhost:3000 and start creating!

---

## ☁️ Deployment

本项目有四个进程（web / api / worker / gateway），**不是单体应用**——这一点决定了它能怎么部署。完整步骤见 **[docs/self-hosting.md](docs/self-hosting.md)**，这里只讲关键判断。

| 部分 | 能部署到哪 | 注意 |
| --- | --- | --- |
| web（Next.js） | Vercel 或其他 Node 托管 | 需要 SSR，**不能**用静态导出（没有 `out` 目录） |
| api + worker | 任何能跑长驻 Node 进程的地方（Railway / Fly / VPS / Docker） | 这是**两个入口文件**，靠启动命令区分，不是靠环境变量切换 |
| 数据库 / 存储 / 认证 | Supabase | 迁移统一走 `scripts/apply-migration.mts` |

`apps/server/Dockerfile` 是 api 和 worker 共用的镜像，区别只在最后跑哪个入口：

```bash
# api
node --env-file=/app/.env --import tsx ./src/server.ts

# worker（必须常驻）
node --env-file=/app/.env --import tsx ./src/worker.ts
```

### 部署前必查三件事

1. `apps/web/.env.local` **只**放 `NEXT_PUBLIC_*`；`service_role` key 写进去等于公开整个数据库
2. 单端口反代模式下 `NEXT_PUBLIC_SERVER_BASE_URL` 必须留空，写死 `localhost` 会让所有非本机设备登录失败
3. worker 挂了不会报错，只表现为「图一直生成中」。用 pm2 / systemd 管住它

---

## ⚡ Worker Scaling

Each worker polls PGMQ and processes jobs concurrently. PGMQ guarantees exactly-once delivery.

```bash
# Local: start multiple workers
pnpm --filter @loomic/server dev:workers:2   # 2 workers (6 concurrent jobs)
pnpm --filter @loomic/server dev:workers:3   # 3 workers (9 concurrent jobs)
```

| Variable | Default | Description |
|----------|---------|-------------|
| `WORKER_CONCURRENCY` | `3` | Jobs per worker instance |
| `WORKER_IMAGE_CONCURRENCY` | `3` | Image generation slots |
| `WORKER_VIDEO_CONCURRENCY` | `2` | Video generation slots |
| `WORKER_POLL_INTERVAL_MS` | `2000` | Queue poll interval (ms) |
| `WORKER_ID` | random | Worker instance identifier |

On Railway, scale by adding more worker service replicas.

---

## 📂 Project Structure

```
look/
├── apps/
│   ├── web/                    # Next.js 15 frontend
│   │   ├── src/
│   │   │   ├── app/            #   App Router pages (workspace, canvas, auth, pricing)
│   │   │   ├── components/     #   React components (canvas, chat, credits, auth)
│   │   │   ├── hooks/          #   Custom React hooks
│   │   │   └── lib/            #   Client utilities & API helpers
│   │   └── public/             #   Static assets
│   │
│   └── server/                 # Fastify API + Worker
│       ├── src/
│       │   ├── agent/          #   LangGraph agent, tools, prompts
│       │   ├── generation/     #   Image & video generation providers
│       │   │   └── providers/  #     Google, OpenAI, Replicate, Vertex AI, Volces
│       │   ├── features/       #   Domain services
│       │   │   ├── credits/    #     Credit system & tier guard
│       │   │   ├── payments/   #     LemonSqueezy integration
│       │   │   ├── jobs/       #     PGMQ job queue & executors
│       │   │   ├── canvas/     #     Canvas CRUD
│       │   │   ├── chat/       #     Chat threads & messages
│       │   │   └── brand-kit/  #     Brand kit management
│       │   ├── http/           #   REST route handlers
│       │   ├── ws/             #   WebSocket handlers
│       │   ├── config/         #   Environment config loader
│       │   └── queue/          #   PGMQ client
│       └── Dockerfile          #   Multi-stage Docker build
│
├── packages/
│   ├── shared/                 # Shared types, contracts, credit config
│   ├── config/                 # Shared configuration
│   └── ui/                     # Shared UI components
│
├── skills/                     # Extensible workspace skills
│   ├── canvas-design/          #   Canvas design guidance
│   └── json-image-prompt/      #   Image prompt templates
│
├── supabase/
│   └── migrations/             # Database migrations (53 files)
│
├── .env.example                # Environment template
├── turbo.json                  # Turborepo config
├── pnpm-workspace.yaml         # pnpm workspace definition
└── package.json                # Root scripts
```

---

## 🔐 Environment Variables Reference

### Required

| Variable | Description |
|----------|-------------|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_ANON_KEY` | Supabase anonymous key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key (server-only) |
| `SUPABASE_DB_URL` | PostgreSQL connection string (for PGMQ) |
| `SUPABASE_PROJECT_ID` | Supabase project reference ID |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase URL (exposed to frontend) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key (exposed to frontend) |

### AI Providers (at least one required)

| Variable | Description |
|----------|-------------|
| `LOOMIC_AGENT_MODEL` | Agent LLM model (e.g., `google:gemini-2.5-flash`) |
| `GOOGLE_API_KEY` | Google AI API key (Gemini + Imagen + Veo) |
| `OPENAI_API_KEY` | OpenAI API key (GPT + DALL-E) |
| `OPENAI_API_BASE` | Custom OpenAI-compatible endpoint |
| `REPLICATE_API_TOKEN` | Replicate API token (13+ models) |
| `METASO_API_KEY` | Metaso API key (MiniMax H3 video) |
| `METASO_API_BASE` | Optional Metaso H3 V2 base URL (default: `https://metaso.cn/api/minimax/`) |

### Google Vertex AI (optional)

| Variable | Description |
|----------|-------------|
| `GOOGLE_APPLICATION_CREDENTIALS` | Path to service account JSON |
| `GOOGLE_VERTEX_PROJECT` | GCP project ID |
| `GOOGLE_VERTEX_LOCATION` | Region for image/LLM (`global`) |
| `GOOGLE_VERTEX_VIDEO_LOCATION` | Region for video (`us-central1`) |

### Payments (optional)

| Variable | Description |
|----------|-------------|
| `LEMONSQUEEZY_API_KEY` | LemonSqueezy API key |
| `LEMONSQUEEZY_STORE_ID` | LemonSqueezy store ID |
| `LEMONSQUEEZY_WEBHOOK_SECRET` | Webhook HMAC secret |
| `LEMONSQUEEZY_VARIANT_*_MONTHLY` | Plan variant IDs (monthly) |
| `LEMONSQUEEZY_VARIANT_*_YEARLY` | Plan variant IDs (yearly) |

### Server & Worker

| Variable | Default | Description |
|----------|---------|-------------|
| `LOOMIC_SERVER_PORT` | `3002` | API server port |
| `LOOMIC_WEB_ORIGIN` | `http://localhost:3000` | Frontend origin (CORS) |
| `LOOMIC_AGENT_BACKEND_MODE` | `state` | Agent persistence (`state` or `filesystem`) |
| `LOOMIC_SKILLS_ROOT` | `../../skills` | Path to skills directory |
| `WORKER_CONCURRENCY` | `3` | Jobs per worker |
| `WORKER_IMAGE_CONCURRENCY` | `3` | Image generation slots |
| `WORKER_VIDEO_CONCURRENCY` | `2` | Video generation slots |
| `GOOGLE_FONTS_API_KEY` | — | Google Fonts API (brand kit) |

---

## 🤖 Supported Models

### Image Generation

| Provider | Models |
|----------|--------|
| Google (API Key) | Imagen 4, Gemini 2.5 Flash Image, Gemini 3 Pro Image |
| Google (Vertex AI) | Gemini 3 Pro Image, Gemini 3.1 Flash Image, Gemini 2.5 Flash Image |
| OpenAI | DALL-E 3, GPT Image 1.5 |
| Replicate | Flux Kontext Pro/Max, SDXL, Recraft V3, Seedream, and more |

### Video Generation

| Provider | Models |
|----------|--------|
| Google (API Key) | Veo 3.1, Veo 3.1 Fast, Veo 3.1 Lite, Veo 3.0, Veo 2.0 |
| Google (Vertex AI) | Veo 3.1, Veo 3.1 Fast, Veo 3.1 Lite, Veo 3.0, Veo 2.0 |
| Replicate | Kling V3, Seedance 1.5, Wan 2.6, Sora 2, Hailuo 2.3, and more |
| Metaso | MiniMax H3（文生视频、首帧/首尾帧，4–15 秒，768P/2K） |

Metaso H3 的项目积分按生成秒数统一计算：768P 为 `10.2` 积分/秒，2K 为 `17` 积分/秒；最终扣分向上取整。人民币价格仅作为前端参考区间展示，不参与积分余额扣减。

### LLM (Agent)

| Provider | Models |
|----------|--------|
| Google | Gemini 2.5 Flash, Gemini 2.5 Pro, Gemini 3 Flash |
| OpenAI | GPT-4o, GPT-4o-mini, or any OpenAI-compatible endpoint |

---

## 🤝 Contributing

Contributions welcome!

1. Fork the repo
2. Create a feature branch (`git checkout -b feat/amazing-feature`)
3. Commit your changes
4. Push to the branch (`git push origin feat/amazing-feature`)
5. Open a Pull Request

---

## 📄 License

[MIT](LICENSE)

---

> 本项目基于 Loomic（MIT 协议，原作者 fancyboi999）二次开发

<p align="center">
  Built with ☕ and curiosity.
</p>

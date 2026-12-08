# 自托管指南

这份文档的目标只有一个：**你 clone 下来之后能真的跑起来**，而不是卡在某个 401 上。

Look 不是一个单进程应用，它有四个进程，其中两个（api、worker）必须常驻。先看清这一点，后面所有坑都来自这里。

## 架构

```
浏览器
  │
  └── :8080  gateway（单端口反代，同源，HMR/ws 也走这里）
        ├── /api/*  → :3002  api     （Fastify，鉴权、生成、导出）
        └── 其余     → :3000  web     （Next.js）

  :3002 api ──写任务──> PGMQ 队列 ──消费──> worker（常驻，跑异步生图）
                            │
                            └──> Supabase（Postgres + Storage + Auth）
```

**api 和 worker 是两个独立进程，读同一个 env 文件。** 改完任何模型 key / base URL 必须两个都重启，否则异步生图会继续用旧配置报 401——这是最高频的自托管事故。

## 前置条件

- Node.js **22+**，pnpm **10+**
- 一个 Supabase 项目（免费档够用）
- 至少一个 AI provider 的 key（文本模型 + 生图模型各一个）

## 1. Supabase

1. 建项目，记下 `Project URL`、`anon key`、`service_role key`
2. 把 `supabase/migrations/` 下的迁移按文件名顺序执行并登记：

```bash
npx tsx scripts/apply-migration.mts supabase/migrations/<file>.sql
```

> 必须用这个脚本，不要手动在 SQL Editor 里跑。它会在 `supabase_migrations.schema_migrations` 里记一笔，`scripts/migration-audit.mts` 靠这张表判断线上和仓库是否一致。手动跑过的迁移在审计里会被当成"没应用"，下次部署容易重复建表。

3. 创建这些 Storage 桶（私有）：`workspace-assets`、`canvases`、`brand-kit-assets`、`deliverables`、`user-avatars`
   公开的：`project-assets`

用 `scripts/storage-audit.mts` 可以核对桶和策略是否齐。

## 2. 环境变量：两个文件，放错目录是头号失败原因

| 文件 | 放什么 |
| --- | --- |
| `.env.local`（仓库根） | 所有服务端密钥：`SUPABASE_SERVICE_ROLE_KEY`、各家 AI key、`SUPABASE_DB_URL` |
| `apps/web/.env.local` | **只放** `NEXT_PUBLIC_*`：`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY` |

任何以 `NEXT_PUBLIC_` 开头的东西都会被编进前端 bundle 发给浏览器。**`service_role key` 写进 `apps/web/.env.local` 等于把整库权限公开。**

`NEXT_PUBLIC_SERVER_BASE_URL` 留空字符串即可——单端口反代模式下前后端同源，写死 `localhost` 会让所有非本机设备登录和点击全部失败。

## 3. 安装与构建

```bash
pnpm install
pnpm --filter @loomic/shared build
pnpm --filter @loomic/web build
```

## 4. 启动（四个终端）

```bash
# ① api
cd apps/server && node --env-file=../../.env.local --import tsx ./src/server.ts

# ② worker（必须常驻，异步生图全靠它）
cd apps/server && node --env-file=../../.env.local --import tsx ./src/worker.ts

# ③ web
cd apps/web && npx next start -p 3000 -H 0.0.0.0

# ④ gateway（对外只暴露这一个端口）
node scripts/dev-gateway.mjs
```

`gateway` 需要知道 api 在哪个端口：设 `LOOMIC_SERVER_PORT=3002`。

> 端口 3001 常被 Android ADB 占用。api 默认用 3002 就是为躲开它。

浏览器打开 `http://localhost:8080`。

## 5. 生产环境

- **用 pm2 / systemd / supervisor 管住 api 和 worker**。worker 挂了不会报错，只会表现为"图一直生成不出来"。
- 前面再套一层 nginx / Caddy 做 TLS，反代到 `:8080`。
- `LOOMIC_UNLIMITED_CREDITS=true` 只用于本地开发，它会绕过积分检查。

## 常见卡点

| 现象 | 真正的原因 |
| --- | --- |
| 生图一直失败，日志里 401 | worker 进程用的还是旧 env。改完 key 要重启 api **和** worker |
| 401 且 key 确认是对的 | key 和 `base_url` 不成对。第三方网关的 key 打官方端点必然 401 |
| 登录成功但页面全空白 | `NEXT_PUBLIC_*` 写进了根目录的 `.env.local`，没进 `apps/web/.env.local` |
| 手机连不上 | `NEXT_PUBLIC_SERVER_BASE_URL` 被写成了 `localhost`；单端口模式下应为空 |
| 图生成了但画布上不显示 | 图片字节在 Storage，画布里存的是 `oss://` 标记，签名失败就渲染不出来。检查桶存在 + 策略 |
| 迁移执行报"已存在" | 之前手动跑过。用 `migration-audit.mts` 对齐登记表 |
| 做统计时某表 count 一直是 0 | PostgREST 对**不存在**的表也返回 200 + count 0；先确认表名 |

## 验证装好了

```bash
node scripts/funnel.mjs --days 30     # 打印真实漏斗
npx tsx scripts/migration-audit.mts   # 本地迁移 vs 线上登记
```

两个都跑通，说明数据库、Storage、service_role 三处配置都是对的。
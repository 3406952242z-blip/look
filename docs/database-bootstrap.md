# 数据库与 Storage 同步

线上库是托管的 Supabase 项目（项目 ref 填你自己的，见 Supabase 控制台 → Project Settings → General）。两台设备默认**连同一个库**，
所以换设备通常不需要重建数据库，只要把 `.env.local` 带过去。

需要重建（新建独立环境、别人接手、或怀疑结构漂移）时按下面走。

## 一、同一个库：什么都不用做

`.env.local` 里这几个值指过去即可：

```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
SUPABASE_DB_PASSWORD      # 只有跑迁移脚本时用
```

## 二、新建独立环境

```bash
# 1) 关联项目（需要自己的 Supabase access token）
npx supabase login
npx supabase link --project-ref <新项目 ref> --password <db 密码>

# 2) 推迁移。42 条全部登记在案，重复执行是安全的
npx supabase db push

# 3) 占位账号（可选，不是示例数据）。seed 只建 4 个跳过支付的测试账号，
#    仅限本机使用，密码必须自己给，读不到 SEED_PASSWORD 就直接退出
SEED_PASSWORD='<自定>' pnpm seed

# 4) 验证
npx tsx scripts/migration-audit.mts   # 期望：本地 42 条，线上 42 条，未记录 0
npx tsx scripts/storage-audit.mts     # 期望：6 个桶全部 ✓
```

## 三、bucket 清单（由迁移创建，不要手工点）

| bucket | public | 用途 |
| --- | --- | --- |
| `workspace-assets` | false | agent 生图、素材库原件。**私有**：前端必须内嵌 dataURL，直接用 `getPublicUrl` 会 403 |
| `canvases` | true | 画布截图 |
| `project-assets` | true | 项目产物（历史任务的图在这里） |
| `brand-kit-assets` | false | 品牌套件资产 |
| `user-avatars` | false | 头像 |
| `deliverables` | true | 交付件 |

## 四、曾经踩过的坑（已修，别退回去）

1. **12 条迁移是手工在 SQL 编辑器里跑的，没进 `schema_migrations`。**
   换设备 `db push` 会认为它们没跑过、从头再来：`CREATE TABLE` 撞 already exists，`ALTER` 把列改回去。
   已用 `scripts/migration-sync.mts` 逐条核验对象存在后补登（现在 42/42）。

2. **`deliverables` 桶是在 dashboard 里手点的。** 新环境不会有，代码注释却当真。
   已写成迁移 `20261030110000_deliverables_bucket.sql`（幂等 upsert）。

3. **`private` schema 的函数（10 个）** 由早期迁移创建，不在 `public` 下。
   用 `supabase db diff` 时要注意加 `--schema private`，否则会以为丢了。

4. **策略数量不相等是正常的**：线上 88 条，迁移文件里 `create policy` 出现 116 次——
   历史上有反复 drop/recreate，不是缺策略。

## 五、改结构时的规矩

1. 先写迁移文件，再执行，**不要**在 SQL 编辑器里改了就算。
2. 手滑改了线上：`npx tsx scripts/migration-sync.mts`（dry-run）核验并 `--apply` 补登，
   或 `npx tsx scripts/apply-migration.mts <文件>` 执行并登记。
3. 改完跑一遍 `migration-audit.mts`，确认仍然是 0 条未记录。

## 六、两台设备同时开发

库是共用的，`.next` 不共用。同时改同一个画布会互相覆盖（除非加乐观锁）。
写数据前确认另一台没在跑构建或长任务。
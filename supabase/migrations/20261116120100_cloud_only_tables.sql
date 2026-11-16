-- 三张只存在于托管库、从未进过迁移的表
--
-- 它们是靠 Supabase 控制台手工建的，所以照仓库从零建库时这三张表压根不存在。
-- 对应的功能在自建库/桌面安装版上全废：
--   email_verification_codes -> 邮箱验证码注册
--   subject_assets           -> 画布「主体库」（把参考图登记成可复用资产）
--   user_api_configs         -> 用户自带 API key（BYOK）
--
-- 下面按托管库的真实定义重建（列/默认值/外键/策略均取自线上
-- information_schema 与 pg_policies，不是照代码猜的）。全部 if not exists /
-- drop policy if exists，对已经手工建过这三张表的库执行无副作用。

-- ---------------------------------------------------------------- 邮箱验证码
create table if not exists public.email_verification_codes (
  id         uuid        primary key default gen_random_uuid(),
  email      text        not null,
  code       text        not null,
  attempts   integer     not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists evc_email_idx
  on public.email_verification_codes using btree (email, created_at desc);

alter table public.email_verification_codes enable row level security;
-- 线上没有策略：这张表只允许 service_role / worker 访问（走服务端校验，
-- 不能让客户端直接读别人的验证码）。

-- ---------------------------------------------------------------- 主体库
create table if not exists public.subject_assets (
  id           uuid        primary key default gen_random_uuid(),
  workspace_id uuid        not null references public.workspaces(id) on delete cascade,
  created_by   uuid        not null references auth.users(id)       on delete cascade,
  name         text        not null,
  category     text        not null default 'other',
  asset_id     text        not null,
  created_at   timestamptz not null default now()
);

alter table public.subject_assets enable row level security;

drop policy if exists subject_assets_user_policy on public.subject_assets;
create policy subject_assets_user_policy
  on public.subject_assets
  for all
  to public
  using (auth.uid() = created_by)
  with check (auth.uid() = created_by);

-- ---------------------------------------------------------------- 用户自带 key
create table if not exists public.user_api_configs (
  user_id        uuid        primary key references auth.users(id) on delete cascade,
  image_base_url text,
  image_api_key  text,
  image_model    text,
  agent_base_url text,
  agent_api_key  text,
  agent_model    text,
  updated_at     timestamptz not null default now()
);

alter table public.user_api_configs enable row level security;

drop policy if exists "own config rw" on public.user_api_configs;
create policy "own config rw"
  on public.user_api_configs
  for all
  to public
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------- worker 授权
-- 托管库上这三张表额外授权给了 loomic_worker 角色（后台任务跑在它下面）。
-- 本地栈不一定有这个角色，所以按存在性授权，避免迁移在缺少该角色的库上失败。
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'loomic_worker') then
    grant select, insert, update, delete on public.subject_assets           to loomic_worker;
    grant select, insert, update, delete on public.user_api_configs         to loomic_worker;
    grant select, insert, update, delete on public.email_verification_codes to loomic_worker;
  end if;
end $$;

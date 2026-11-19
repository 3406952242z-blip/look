-- 渠道从「只接图片、只认 Bearer」升级成「图/视都能接、四种鉴权」
--
-- 之前 user_api_endpoints 只存 base_url + api_key + models[]，隐含三个假设：
--   1. 这个渠道只会被图片生成用到（视频侧根本没读这张表）
--   2. 鉴权一定是 `Authorization: Bearer <key>`
--   3. 上游一定是 OpenAI 兼容协议
--
-- 三条都不成立。Higgsfield 用 `Authorization: Key <id>:<secret>`；
-- Replicate 用 `Authorization: Token <key>` 且是「提交 → 拿 prediction id → 轮询」
-- 的异步协议；火山方舟的 key 位在 header 但路径前缀不一样。只认 Bearer 的
-- 「自定义模型」框，填这些地址一律 401 —— 那就成了「支持所有模型」的空话。
--
-- 这里只加能力，不改既有语义：老记录 kind 默认 image、auth_style 默认 bearer、
-- protocol 默认 openai，行为和迁移前完全一致。

alter table public.user_api_endpoints
  add column if not exists kind text not null default 'image',
  add column if not exists auth_style text not null default 'bearer',
  add column if not exists auth_header text not null default 'Authorization',
  add column if not exists protocol text not null default 'openai',
  add column if not exists extra_headers jsonb not null default '{}'::jsonb,
  add column if not exists extra_body jsonb not null default '{}'::jsonb;

-- 约束写成 not valid 的判断式，避免历史脏数据（如果有）卡住整个迁移
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'user_api_endpoints_kind_check'
  ) then
    alter table public.user_api_endpoints
      add constraint user_api_endpoints_kind_check
      check (kind in ('image', 'video')) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'user_api_endpoints_auth_style_check'
  ) then
    alter table public.user_api_endpoints
      add constraint user_api_endpoints_auth_style_check
      check (auth_style in ('bearer', 'token', 'key-pair', 'header', 'query')) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'user_api_endpoints_protocol_check'
  ) then
    alter table public.user_api_endpoints
      add constraint user_api_endpoints_protocol_check
      check (protocol in ('openai', 'openai-chat', 'replicate', 'raw')) not valid;
  end if;
end $$;

-- 「这个模型走哪个渠道」的查找现在要按 kind 过滤，补一条覆盖索引
create index if not exists user_api_endpoints_user_kind_idx
  on public.user_api_endpoints (user_id, kind);

-- 本地 PostgREST 走 anon/authenticated 角色
grant select, insert, update, delete on public.user_api_endpoints to anon;
grant select, insert, update, delete on public.user_api_endpoints to authenticated;
grant select, insert, update, delete on public.user_api_endpoints to service_role;
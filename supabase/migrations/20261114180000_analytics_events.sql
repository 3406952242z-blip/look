-- @analytics — 自建最小埋点：只要「谁做了什么、什么时候、在哪一页」
-- 不引入第三方 SDK（零成本、数据不出库、无 cookie 同意书负担）。
-- 事件命名用 snake_case，漏斗靠 name 序列统计，不预聚合。

create table if not exists public.analytics_events (
  id bigserial primary key,
  -- 未登录也能记（落地页浏览），所以都允许 null
  user_id uuid references auth.users (id) on delete set null,
  workspace_id uuid references public.workspaces (id) on delete set null,
  -- 一次会话（前端生成，存 sessionStorage），用来算「首次体验是否跑通」
  session_key text,
  name text not null,
  props jsonb not null default '{}'::jsonb,
  path text,
  created_at timestamptz not null default now()
);

-- 漏斗按 name + 时间扫，所以 (name, created_at) 是主查询路径
create index if not exists analytics_events_name_created_idx
  on public.analytics_events (name, created_at desc);

create index if not exists analytics_events_user_idx
  on public.analytics_events (user_id, created_at desc);

create index if not exists analytics_events_session_idx
  on public.analytics_events (session_key)
  where session_key is not null;

alter table public.analytics_events enable row level security;

-- 只允许写入自己的事件；读全部留给 service_role（后台分析脚本）。
drop policy if exists "analytics_events_insert_own" on public.analytics_events;
create policy "analytics_events_insert_own"
  on public.analytics_events
  for insert
  to authenticated
  with check (user_id = auth.uid());

-- 匿名（未登录）也能记，但 user_id 必须为空
drop policy if exists "analytics_events_insert_anon" on public.analytics_events;
create policy "analytics_events_insert_anon"
  on public.analytics_events
  for insert
  to anon
  with check (user_id is null);

comment on table public.analytics_events is
  '自建产品埋点。写入走 /api/events 或直连 Supabase；只增不改不删。';
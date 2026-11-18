-- 多渠道自带 API：同一个用户可以存多个 OpenAI 兼容服务商
--
-- 之前只有 user_api_configs 一行（image/agent 各一套），换服务商就得覆盖，
-- 也没法「这个模型走 A 站、那个模型走 B 站」。这里按「一个渠道一条记录」存，
-- models 里列出的模型名命中谁就走谁的 key；没命中就回落到 user_api_configs。
--
-- 密钥只在本机库里，接口层只回掩码（前 6 + 后 4）。

-- 其他迁移也用到这个触发器函数；本地库首次建表时可能还没有
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.user_api_endpoints (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null,
  base_url text not null,
  api_key text not null,
  models text[] not null default '{}'::text[],
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists user_api_endpoints_user_idx
  on public.user_api_endpoints (user_id, created_at desc);

drop trigger if exists user_api_endpoints_set_updated_at on public.user_api_endpoints;
create trigger user_api_endpoints_set_updated_at
  before update on public.user_api_endpoints
  for each row execute function public.set_updated_at();

alter table public.user_api_endpoints enable row level security;

drop policy if exists "user_api_endpoints_select_own" on public.user_api_endpoints;
create policy "user_api_endpoints_select_own"
  on public.user_api_endpoints for select
  using (auth.uid() = user_id);

drop policy if exists "user_api_endpoints_insert_own" on public.user_api_endpoints;
create policy "user_api_endpoints_insert_own"
  on public.user_api_endpoints for insert
  with check (auth.uid() = user_id);

drop policy if exists "user_api_endpoints_update_own" on public.user_api_endpoints;
create policy "user_api_endpoints_update_own"
  on public.user_api_endpoints for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "user_api_endpoints_delete_own" on public.user_api_endpoints;
create policy "user_api_endpoints_delete_own"
  on public.user_api_endpoints for delete
  using (auth.uid() = user_id);

-- 本地 PostgREST 走 anon/authenticated 角色；没授权会直接 permission denied
-- （RLS 仍然按 user_id 过滤，这里只是把「能不能碰这张表」放开给这两个角色）
grant select, insert, update, delete on public.user_api_endpoints to anon;
grant select, insert, update, delete on public.user_api_endpoints to authenticated;
grant select, insert, update, delete on public.user_api_endpoints to service_role;

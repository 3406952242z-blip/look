-- 可画（Canva）连接器：一个用户一行，存 OAuth 令牌
create table if not exists public.canva_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  access_token text not null,
  refresh_token text,
  expires_at timestamptz,
  scope text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.canva_connections enable row level security;

drop policy if exists canva_connections_own on public.canva_connections;
create policy canva_connections_own on public.canva_connections
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 令牌只允许服务端读：普通客户端登录态能看自己有没有连、什么时候过期，但看不到 token 本身
revoke select on table public.canva_connections from anon, authenticated;
grant select (user_id, expires_at, scope, created_at, updated_at)
  on public.canva_connections to authenticated;

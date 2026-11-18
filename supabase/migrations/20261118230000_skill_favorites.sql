-- 技能收藏
--
-- 之前 skills 页只有「已安装 / 市场 / 导入」三个跟着安装状态走的标签，
-- 没有用户自己的「我收藏了什么」。收藏是纯用户视角的数据：不进目录、
-- 不进搜索结果，只影响本人的列表。
--
-- 照 inspiration_items 的写法（user_id = auth.uid()），因为本地网关
-- 也实现了 auth.uid()，云端 Supabase 行为一致。

create table if not exists public.skill_favorites (
  user_id uuid not null,
  skill_id uuid not null references public.skills(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, skill_id)
);

create index if not exists skill_favorites_user_idx
  on public.skill_favorites (user_id, created_at desc);

alter table public.skill_favorites enable row level security;

drop policy if exists skill_favorites_select_own on public.skill_favorites;
create policy skill_favorites_select_own on public.skill_favorites
  for select using (user_id = auth.uid());

drop policy if exists skill_favorites_insert_own on public.skill_favorites;
create policy skill_favorites_insert_own on public.skill_favorites
  for insert with check (user_id = auth.uid());

drop policy if exists skill_favorites_delete_own on public.skill_favorites;
create policy skill_favorites_delete_own on public.skill_favorites
  for delete using (user_id = auth.uid());

-- 本地网关走 anon 角色，云端走 authenticated，两边都要给。
grant select, insert, delete on public.skill_favorites to authenticated;
grant select, insert, delete on public.skill_favorites to anon;
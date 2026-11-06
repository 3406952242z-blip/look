-- 画布版本快照：让「同一条客户链接可回看历史版本」成立。
--
-- canvases.revision 是乐观锁计数器（每次 update +1），不是版本历史：一旦画布被覆盖，
-- 上一版内容就没了。客户端反馈「上一版更好」时，设计师无法回到过去那一眼。
--
-- 这里只存**显式发布**的快照（不是每次保存都存），理由：一份画布 8.3MB，
-- 每次自动保存都快照会让 storage 和分享页一起崩。发布动作由人在「分享面板」触发，
-- 语义也正好对上 —— 甲方看到的是「已发布的版本」，画布上的半成品不对外。

create table if not exists public.canvas_versions (
  id uuid primary key default extensions.gen_random_uuid(),
  canvas_id uuid not null references public.canvases (id) on delete cascade,
  -- 冗余 project_id：RLS 走 private.is_project_member(project_id)，
  -- 不必每次 policy 求值都 join 一次 canvases。
  project_id uuid not null references public.projects (id) on delete cascade,
  label text not null default '',
  content jsonb not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint canvas_versions_label_len check (char_length(label) <= 120)
);

create index if not exists canvas_versions_canvas_created_idx
  on public.canvas_versions (canvas_id, created_at desc);

alter table public.canvas_versions enable row level security;

drop policy if exists "canvas_versions_select_member" on public.canvas_versions;
create policy "canvas_versions_select_member"
on public.canvas_versions
for select
to authenticated
using ((select private.is_project_member(project_id)));

drop policy if exists "canvas_versions_insert_member" on public.canvas_versions;
create policy "canvas_versions_insert_member"
on public.canvas_versions
for insert
to authenticated
with check (
  (select private.is_project_member(project_id))
  and (created_by is null or created_by = (select auth.uid()))
);

-- 没有 update 策略：快照一旦发布就不可改（改了就不是历史了）。
drop policy if exists "canvas_versions_delete_member" on public.canvas_versions;
create policy "canvas_versions_delete_member"
on public.canvas_versions
for delete
to authenticated
using ((select private.is_project_member(project_id)));
-- Community catch-up: public profiles, works, inspiration captures, and public skill cases.
-- Writes remain user-token scoped; public reads are limited to explicitly public rows.

alter table public.profiles
  add column if not exists bio text not null default '',
  add column if not exists public_slug text,
  add column if not exists is_public boolean not null default false;

create unique index if not exists profiles_public_slug_key
  on public.profiles (lower(public_slug))
  where public_slug is not null;

alter table public.profiles
  drop constraint if exists profiles_public_slug_format;
alter table public.profiles
  add constraint profiles_public_slug_format
  check (public_slug is null or public_slug ~ '^[a-z0-9][a-z0-9-]{2,39}$');

update public.profiles
set public_slug = 'creator-' || left(id::text, 8)
where public_slug is null;

create table if not exists public.public_works (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  image_url text not null check (image_url ~ '^https?://'),
  description text not null default '',
  project_id uuid references public.projects(id) on delete set null,
  is_public boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists public_works_user_idx on public.public_works(user_id, created_at desc);
create index if not exists public_works_public_idx on public.public_works(is_public, created_at desc);

drop trigger if exists public_works_set_updated_at on public.public_works;
create trigger public_works_set_updated_at
before update on public.public_works
for each row execute function public.set_updated_at();

create table if not exists public.inspiration_items (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  source_url text not null check (source_url ~ '^https?://'),
  source_kind text not null check (source_kind in ('image', 'webpage')),
  title text not null default '',
  image_url text,
  description text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists inspiration_items_user_idx on public.inspiration_items(user_id, created_at desc);

alter table public.public_works enable row level security;
alter table public.inspiration_items enable row level security;

-- Explicit public reads. Do not widen writes to anon.
drop policy if exists profiles_select_public on public.profiles;
create policy profiles_select_public on public.profiles
  for select to anon, authenticated using (is_public = true);

drop policy if exists public_works_select_public on public.public_works;
create policy public_works_select_public on public.public_works
  for select to anon, authenticated using (
    is_public = true and exists (
      select 1 from public.profiles p
      where p.id = public_works.user_id and p.is_public = true
    )
  );

drop policy if exists public_works_select_own on public.public_works;
create policy public_works_select_own on public.public_works
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists public_works_insert_own on public.public_works;
create policy public_works_insert_own on public.public_works
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists public_works_update_own on public.public_works;
create policy public_works_update_own on public.public_works
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists public_works_delete_own on public.public_works;
create policy public_works_delete_own on public.public_works
  for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists inspiration_items_select_own on public.inspiration_items;
create policy inspiration_items_select_own on public.inspiration_items
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists inspiration_items_insert_own on public.inspiration_items;
create policy inspiration_items_insert_own on public.inspiration_items
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists inspiration_items_delete_own on public.inspiration_items;
create policy inspiration_items_delete_own on public.inspiration_items
  for delete to authenticated using (user_id = (select auth.uid()));

-- The explore catalog is readable without an account, while user-created skills remain private.
drop policy if exists skills_public_select on public.skills;
create policy skills_public_select on public.skills
  for select to anon, authenticated using (source in ('system', 'community'));

comment on table public.public_works is 'User works explicitly shared to public profiles and Explore.';
comment on table public.inspiration_items is 'Server-verified external URL captures owned by a user.';

update public.skills
set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
  'examples', case slug
    when 'xiaohongshu-cover' then jsonb_build_array('AI 设计入门：3 个少走弯路的方法', '新手妈妈的一周早餐计划')
    when 'ecommerce-main-image' then jsonb_build_array('保温杯白底主图 + 三个短卖点', '护肤精华自然光场景主图')
    when 'brand-collateral' then jsonb_build_array('咖啡品牌延展到杯套、纸袋和名片', '工作室视觉延展到工服和易拉宝')
    when 'poster-design' then jsonb_build_array('城市摄影展 A3 竖版海报', '周末市集 4:5 社媒海报')
    when 'resume-layout' then jsonb_build_array('AI 设计师 A4 单页简历', '品牌设计师中英双语履历')
    else '[]'::jsonb end
)
where slug in ('xiaohongshu-cover','ecommerce-main-image','brand-collateral','poster-design','resume-layout');

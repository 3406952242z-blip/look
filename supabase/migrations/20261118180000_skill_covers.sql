-- 技能橱窗：封面图 + 社会证明
--
-- 背景：技能列表原本只有 icon_name（lucide 图标名），卡片只能做成文字列表。
-- 参考同类产品的做法，技能封面应是一张「成品预览图」（占卡片面积 ~80%），
-- 让用户在点开之前先看到这个技能会产出什么；usage/favorite 提供选择依据。
--
-- cover_url 存公开桶相对路径，例如：
--   /storage/v1/object/public/project-assets/skills/poster-layout.png
-- 为空时前端回退到 icon_name 渲染，不破坏既有行。

alter table public.skills
  add column if not exists cover_url text,
  add column if not exists usage_count integer not null default 0,
  add column if not exists favorite_count integer not null default 0;

comment on column public.skills.cover_url is 'Cover image path (public bucket relative URL); null falls back to icon_name';
comment on column public.skills.usage_count is 'Times this skill was sent into a conversation';
comment on column public.skills.favorite_count is 'Times users favourited this skill';

create index if not exists skills_usage_count_idx on public.skills (usage_count desc);
create index if not exists skills_favorite_count_idx on public.skills (favorite_count desc);

-- 本地 PostgREST 走 anon / authenticated 角色
grant select on public.skills to anon;
grant select, insert, update, delete on public.skills to authenticated;
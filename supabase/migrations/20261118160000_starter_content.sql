-- 首次启动不空着：品牌套件与委托模板各给一份示例。
-- 为什么需要：这两页是「有内容才看得出产品在干什么」的形态，全新安装打开
-- 是一片空白，用户不知道能拿它做什么。示例内容一律 enabled=false，
-- 不会自动跑去生图（不烧钱），用户点开就能改成自己的。
-- 幂等：按名字判重，重复执行不会加倍。

insert into public.brand_kits (user_id, name, is_default, guidance_text)
select
  (select u.id from auth.users u order by u.created_at asc limit 1),
  '暖金极简',
  false,
  E'配色：主色 #C9A96E（暖金，用于强调与描边）；底色 #FAF8F4（米白，占画面 80%）；文字 #1A1A1A（墨黑，不纯黑）。\n'
  || E'字体：标题思源黑体 Bold，正文思源黑体 Regular；字重只用一个层级差，不加描边不加阴影。\n'
  || E'版式：四周留白 ≥ 画面宽度的 8%，主体居中偏上，信息只用两行。\n'
  || E'气质：安静、贵、留白多；不要渐变、不要光效、不要颗粒。'
where not exists (select 1 from public.brand_kits where name = '暖金极简')
  and exists (select 1 from auth.users);

insert into public.design_commissions
  (workspace_id, created_by, name, prompt, aspect_ratio, cadence, enabled, mode, next_run_at)
select w.workspace_id, w.user_id, '每周品牌海报（示例）',
  E'一张竖版品牌海报，主色 #C9A96E 暖金，米白底，居中一个产品主体，四周留白充足，'
  || E'底部一行小字写产品名与规格；整体安静、贵、极简，不要渐变和光效。',
  '3:4', 'weekly', false, 'recurring', now()
from (
  select workspace_id, user_id from public.workspace_members order by created_at asc limit 1
) w
where not exists (select 1 from public.design_commissions where name = '每周品牌海报（示例）');

insert into public.design_commissions
  (workspace_id, created_by, name, prompt, aspect_ratio, cadence, enabled, mode, next_run_at)
select w.workspace_id, w.user_id, '每月节气海报（示例）',
  E'一张方形节气海报，水墨留白风格，单色墨黑文字竖排，边角一枚极小的朱红印章，'
  || E'整体克制，不出现任何插画人物。',
  '1:1', 'monthly', false, 'recurring', now()
from (
  select workspace_id, user_id from public.workspace_members order by created_at asc limit 1
) w
where not exists (select 1 from public.design_commissions where name = '每月节气海报（示例）');

insert into public.project_connectors (workspace_id, name, url, kind)
select w.workspace_id, 'Awwwards 参考', 'https://www.awwwards.com/', 'web'
from (select workspace_id from public.workspace_members order by created_at asc limit 1) w
where not exists (select 1 from public.project_connectors where name = 'Awwwards 参考');

-- 内置技能的分类和 shared 契约的枚举对不上，而且这张表上还挂着一个更老的 CHECK 约束。
--
-- 三处各自为政：
--   shared/skill-contracts.ts 允许 brand | delivery | image | ui | tool | custom
--   skills_category_check 允许 design | generation | code | data | writing | custom
--   20261118120000_builtin_skills.sql 真正写进去的是 design / generation
-- 结果：GET /api/skills 解析返回行时 Zod 报 invalid_enum_value，接口 500；
-- 登录后的诊断页一直停在「接口 读取中」。全新安装 100% 复现，线上也有同样的脏数据。
--
-- 顺序不能反：先拆约束，再改数据，最后按契约重建约束。否则 UPDATE 会被旧 CHECK 拦下。
alter table public.skills drop constraint if exists skills_category_check;

update public.skills set category = 'brand' where category = 'design';
update public.skills set category = 'image' where category = 'generation';
update public.skills set category = 'tool'  where category in ('code', 'data', 'writing');

alter table public.skills add constraint skills_category_check
  check (category in ('brand', 'delivery', 'image', 'ui', 'tool', 'custom'));

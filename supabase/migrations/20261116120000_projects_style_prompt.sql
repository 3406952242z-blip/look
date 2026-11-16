-- projects.style_prompt
--
-- Agent 每轮对话都会读这一列（apps/server/src/agent/runtime.ts 里
-- `projects!inner(brand_kit_id, style_prompt)`），项目服务也会写它
-- （apps/server/src/features/projects/project-service.ts 的 select / payload）。
--
-- 但这一列从来没进过迁移：托管库上是手工加的。后果是任何照着仓库从零建库的人，
-- 一用到项目详情或 AI 对话就报 `column projects.style_prompt does not exist`,
-- 桌面安装包同样中招 —— 表现为「AI 对话秒失败」。
--
-- 用 add column if not exists 保持幂等：已经手工加过这一列的库（含现有云端库）
-- 不会因为重复执行而报错。
alter table public.projects
  add column if not exists style_prompt text;

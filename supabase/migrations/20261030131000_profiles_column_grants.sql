-- profiles.email 对 anon / authenticated 仍可读：上一版只 revoke 了列权限，
-- 但表级 SELECT 授权还在，列级 revoke 无法覆盖表级 grant（实测 has_column_privilege 仍为 true）。
-- 正确做法是先收掉表级授权，再按列逐个 grant 回来，email 不在其中。
--
-- 邮箱的唯一合法读取点是服务端 admin client（ensure-user-foundation.ts / load_viewer），
-- 前端从不读 profiles.email；公开主页只需要 slug / 昵称 / 头像 / bio。

revoke select on public.profiles from anon, authenticated;

grant select (id, display_name, avatar_url, created_at, updated_at, bio, public_slug, is_public)
  on public.profiles to anon, authenticated;

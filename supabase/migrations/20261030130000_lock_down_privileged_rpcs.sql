-- 权限收口：积分函数、viewer 函数、profiles.email、skills.source
--
-- 背景（都是实测确认，不是推测）：
--   1. 七个 RPC 对 anon 与 authenticated 均可执行，其中 grant_plan_credits /
--      claim_daily_credits / deduct_credits / refund_credits 的「金额」和「套餐」
--      完全由调用方传入，且函数体内不校验 auth.uid() 与 workspace 归属。
--      PostgREST 把 public schema 的函数直接暴露成 POST /rest/v1/rpc/<name>，
--      浏览器里本就有 anon key → 任何人可给任意 workspace 铸积分、改套餐、清空余额。
--   2. load_viewer(uuid) / bootstrap_and_load_viewer(uuid,text,jsonb) 同样对 anon 开放，
--      按 id 返回任意用户的 email/昵称/工作区，还能改写他人 profile.email。
--   3. profiles.email 对 anon 可读（RLS 只管行不管列），公开主页一公开就等于公开邮箱。
--   4. skills 的 UPDATE 策略只钉 created_by，没钉 source：
--      用户可把自己的技能改成 source='system'，于是全站可见、自动装进每个新工作区、
--      skill_content 进入别人的 agent 提示词。库里已有 8 条 created_by 非空的 system 技能。
--
-- 这四个函数只在服务端用 service_role 调用（apps/server/src 里唯一的 view 调用点
-- 走 admin client），所以收紧到 service_role 不会影响任何正常路径。

-- ── 1. 积分与 viewer 函数：只允许 service_role ─────────────────────────────
revoke all on function public.deduct_credits(uuid, uuid, integer, uuid, text) from public, anon, authenticated;
revoke all on function public.refund_credits(uuid, uuid, integer, uuid, text) from public, anon, authenticated;
revoke all on function public.claim_daily_credits(uuid, integer) from public, anon, authenticated;
revoke all on function public.grant_plan_credits(uuid, subscription_plan, integer) from public, anon, authenticated;
revoke all on function public.load_viewer(uuid) from public, anon, authenticated;
revoke all on function public.bootstrap_and_load_viewer(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.increment_job_attempt(uuid) from public, anon, authenticated;

grant execute on function public.deduct_credits(uuid, uuid, integer, uuid, text) to service_role;
grant execute on function public.refund_credits(uuid, uuid, integer, uuid, text) to service_role;
grant execute on function public.claim_daily_credits(uuid, integer) to service_role;
grant execute on function public.grant_plan_credits(uuid, subscription_plan, integer) to service_role;
grant execute on function public.load_viewer(uuid) to service_role;
grant execute on function public.bootstrap_and_load_viewer(uuid, text, jsonb) to service_role;
grant execute on function public.increment_job_attempt(uuid) to service_role;


-- ── 2. profiles.email 不对匿名/普通用户开放 ───────────────────────────────
-- 邮箱由服务端用 admin client 读取（ensure-user-foundation.ts），不经过 RLS。
revoke select (email) on public.profiles from anon, authenticated;

-- ── 3. skills 不能再把 source 改成 system ────────────────────────────────
drop policy if exists skills_update_user on public.skills;
create policy skills_update_user on public.skills
  for update to authenticated
  using (created_by = auth.uid())
  with check (
    created_by = auth.uid()
    -- source 决定「全站可见 + 自动装进别人的工作区」，必须钉死成 user
    and source = 'user'
  );
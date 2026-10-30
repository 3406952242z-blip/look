-- 任务表与分享链接的两处边界
--
-- 1. background_jobs 的 RLS 只有一条 FOR ALL USING (auth.uid() = created_by)，没有 WITH CHECK，
--    USING 兼作检查等于「只要是你建的就能随便写」：可以造一条 workspace_id 指向别人的任务行，
--    也能把自己的任务从 queued 改成 succeeded（前端按 status 轮询就直接显示完成）。
--    拆成三条：插只能插自己的 queued；改只允许 running/queued → canceled；
--    其余（failed/succeeded/dead_letter 等）只有服务端 service_role 能写。
--
-- 2. canvas_shares 只有 token 唯一，没有「每画布最多一条未撤回」的约束。
--    create() 是「先查再插」，并发双击就会插出两条 live share，之后 maybeSingle 报 PGRST116，
--    分享按钮直接 500。库里已经出现同画布 2 行的痕迹。

-- ── 1. background_jobs ────────────────────────────────────────────────────
drop policy if exists background_jobs_user_policy on public.background_jobs;

create policy background_jobs_user_insert on public.background_jobs
  for insert to authenticated
  with check (
    auth.uid() = created_by
    and status = 'queued'
    and credits_cost is null
    and private.is_workspace_member(workspace_id)
  );

create policy background_jobs_user_cancel on public.background_jobs
  for update to authenticated
  using (auth.uid() = created_by and status in ('queued', 'running'))
  with check (auth.uid() = created_by and status = 'canceled');

create policy background_jobs_user_select on public.background_jobs
  for select to authenticated
  using (auth.uid() = created_by);

-- ── 2. canvas_shares：每画布只允许一条未撤回 ──────────────────────────────
-- 先把历史重复撤回（保留最新一条），否则唯一索引建不上
update public.canvas_shares s
   set revoked = true
 where s.revoked = false
   and exists (
     select 1 from public.canvas_shares newer
      where newer.canvas_id = s.canvas_id
        and newer.revoked = false
        and newer.created_at > s.created_at
   );

create unique index if not exists idx_canvas_shares_one_live_per_canvas
  on public.canvas_shares (canvas_id)
  where revoked = false;

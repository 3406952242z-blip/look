-- 幂等键：钱和积分的入口必须能挡住重复投递
--
-- 1. payment_events.lemon_squeezy_event_id 之前只有普通索引。Lemon Squeezy 会重试、
--    人工也会重放，每重放一次就再发一整月积分（grant_plan_credits 每次 balance += p_credits）。
--    webhook 现在用 insert 冲突来判断"这条事件处理过没有"，必须有唯一索引才成立。
--
-- 2. credit_transactions 对 (job_id, transaction_type) 没有唯一约束。dead-letter 的退款
--    与 pgmq 重投之间没有互斥，同一条消息被重复消费就会退两次钱。
--    唯一化之后退款可以写成 insert ... on conflict do nothing。

-- ── 1. 支付事件唯一 ──────────────────────────────────────────────────────
create unique index if not exists idx_payment_events_ls_event_unique
  on public.payment_events (lemon_squeezy_event_id)
  where lemon_squeezy_event_id is not null;

-- ── 2. 同一任务同一类型只允许一条流水 ────────────────────────────────────
-- 先清掉历史重复（保留最早一条），否则加不上唯一索引
delete from public.credit_transactions a
 using public.credit_transactions b
 where a.job_id is not null
   and a.job_id = b.job_id
   and a.transaction_type = b.transaction_type
   and a.created_at > b.created_at;

create unique index if not exists idx_credit_transactions_job_type_unique
  on public.credit_transactions (job_id, transaction_type)
  where job_id is not null;

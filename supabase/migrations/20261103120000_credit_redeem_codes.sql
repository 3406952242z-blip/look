-- 兑换码：给「没有外币卡 / 走人工收款」的场景一条真实的充值通道。
--
-- 之前唯一的加额度方式是 /api/credits/admin/set-plan（靠 ADMIN_USER_IDS 白名单），
-- 也就是说产品能「改套餐」但不能「收钱」——收钱那一刻没有任何东西落账。
-- Lemon Squeezy 那条链是完整的（签名、幂等、事件审计都在），但它要求外币结算通道；
-- 在没有那条通道的地区，兑换码就是最小可用的收费闭环：
--   客户转账 → 后台 mint 一个码 → 客户在应用里兑换 → 额度入账 + 流水可查。
--
-- 安全要点（这几条不能省）：
--   1. 函数带金额参数，Postgres 默认把 EXECUTE 授给 PUBLIC，PostgREST 会把它暴露成
--      /rest/v1/rpc/redeem_credit_code，任何人拿 anon key 就能白刷。所以 revoke 后只授给 service_role。
--   2. 码的核销必须原子：FOR UPDATE 锁行 + (code_id, workspace_id) 唯一索引，
--      否则同一个码并发兑换两次，两边都读到 used_count < max_uses。
--   3. 表启用 RLS 且不建任何策略：普通用户读不到码表，只能经由服务端那条已鉴权的路由兑换。

create table if not exists public.credit_redeem_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  credits integer not null check (credits > 0),
  plan public.subscription_plan,
  max_uses integer not null default 1 check (max_uses > 0),
  used_count integer not null default 0,
  expires_at timestamptz,
  note text,
  created_at timestamptz not null default now()
);

-- 大小写不敏感的唯一性：客户手抄时大小写基本靠猜
create unique index if not exists credit_redeem_codes_code_unique
  on public.credit_redeem_codes (upper(code));

create table if not exists public.credit_redeem_redemptions (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.credit_redeem_codes (id) on delete cascade,
  -- 不挂 workspaces 外键：迁移用的运维角色没有该表的 REFERENCES 权限，
  -- 而 workspace_id 全部来自服务端已鉴权的 viewer，值域由应用保证。
  workspace_id uuid not null,
  user_id uuid,
  credits integer not null,
  created_at timestamptz not null default now()
);

-- 同一个工作区同一个码只能兑一次（并发下的第二道闸）
create unique index if not exists credit_redeem_once_per_workspace
  on public.credit_redeem_redemptions (code_id, workspace_id);

-- 表是用运维角色建的，不继承 postgres 的默认授权，service_role 也拿不到权限
-- （报错长这样：permission denied for table credit_redeem_codes）。显式授一次。
grant select, insert, update, delete on public.credit_redeem_codes to service_role;
grant select, insert, update, delete on public.credit_redeem_redemptions to service_role;

alter table public.credit_redeem_codes enable row level security;
alter table public.credit_redeem_redemptions enable row level security;

create or replace function public.redeem_credit_code(
  p_code text,
  p_workspace_id uuid,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
-- 用 invoker 而不是 definer：函数体要读写 credit_balances / credit_transactions，
-- 这两张表开了 RLS，而建这个函数的运维角色既不是表主人也没有 BYPASSRLS ——
-- definer 版本会在兜底 insert 时撞上 "new row violates row-level security policy"。
-- service_role 自带 BYPASSRLS，所以「谁调用谁负责」，而且权限仍然只授给 service_role，
-- 普通角色即使猜到函数名也进不来（fail-closed）。
security invoker
set search_path to 'public'
as $$
declare
  v_code public.credit_redeem_codes;
  v_balance integer;
  v_version integer;
  v_new_balance integer;
  v_redeemed boolean := false;
begin
  if p_code is null or length(btrim(p_code)) = 0 then
    raise exception 'CODE_NOT_FOUND';
  end if;

  select * into v_code
    from public.credit_redeem_codes
   where upper(code) = upper(btrim(p_code))
     for update;

  if not found then
    raise exception 'CODE_NOT_FOUND';
  end if;

  -- 先问「你是不是已经用过这个码」，再问「码还有没有次数」。
  -- 顺序反了的话，一次性码的第二次兑换会报 CODE_EXHAUSTED，用户看到的是
  -- 「码已用完」而不是「你已经兑过了」，客服解释不清。
  if exists (
    select 1 from public.credit_redeem_redemptions
     where code_id = v_code.id and workspace_id = p_workspace_id
  ) then
    raise exception 'CODE_ALREADY_REDEEMED';
  end if;

  if v_code.expires_at is not null and v_code.expires_at < now() then
    raise exception 'CODE_EXPIRED';
  end if;

  if v_code.used_count >= v_code.max_uses then
    raise exception 'CODE_EXHAUSTED';
  end if;

  -- 余额行理论上由 trg_init_workspace_credits 建好；老工作区可能没有，这里兜底
  select balance, version into v_balance, v_version
    from public.credit_balances
   where workspace_id = p_workspace_id
     for update;

  if not found then
    insert into public.credit_balances (workspace_id, balance, version)
    values (p_workspace_id, 0, 0)
    on conflict (workspace_id) do nothing;
    v_balance := 0;
    v_version := 0;
  end if;

  begin
    insert into public.credit_redeem_redemptions (code_id, workspace_id, user_id, credits)
    values (v_code.id, p_workspace_id, p_user_id, v_code.credits);
    v_redeemed := true;
  exception when unique_violation then
    raise exception 'CODE_ALREADY_REDEEMED';
  end;

  v_new_balance := v_balance + v_code.credits;

  update public.credit_balances
     set balance = v_new_balance,
         version = v_version + 1,
         updated_at = now()
   where workspace_id = p_workspace_id and version = v_version;

  if not found then
    raise exception 'CONCURRENT_MODIFICATION';
  end if;

  update public.credit_redeem_codes
     set used_count = used_count + 1
   where id = v_code.id;

  insert into public.credit_transactions
    (workspace_id, user_id, transaction_type, amount, balance_after, description, metadata)
  values
    (p_workspace_id, p_user_id, 'purchase', v_code.credits, v_new_balance,
     coalesce(v_code.note, 'Credit code redeemed'),
     jsonb_build_object('redeem_code_id', v_code.id, 'code', upper(btrim(p_code))));

  if v_code.plan is not null then
    update public.subscriptions
       set plan = v_code.plan,
           updated_at = now()
     where workspace_id = p_workspace_id;

    if not found then
      insert into public.subscriptions (workspace_id, plan) values (p_workspace_id, v_code.plan);
    end if;
  end if;

  return jsonb_build_object(
    'credits', v_code.credits,
    'balance', v_new_balance,
    'plan', coalesce(v_code.plan, (select plan from public.subscriptions where workspace_id = p_workspace_id)),
    'redeemed', v_redeemed
  );
end;
$$;

-- 带金额的函数默认对 PUBLIC 可执行 = 印钞机。收回到只剩 service_role。
revoke all on function public.redeem_credit_code(text, uuid, uuid) from public;
revoke all on function public.redeem_credit_code(text, uuid, uuid) from anon;
revoke all on function public.redeem_credit_code(text, uuid, uuid) from authenticated;
grant execute on function public.redeem_credit_code(text, uuid, uuid) to service_role;
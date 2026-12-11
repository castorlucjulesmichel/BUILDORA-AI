-- Construction contract payments: separate one-time payment for the accepted quote.
alter table public.payment_orders
  drop constraint if exists payment_orders_purpose_check;
alter table public.payment_orders
  add constraint payment_orders_purpose_check
  check (purpose in ('credit_pack','app_subscription','construction_quote'));
alter table public.payment_orders
  add column if not exists construction_quote_id uuid references public.construction_quotes(id) on delete restrict;

create or replace function public.buildora_settle_paypal_order(
  p_order_id uuid,
  p_provider_order_id text,
  p_capture_id text,
  p_amount_minor integer,
  p_currency text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.payment_orders%rowtype;
  v_balance integer;
  v_end timestamptz;
  v_quote public.construction_quotes%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service_role_required' using errcode = '42501';
  end if;
  if nullif(p_capture_id, '') is null or nullif(p_provider_order_id, '') is null then
    raise exception 'paypal_capture_reference_required';
  end if;
  select * into v_order from public.payment_orders where id = p_order_id for update;
  if not found then raise exception 'payment_order_not_found'; end if;
  if v_order.provider <> 'paypal' or v_order.provider_order_id <> p_provider_order_id then
    raise exception 'paypal_order_mismatch';
  end if;
  if v_order.amount_minor <> p_amount_minor or upper(v_order.currency) <> upper(p_currency) then
    raise exception 'paypal_amount_mismatch';
  end if;
  if v_order.status = 'completed' then
    return jsonb_build_object('settled', true, 'already_settled', true, 'order_id', v_order.id);
  end if;
  if v_order.status not in ('created','pending') then raise exception 'payment_order_not_payable'; end if;

  if v_order.purpose = 'credit_pack' then
    if coalesce(v_order.credits_to_grant, 0) <= 0 then raise exception 'credit_snapshot_missing'; end if;
    insert into public.credit_wallets(user_id, balance)
    values(v_order.owner_id, v_order.credits_to_grant)
    on conflict (user_id) do update
      set balance = public.credit_wallets.balance + excluded.balance, updated_at = now()
    returning balance into v_balance;
    insert into public.credit_transactions(user_id, transaction_type, amount, balance_after, description, reference_type, reference_id)
    values(v_order.owner_id, 'purchase', v_order.credits_to_grant, v_balance,
      'PayPal purchase of BUILDORA construction credits', 'payment_order', v_order.id);
  elsif v_order.purpose = 'app_subscription' then
    if v_order.project_id is null or v_order.app_admin_plan_code is null then raise exception 'app_subscription_snapshot_missing'; end if;
    if not exists (select 1 from public.projects p where p.id=v_order.project_id and p.owner_id=v_order.owner_id) then
      raise exception 'subscription_project_not_owned';
    end if;
    select greatest(coalesce(current_period_end, now()), now()) + interval '1 month'
      into v_end from public.app_subscriptions where project_id=v_order.project_id;
    insert into public.app_subscriptions(project_id,owner_id,status,plan_code,amount_minor,currency,current_period_start,current_period_end)
    values(v_order.project_id,v_order.owner_id,'active',v_order.app_admin_plan_code,v_order.amount_minor,v_order.currency,now(),coalesce(v_end,now()+interval '1 month'))
    on conflict (project_id) do update set owner_id=excluded.owner_id,status='active',plan_code=excluded.plan_code,
      amount_minor=excluded.amount_minor,currency=excluded.currency,current_period_start=now(),
      current_period_end=coalesce(v_end,now()+interval '1 month'),suspended_at=null,updated_at=now();
  elsif v_order.purpose = 'construction_quote' then
    if v_order.construction_quote_id is null then raise exception 'construction_quote_snapshot_missing'; end if;
    select * into v_quote from public.construction_quotes
      where id=v_order.construction_quote_id and owner_id=v_order.owner_id for update;
    if not found or v_quote.status <> 'accepted' then raise exception 'construction_quote_not_accepted'; end if;
    if v_quote.amount_minor <> v_order.amount_minor or upper(v_quote.currency) <> upper(v_order.currency) then
      raise exception 'construction_quote_amount_mismatch';
    end if;
    update public.construction_quotes set status='paid',updated_at=now() where id=v_quote.id;
    update public.construction_quote_requests set status='paid',updated_at=now() where id=v_quote.request_id;
  else
    raise exception 'unsupported_payment_purpose';
  end if;

  update public.payment_orders set status='completed',paypal_capture_id=p_capture_id,verified_at=now(),settled_at=now()
    where id=v_order.id;
  return jsonb_build_object('settled',true,'already_settled',false,'order_id',v_order.id);
end;
$$;
revoke all on function public.buildora_settle_paypal_order(uuid,text,text,integer,text) from public,anon,authenticated;
grant execute on function public.buildora_settle_paypal_order(uuid,text,text,integer,text) to service_role;

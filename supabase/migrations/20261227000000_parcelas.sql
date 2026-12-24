-- Compra parcelada: um gasto só, com uma parcela em cada fatura seguinte.

alter table public.expenses
  add column installments int not null default 1 check (installments between 1 and 48),
  -- parcelas quitadas antes de a compra entrar no app: não vão para nenhuma fatura
  add column paid_installments int not null default 0,
  -- fatura de cada parcela, na ordem; nulo nas já pagas. invoice_id é sempre a da primeira
  add column invoice_ids uuid[] not null default '{}',
  add constraint expenses_installments_amount check (amount_cents >= installments),
  add constraint expenses_paid_installments check (paid_installments between 0 and installments - 1);
create index expenses_invoice_ids_idx on public.expenses using gin (invoice_ids);

/* Os centavos que sobram da divisão vão para a primeira parcela. */
create function private.installment_cents(total bigint, n int, i int) returns bigint
language sql immutable set search_path = '' as $$
  select total / n + case when i = 1 then total % n else 0 end
$$;

create function private.invoice_of_month(c public.cards, m date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid; p private.invoice_plan;
begin
  select id into v from public.invoices where card_id = c.id and ref_month = m;
  if v is null then
    p := private.plan_for(c, m);
    insert into public.invoices (group_id, card_id, ref_month, closes_on, buys_until, due_original, due_on, due_reason)
    values (c.group_id, c.id, p.ref_month, p.closes_on, p.buys_until, p.due_original, p.due_on, p.due_reason)
    on conflict (card_id, ref_month) do nothing;
    select id into v from public.invoices where card_id = c.id and ref_month = m;
  end if;
  return v;
end $$;

create or replace function private.link_invoice() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c public.cards;
  same boolean := tg_op = 'UPDATE' and new.invoice_id is not null
    and new.card_id is not distinct from old.card_id and new.spent_on = old.spent_on;
  first date;
begin
  -- o vínculo só muda se a própria compra mudar de cartão, de data ou de parcelas
  if same and new.installments = old.installments and new.paid_installments = old.paid_installments then return new; end if;
  select * into c from public.cards where id = new.card_id and group_id = new.group_id;
  if c.kind is distinct from 'credit' then new.installments := 1; new.paid_installments := 0; end if;
  if not same then new.invoice_id := null; end if;
  new.invoice_ids := '{}';
  if c.kind = 'credit' and c.due_day is not null and new.deleted_at is null then
    if new.invoice_id is null then new.invoice_id := private.ensure_invoice(c, new.spent_on); end if;
    select ref_month into first from public.invoices where id = new.invoice_id;
    for i in 1..new.installments loop
      new.invoice_ids := new.invoice_ids || case when i > new.paid_installments
        then private.invoice_of_month(c, (first + make_interval(months => i - 1))::date) end;
    end loop;
  end if;
  return new;
end $$;

create or replace function private.sum_invoice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.invoices v
  set total_cents = (
        select coalesce(sum(private.installment_cents(e.amount_cents, e.installments, u.i::int)), 0)
        from public.expenses e, unnest(e.invoice_ids) with ordinality u (id, i)
        where e.invoice_ids @> array[v.id] and u.id = v.id and e.deleted_at is null),
      updated_at = clock_timestamp()
  where v.id = any (new.invoice_ids || case when tg_op = 'UPDATE' then old.invoice_ids end);
  return null;
end $$;

-- compras que já tinham fatura
update public.expenses set invoice_ids = array[invoice_id] where invoice_id is not null;

/* Agora também atualiza as faturas distantes que já receberam parcelas. */
create or replace function private.refresh_card(c public.cards) returns void
language plpgsql security definer set search_path = '' as $$
declare
  today date := private.group_today(c.group_id);
  p private.invoice_plan;
  m date;
begin
  if c.due_day is null or c.kind <> 'credit' or c.archived_at is not null then return; end if;
  for m in
    select (date_trunc('month', today) + make_interval(months => i))::date from generate_series(0, 7) i
    union select ref_month from public.invoices where card_id = c.id and buys_until >= today
    order by 1
  loop
    p := private.plan_for(c, m);
    continue when p.buys_until < today;
    insert into public.invoices as v (group_id, card_id, ref_month, closes_on, buys_until, due_original, due_on, due_reason)
    values (c.group_id, c.id, p.ref_month, p.closes_on, p.buys_until, p.due_original, p.due_on, p.due_reason)
    on conflict (card_id, ref_month) do update
      set closes_on = excluded.closes_on, buys_until = excluded.buys_until, due_original = excluded.due_original,
          due_on = excluded.due_on, due_reason = excluded.due_reason, updated_at = clock_timestamp()
      where v.buys_until >= today
        and (v.closes_on, v.buys_until, v.due_original, v.due_on, v.due_reason)
            is distinct from (excluded.closes_on, excluded.buys_until, excluded.due_original, excluded.due_on, excluded.due_reason);
  end loop;
  update public.expenses set card_id = card_id where card_id = c.id and invoice_id is null and deleted_at is null;
end $$;

/* Uma compra com qualquer parcela em fatura paga mantém todos os vínculos. */
create or replace function public.rebuild_card(card uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.cards; v public.invoices; p private.invoice_plan;
begin
  select * into c from public.cards where id = card for update;
  if private.my_role(c.group_id) is null or private.my_role(c.group_id) not in ('admin', 'member') then
    raise exception 'Você não tem permissão para fazer isso neste grupo.' using errcode = '42501';
  end if;
  if c.due_day is null then return; end if;
  for v in select * from public.invoices i where i.card_id = c.id
           and not exists (select 1 from public.invoice_payments y where y.invoice_id = i.id and y.deleted_at is null) loop
    p := private.plan_for(c, v.ref_month);
    update public.invoices set closes_on = p.closes_on, buys_until = p.buys_until, due_original = p.due_original,
      due_on = p.due_on, due_reason = p.due_reason, updated_at = clock_timestamp() where id = v.id;
  end loop;
  update public.expenses e set invoice_id = null
  where e.card_id = c.id and e.deleted_at is null
    and not exists (select 1 from public.invoice_payments y where y.invoice_id = any (e.invoice_ids) and y.deleted_at is null);
  perform private.refresh_card(c);
end $$;

grant insert (installments, paid_installments), update (installments, paid_installments) on public.expenses to authenticated;
revoke execute on function private.installment_cents(bigint, int, int), private.invoice_of_month(public.cards, date) from public, anon;

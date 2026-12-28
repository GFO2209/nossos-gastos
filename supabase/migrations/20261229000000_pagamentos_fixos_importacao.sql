-- Pagamentos de dívidas, gastos fixos, assinaturas e importação de faturas.
-- Só acrescenta: nenhuma linha existente é apagada.

-- ---------------------------------------------------------------- Dívidas

alter table public.debts
  alter column amount_cents drop not null,              -- acordo sem o valor original
  add column prior_paid_cents bigint not null default 0 check (prior_paid_cents between 0 and 9999999999), -- pago antes de usar o app
  add column down_payment_cents bigint not null default 0 check (down_payment_cents between 0 and 9999999999),
  add column down_payment_on date,
  add column installment_cents bigint check (installment_cents between 1 and 9999999999), -- nulo: divisão igual
  add column first_due_on date,
  add column every int not null default 1 check (every between 1 and 366),
  add column unit text not null default 'month' check (unit in ('day', 'month')),
  add column responsible_id uuid references public.profiles (id),
  add constraint debts_some_value check (amount_cents is not null or negotiated_cents is not null),
  add constraint debts_id_group unique (id, group_id);
create index debts_responsible_idx on public.debts (responsible_id);

-- o que já estava marcado como parcela paga vira valor pago, com a mesma conta que o app fazia
update public.debts set prior_paid_cents =
    (coalesce(negotiated_cents, amount_cents) / installments) * paid_installments + coalesce(negotiated_cents, amount_cents) % installments
  where negotiated and paid_installments > 0 and installments > 0;

alter table public.subscriptions
  add column next_due_on date,                          -- nulo: último pagamento + período
  add constraint subscriptions_id_group unique (id, group_id);
alter table public.expenses add constraint expenses_id_group unique (id, group_id);

-- ---------------------------------------------------------------- Gastos fixos

create table public.fixed_expenses (
  id             uuid primary key,
  group_id       uuid not null references public.groups (id) on delete cascade,
  user_id        uuid not null default auth.uid() references public.profiles (id),
  name           text not null check (char_length(btrim(name)) between 1 and 80),
  description    text not null default '' check (char_length(description) <= 200),
  amount_cents   bigint not null check (amount_cents between 1 and 9999999999),
  category       text not null default 'Outros' check (char_length(category) between 1 and 40),
  first_due_on   date not null check (first_due_on >= date '2000-01-01'), -- o dia dele vale para os próximos
  every          int not null default 1 check (every between 1 and 366),
  unit           text not null default 'month' check (unit in ('day', 'month')),
  starts_on      date not null check (starts_on >= date '2000-01-01'),
  ends_on        date,
  from_on        date not null default date '2000-01-01', -- vencimentos anteriores não são gerados
  responsible_id uuid references public.profiles (id),
  card_id        uuid,
  notes          text not null default '' check (char_length(notes) <= 500),
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  unique (id, group_id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (card_id, group_id) references public.cards (id, group_id)
);
create index fixed_expenses_group_updated_idx on public.fixed_expenses (group_id, updated_at, id);
create index fixed_expenses_user_idx on public.fixed_expenses (user_id);
create index fixed_expenses_responsible_idx on public.fixed_expenses (responsible_id);
create index fixed_expenses_card_idx on public.fixed_expenses (card_id, group_id);

-- Cada vencimento existe uma vez só: (gasto fixo, data).
create table public.fixed_occurrences (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups (id) on delete cascade,
  fixed_id     uuid not null,
  due_on       date not null,
  amount_cents bigint not null,
  canceled     boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,                             -- deixou de existir ao mudar a recorrência
  unique (id, group_id),
  unique (fixed_id, due_on),
  foreign key (fixed_id, group_id) references public.fixed_expenses (id, group_id) on delete cascade
);
create index fixed_occurrences_group_updated_idx on public.fixed_occurrences (group_id, updated_at, id);
create index fixed_occurrences_fixed_idx on public.fixed_occurrences (fixed_id, group_id);

-- ---------------------------------------------------------------- Pagamentos

-- Um registro para cada pagamento confirmado. O id nasce no aparelho: reenviar não duplica.
create table public.payments (
  id              uuid primary key,
  group_id        uuid not null references public.groups (id) on delete cascade,
  user_id         uuid not null default auth.uid() references public.profiles (id), -- quem registrou
  payer_id        uuid references public.profiles (id),                             -- quem pagou
  debt_id         uuid,
  occurrence_id   uuid,
  subscription_id uuid,
  due_on          date,                                 -- vencimento quitado (gasto fixo e assinatura)
  amount_cents    bigint not null check (amount_cents between 1 and 9999999999),
  discount_cents  bigint not null default 0 check (discount_cents between 0 and 9999999999),
  paid_on         date not null check (paid_on >= date '2000-01-01'),
  card_id         uuid,                                 -- forma de pagamento
  note            text not null default '' check (char_length(note) <= 300),
  launch          boolean not null default false,       -- criou o gasto em expenses
  expense_id      uuid,                                 -- criado aqui ou já existente
  repeat_ok       boolean not null default false,       -- a pessoa confirmou que não é repetido
  prev_paid_on    date,                                 -- assinatura: para o estorno
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,                          -- estornado
  check (num_nonnulls(debt_id, occurrence_id, subscription_id) = 1),
  check (discount_cents = 0 or debt_id is not null),
  foreign key (debt_id, group_id) references public.debts (id, group_id),
  foreign key (occurrence_id, group_id) references public.fixed_occurrences (id, group_id),
  foreign key (subscription_id, group_id) references public.subscriptions (id, group_id),
  foreign key (card_id, group_id) references public.cards (id, group_id),
  foreign key (expense_id, group_id) references public.expenses (id, group_id)
);
create index payments_group_updated_idx on public.payments (group_id, updated_at, id);
create index payments_debt_idx on public.payments (debt_id, group_id);
create index payments_user_idx on public.payments (user_id);
create index payments_payer_idx on public.payments (payer_id);
create index payments_card_idx on public.payments (card_id, group_id);
create index payments_occurrence_idx on public.payments (occurrence_id, group_id);
create index payments_subscription_idx on public.payments (subscription_id, group_id);
create unique index payments_one_per_occurrence on public.payments (occurrence_id) where deleted_at is null;
create unique index payments_one_per_renewal on public.payments (subscription_id, due_on) where deleted_at is null;
create unique index payments_one_per_expense on public.payments (expense_id) where deleted_at is null;

-- ---------------------------------------------------------------- Importação de faturas

create table public.invoice_imports (
  id           uuid primary key,
  group_id     uuid not null references public.groups (id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles (id),
  card_id      uuid not null,
  invoice_id   uuid not null,
  file_name    text not null default '' check (char_length(file_name) <= 200),
  file_hash    text not null default '' check (char_length(file_hash) <= 100),
  issuer       text not null default '' check (char_length(issuer) <= 60),
  holder       text not null default '' check (char_length(holder) <= 80),
  total_cents  bigint,                                  -- total escrito na fatura
  created_count int not null default 0,
  skipped_count int not null default 0,
  moved_count   int not null default 0,
  undo         jsonb not null default '{}',
  undone_by    uuid references public.profiles (id),
  undone_at    timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  unique (id, group_id),
  foreign key (card_id, group_id) references public.cards (id, group_id),
  foreign key (invoice_id, group_id) references public.invoices (id, group_id)
);
create index invoice_imports_group_updated_idx on public.invoice_imports (group_id, updated_at, id);
create index invoice_imports_card_idx on public.invoice_imports (card_id, group_id);
create index invoice_imports_invoice_idx on public.invoice_imports (invoice_id, group_id);
create index invoice_imports_user_idx on public.invoice_imports (user_id);

alter table public.cards add column last4 text not null default '' check (last4 ~ '^([0-9]{4})?$');
alter table public.invoices add column locked boolean not null default false; -- datas confirmadas pela fatura do banco
alter table public.expenses
  add column import_id uuid,
  add column import_key text,                           -- identidade da compra na fatura do banco
  add column anchored boolean not null default false,   -- fatura definida pelo banco, não pela data da compra
  add foreign key (import_id, group_id) references public.invoice_imports (id, group_id);
create index expenses_import_idx on public.expenses (import_id, group_id);
create unique index expenses_import_key on public.expenses (card_id, import_key) where deleted_at is null and import_key is not null;
alter table public.invoice_payments
  add column kind text not null default 'payment' check (kind in ('payment', 'credit')), -- crédito: estorno lançado pelo banco
  add column payer_id uuid references public.profiles (id),
  add column card_id uuid,
  add column note text not null default '' check (char_length(note) <= 300),
  add column import_id uuid,
  add column import_key text,
  add foreign key (card_id, group_id) references public.cards (id, group_id),
  add foreign key (import_id, group_id) references public.invoice_imports (id, group_id);
create index invoice_payments_import_idx on public.invoice_payments (import_id, group_id);
create index invoice_payments_card_idx on public.invoice_payments (card_id, group_id);
create index invoice_payments_payer_idx on public.invoice_payments (payer_id);
create unique index invoice_payments_import_key on public.invoice_payments (import_key) where deleted_at is null and import_key is not null;

-- ---------------------------------------------------------------- Histórico de alterações

create table public.change_log (
  id         bigint generated always as identity primary key,
  group_id   uuid not null references public.groups (id) on delete cascade,
  entity     text not null,
  row_id     uuid not null,
  user_id    uuid references public.profiles (id),
  changed_at timestamptz not null default now(),
  before     jsonb not null,
  after      jsonb not null
);
create index change_log_row_idx on public.change_log (row_id, id);
create index change_log_group_idx on public.change_log (group_id);
create index change_log_user_idx on public.change_log (user_id);

create function private.log_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare was jsonb; now_ jsonb;
begin
  if auth.uid() is null then return null; end if;       -- rotina diária
  select coalesce(jsonb_object_agg(o.key, o.value), '{}'), coalesce(jsonb_object_agg(o.key, to_jsonb(new) -> o.key), '{}') into was, now_
  from jsonb_each(to_jsonb(old) - array['updated_at', 'from_on', 'undo']) o where o.value is distinct from to_jsonb(new) -> o.key;
  if was <> '{}' then
    insert into public.change_log (group_id, entity, row_id, user_id, before, after)
    values (new.group_id, tg_table_name, new.id, auth.uid(), was, now_);
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------- Recorrência

/* k-ésimo vencimento. Dia 31 em mês curto vira o último dia, sem perder o 31 nos seguintes. */
create function private.due_at(first date, every int, unit text, k int) returns date
language sql immutable set search_path = '' as $$
  select case unit when 'day' then first + every * k else (first + make_interval(months => every * k))::date end
$$;

create function private.occurrence_paid(o uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.payments where occurrence_id = o and deleted_at is null)
$$;

/* Gera os vencimentos até 35 dias à frente e sempre pelo menos um futuro em aberto. */
create function private.refresh_fixed(f public.fixed_expenses) returns void
language plpgsql security definer set search_path = '' as $$
declare
  today date := private.group_today(f.group_id);
  d date;
  dates date[] := '{}';
  o uuid;
begin
  if f.active and f.deleted_at is null then
    for k in 0..5000 loop
      d := private.due_at(f.first_due_on, f.every, f.unit, k);
      exit when d > f.ends_on;
      continue when d < f.from_on;
      dates := dates || d;
      insert into public.fixed_occurrences as x (group_id, fixed_id, due_on, amount_cents)
      values (f.group_id, f.id, d, f.amount_cents)
      on conflict (fixed_id, due_on) do update set amount_cents = excluded.amount_cents, deleted_at = null
        where x.deleted_at is not null
           or (x.amount_cents <> excluded.amount_cents and x.due_on >= today and not x.canceled and not private.occurrence_paid(x.id));
      select id into o from public.fixed_occurrences where fixed_id = f.id and due_on = d;
      exit when d > today + 35 and not private.occurrence_paid(o);
    end loop;
  end if;
  -- pausar ou mudar a regra tira os próximos; excluir tira também os atrasados. Pagos nunca saem.
  update public.fixed_occurrences x set deleted_at = now()
  where x.fixed_id = f.id and x.deleted_at is null and not x.canceled and not private.occurrence_paid(x.id)
    and x.due_on <> all (dates) and (x.due_on >= today or f.deleted_at is not null);
end $$;

create or replace function private.refresh_all() returns void
language plpgsql security definer set search_path = '' as $$
declare c public.cards; f public.fixed_expenses;
begin
  for c in select * from public.cards where kind = 'credit' loop perform private.refresh_card(c); end loop;
  for f in select * from public.fixed_expenses where active and deleted_at is null loop perform private.refresh_fixed(f); end loop;
end $$;

create function private.require_payer(gid uuid, uid uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if uid is not null and not exists (select 1 from public.group_members where group_id = gid and user_id = uid) then
    raise exception 'O responsável precisa ser do grupo.' using errcode = '23514';
  end if;
end $$;

create function private.check_fixed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.name := btrim(new.name);
  if new.card_id is not null or new.responsible_id is not null then perform private.require_payer(new.group_id, new.responsible_id); end if;
  if tg_op = 'INSERT' or (new.first_due_on, new.every, new.unit, new.starts_on) is distinct from (old.first_due_on, old.every, old.unit, old.starts_on) then
    new.from_on := greatest(new.first_due_on, new.starts_on);
  elsif new.active and not old.active then
    new.from_on := greatest(old.from_on, private.group_today(new.group_id)); -- o tempo em pausa não vira atraso
  end if;
  return new;
end $$;
create function private.fixed_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform private.refresh_fixed(new); return null; end $$;
create trigger fixed_check before insert or update on public.fixed_expenses for each row execute function private.check_fixed();
create trigger fixed_touch before insert or update on public.fixed_expenses for each row execute function private.touch_row();
create trigger fixed_changed after insert or update on public.fixed_expenses for each row execute function private.fixed_changed();
create trigger fixed_log after update on public.fixed_expenses for each row execute function private.log_change();

create function private.check_occurrence() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.canceled and not old.canceled and private.occurrence_paid(new.id) then
    raise exception 'Este vencimento já foi pago. Estorne o pagamento antes de cancelar.' using errcode = 'P0001';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger occurrences_check before update on public.fixed_occurrences for each row execute function private.check_occurrence();
create trigger occurrences_log after update of canceled on public.fixed_occurrences for each row execute function private.log_change();

create function private.check_debt() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.responsible_id is not null then perform private.require_payer(new.group_id, new.responsible_id); end if;
  return new;
end $$;
create trigger debts_check before insert or update on public.debts for each row execute function private.check_debt();
create trigger debts_log after update on public.debts for each row execute function private.log_change();

-- ---------------------------------------------------------------- Confirmação de pagamento

/* Quanto falta: valor do acordo (ou original) menos o já pago e os descontos. */
create function private.debt_rest(d public.debts, except_id uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select case when d.negotiated then coalesce(d.negotiated_cents, d.amount_cents) else coalesce(d.amount_cents, d.negotiated_cents) end
    - d.prior_paid_cents
    - (select coalesce(sum(amount_cents + discount_cents), 0) from public.payments where debt_id = d.id and deleted_at is null and id <> except_id)
$$;

/* Tudo na mesma transação: confere, grava o pagamento e cria (ou ajusta, ou desfaz) o gasto ligado a ele. */
create function private.settle_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  d public.debts; o public.fixed_occurrences; f public.fixed_expenses; s public.subscriptions; e public.expenses;
  label text; cat text;
begin
  if tg_op = 'UPDATE' and old.deleted_at is not null then
    if (new.amount_cents, new.discount_cents, new.paid_on, new.card_id, new.payer_id, new.note)
       is not distinct from (old.amount_cents, old.discount_cents, old.paid_on, old.card_id, old.payer_id, old.note) then return old; end if;
    raise exception 'Este pagamento já foi estornado.' using errcode = 'P0001';
  end if;
  perform private.not_in_future(new.paid_on);
  perform private.require_payer(new.group_id, new.payer_id);
  new.note := btrim(new.note);

  -- a trava na linha de origem coloca em fila dois aparelhos que confirmam ao mesmo tempo
  if new.debt_id is not null then
    select * into d from public.debts where id = new.debt_id and group_id = new.group_id for update;
    if d.id is null then raise exception 'Dívida não encontrada.' using errcode = 'P0002'; end if;
    label := left('Dívida: ' || d.description, 120);
    if tg_op = 'INSERT' then
      if d.deleted_at is not null then raise exception 'Esta dívida foi retirada da lista.' using errcode = 'P0001'; end if;
      if private.debt_rest(d, new.id) <= 0 then raise exception 'Esta dívida já está quitada.' using errcode = 'P0001'; end if;
      if not new.repeat_ok and exists (select 1 from public.payments p where p.debt_id = d.id and p.deleted_at is null and p.id <> new.id
          and p.amount_cents = new.amount_cents and p.paid_on = new.paid_on) then
        raise exception 'Já existe um pagamento igual nesta data. Confira o histórico da dívida.' using errcode = 'P0001';
      end if;
    end if;
    new.due_on := null;
  elsif new.occurrence_id is not null then
    select * into o from public.fixed_occurrences where id = new.occurrence_id and group_id = new.group_id for update;
    if o.id is null then raise exception 'Vencimento não encontrado.' using errcode = 'P0002'; end if;
    select * into f from public.fixed_expenses where id = o.fixed_id;
    label := f.name; cat := f.category;
    if tg_op = 'INSERT' then
      if o.canceled or o.deleted_at is not null then raise exception 'Este vencimento foi cancelado.' using errcode = 'P0001'; end if;
      if private.occurrence_paid(o.id) then raise exception 'Este vencimento já foi pago.' using errcode = 'P0001'; end if;
    end if;
    new.due_on := o.due_on;
  else
    select * into s from public.subscriptions where id = new.subscription_id and group_id = new.group_id for update;
    if s.id is null then raise exception 'Assinatura não encontrada.' using errcode = 'P0002'; end if;
    label := s.service;
    if tg_op = 'INSERT' then
      if s.deleted_at is not null then raise exception 'Esta assinatura foi excluída.' using errcode = 'P0001'; end if;
      if new.due_on is distinct from coalesce(s.next_due_on, private.renewal(s, s.last_paid_on)) then
        raise exception 'Este vencimento já foi pago ou mudou de data.' using errcode = 'P0001';
      end if;
      new.prev_paid_on := s.last_paid_on;
    end if;
  end if;

  perform set_config('app.settling', '1', true);
  if tg_op = 'INSERT' then
    if new.launch then
      new.expense_id := gen_random_uuid();
      insert into public.expenses (id, group_id, user_id, amount_cents, description, category_id, card_id, spent_on)
      values (new.expense_id, new.group_id, new.user_id, new.amount_cents, label,
              (select id from public.categories where group_id = new.group_id and archived_at is null and name ilike '%' || cat || '%' order by position limit 1),
              new.card_id, new.paid_on);
    elsif new.expense_id is not null then
      select * into e from public.expenses where id = new.expense_id and group_id = new.group_id for update;
      if e.id is null or e.deleted_at is not null then raise exception 'O gasto escolhido não existe mais.' using errcode = 'P0001'; end if;
      if exists (select 1 from public.payments where expense_id = e.id and deleted_at is null) then
        raise exception 'Este gasto já está ligado a outro pagamento.' using errcode = 'P0001';
      end if;
    end if;
  elsif new.launch and new.expense_id is not null then
    if new.deleted_at is not null then
      update public.expenses set deleted_at = now() where id = new.expense_id and deleted_at is null;
    elsif (new.amount_cents, new.paid_on, new.card_id) is distinct from (old.amount_cents, old.paid_on, old.card_id) then
      update public.expenses set amount_cents = new.amount_cents, spent_on = new.paid_on, card_id = new.card_id where id = new.expense_id;
    end if;
  end if;
  perform set_config('app.settling', '', true);
  return new;
end $$;

create function private.renewal(s public.subscriptions, d date) returns date
language sql immutable set search_path = '' as $$
  select (d + make_interval(months => case s.period when 'monthly' then 1 when 'semiannual' then 6 else 12 end))::date
$$;

create function private.payment_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions; f public.fixed_expenses;
begin
  if new.subscription_id is not null then
    select * into s from public.subscriptions where id = new.subscription_id;
    perform set_config('app.settling', '1', true);
    if tg_op = 'INSERT' then
      update public.subscriptions set last_paid_on = new.paid_on, next_due_on = private.renewal(s, new.due_on) where id = s.id;
    elsif new.deleted_at is not null and old.deleted_at is null then
      -- só volta a data se este ainda for o último pagamento
      if s.next_due_on = private.renewal(s, new.due_on) then
        update public.subscriptions set last_paid_on = new.prev_paid_on, next_due_on = new.due_on where id = s.id;
      end if;
    elsif new.paid_on <> old.paid_on and s.last_paid_on = old.paid_on then
      update public.subscriptions set last_paid_on = new.paid_on where id = s.id;
    end if;
    perform set_config('app.settling', '', true);
  elsif new.occurrence_id is not null then
    select x.* into f from public.fixed_expenses x join public.fixed_occurrences o on o.fixed_id = x.id where o.id = new.occurrence_id;
    perform private.refresh_fixed(f);
  end if;
  return null;
end $$;
create trigger payments_settle before insert or update on public.payments for each row execute function private.settle_payment();
create trigger payments_touch before insert or update on public.payments for each row execute function private.touch_row();
create trigger payments_changed after insert or update on public.payments for each row execute function private.payment_changed();
create trigger payments_log after update on public.payments for each row execute function private.log_change();
create trigger invoice_payments_log after update on public.invoice_payments for each row execute function private.log_change();

/* Mudar à mão a data do último pagamento ou o período volta a contar a partir dela. */
create function private.subscription_dates() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('app.settling', true), '') <> '1'
     and (new.last_paid_on, new.period) is distinct from (old.last_paid_on, old.period) then new.next_due_on := null; end if;
  return new;
end $$;
create trigger subscriptions_dates before update on public.subscriptions for each row execute function private.subscription_dates();
create trigger subscriptions_log after update on public.subscriptions for each row execute function private.log_change();

/* Gasto criado por um pagamento só muda junto com ele. */
create function private.guard_expense() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('app.settling', true), '') <> '1'
     and (new.amount_cents, new.spent_on, new.card_id, new.installments, new.deleted_at is null)
         is distinct from (old.amount_cents, old.spent_on, old.card_id, old.installments, old.deleted_at is null)
     and exists (select 1 from public.payments where expense_id = new.id and deleted_at is null and (launch or new.deleted_at is not null)) then
    raise exception 'Este gasto faz parte de um pagamento confirmado. Altere ou estorne o pagamento.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger expenses_guard before update on public.expenses for each row execute function private.guard_expense();

create or replace function private.check_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.not_in_future(new.paid_on);
  perform private.require_payer(new.group_id, new.payer_id);
  return new;
end $$;

-- ---------------------------------------------------------------- Vínculo com a fatura

create or replace function private.link_invoice() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c public.cards;
  -- na importação a fatura vem do banco emissor; anchored não pode ser escrito pelo aplicativo
  given boolean := new.anchored and new.invoice_id is not null and (tg_op = 'INSERT' or new.invoice_id is distinct from old.invoice_id);
  same boolean := given or (tg_op = 'UPDATE' and new.invoice_id is not null
    and new.card_id is not distinct from old.card_id and new.spent_on = old.spent_on);
  first date;
begin
  -- o vínculo só muda se a própria compra mudar de cartão, de data ou de parcelas
  if same and not given and new.installments = old.installments and new.paid_installments = old.paid_installments then return new; end if;
  select * into c from public.cards where id = new.card_id and group_id = new.group_id;
  if c.kind is distinct from 'credit' then new.installments := 1; new.paid_installments := 0; end if;
  if not same then new.invoice_id := null; new.anchored := false; end if;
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

/* Igual à anterior, sem mexer nas faturas com datas confirmadas pelo banco. */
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
      where v.buys_until >= today and not v.locked
        and (v.closes_on, v.buys_until, v.due_original, v.due_on, v.due_reason)
            is distinct from (excluded.closes_on, excluded.buys_until, excluded.due_original, excluded.due_on, excluded.due_reason);
  end loop;
  update public.expenses set card_id = card_id where card_id = c.id and invoice_id is null and deleted_at is null;
end $$;

create or replace function public.rebuild_card(card uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.cards; v public.invoices; p private.invoice_plan;
begin
  select * into c from public.cards where id = card for update;
  if private.my_role(c.group_id) is null or private.my_role(c.group_id) not in ('admin', 'member') then
    raise exception 'Você não tem permissão para fazer isso neste grupo.' using errcode = '42501';
  end if;
  if c.due_day is null then return; end if;
  for v in select * from public.invoices i where i.card_id = c.id and not i.locked
           and not exists (select 1 from public.invoice_payments y where y.invoice_id = i.id and y.deleted_at is null) loop
    p := private.plan_for(c, v.ref_month);
    update public.invoices set closes_on = p.closes_on, buys_until = p.buys_until, due_original = p.due_original,
      due_on = p.due_on, due_reason = p.due_reason, updated_at = clock_timestamp() where id = v.id;
  end loop;
  update public.expenses e set invoice_id = null
  where e.card_id = c.id and e.deleted_at is null and not e.anchored
    and not exists (select 1 from public.invoice_payments y where y.invoice_id = any (e.invoice_ids) and y.deleted_at is null);
  perform private.refresh_card(c);
end $$;

-- ---------------------------------------------------------------- Importar e desfazer

create function private.require_writer(gid uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(private.my_role(gid), '') not in ('admin', 'member') then
    raise exception 'Você não tem permissão para fazer isso neste grupo.' using errcode = '42501';
  end if;
end $$;

/*
 * p: { id, card_id, due_on, closes_on?, total_cents?, file_name, file_hash, issuer, holder, last4,
 *      lines: [{ kind: purchase|credit|payment, key, description, date, amount_cents, number, of, category_id, expense_id? }] }
 * amount_cents é o valor da parcela. Com expense_id, a compra já existe e só muda de fatura.
 */
create function public.import_invoice(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  c public.cards; v public.invoices; prev uuid; done public.invoice_imports; e public.expenses; l record;
  due date := (p ->> 'due_on')::date; closes date := (p ->> 'closes_on')::date;
  imp uuid := (p ->> 'id')::uuid;
  anchor uuid;
  made int := 0; skipped int := 0; moved int := 0; settled int := 0; n int;
  moves jsonb := '[]'; dates jsonb;
begin
  -- uma importação por vez em cada cartão
  select * into c from public.cards where id = (p ->> 'card_id')::uuid for update;
  if c.id is null then raise exception 'Cartão não encontrado.' using errcode = 'P0002'; end if;
  perform private.require_writer(c.group_id);
  select * into done from public.invoice_imports where id = imp;
  if done.id is not null then -- mesma confirmação reenviada
    if done.group_id <> c.group_id then raise exception 'Importação inválida.' using errcode = 'P0001'; end if;
    return jsonb_build_object('created', done.created_count, 'skipped', done.skipped_count, 'moved', done.moved_count, 'again', true);
  end if;
  if c.kind <> 'credit' or c.due_day is null then raise exception 'Informe o vencimento do cartão antes de importar.' using errcode = 'P0001'; end if;
  if due is null or due not between date '2015-01-01' and current_date + 400 then raise exception 'Confira o vencimento da fatura.' using errcode = 'P0001'; end if;
  if jsonb_array_length(p -> 'lines') > 1000 then raise exception 'Fatura com lançamentos demais.' using errcode = 'P0001'; end if;

  -- o vencimento em dia útil pode cair no mês seguinte ao de referência
  select * into v from public.invoices where card_id = c.id and due in (due_on, due_original) order by ref_month limit 1;
  if v.id is null then
    -- em dois passos: a mesma consulta não enxergaria a fatura criada pela função
    anchor := private.invoice_of_month(c, date_trunc('month', due)::date);
    select * into v from public.invoices where id = anchor;
  end if;
  dates := jsonb_build_object('invoice_id', v.id, 'closes_on', v.closes_on, 'buys_until', v.buys_until, 'due_on', v.due_on, 'locked', v.locked);
  if abs(due - v.due_on) <= 15 and (closes is null or (closes < due and abs(closes - v.closes_on) <= 15)) then
    update public.invoices set due_on = due, closes_on = coalesce(closes, closes_on),
      buys_until = coalesce(closes - case when c.closing_day_included then 0 else 1 end, buys_until),
      locked = true, updated_at = clock_timestamp() where id = v.id;
  end if;

  insert into public.invoice_imports (id, group_id, user_id, card_id, invoice_id, file_name, file_hash, issuer, holder, total_cents)
  values (imp, c.group_id, uid, c.id, v.id, left(coalesce(p ->> 'file_name', ''), 200), left(coalesce(p ->> 'file_hash', ''), 100),
          left(coalesce(p ->> 'issuer', ''), 60), left(coalesce(p ->> 'holder', ''), 80), (p ->> 'total_cents')::bigint);

  for l in select * from jsonb_to_recordset(p -> 'lines') as x (kind text, key text, description text, date date, amount_cents bigint,
                                                                number int, "of" int, category_id uuid, expense_id uuid) loop
    if l.key is null or l.amount_cents is null or l.date is null then raise exception 'Há lançamentos incompletos.' using errcode = 'P0001'; end if;
    if l.kind = 'purchase' then
      l.number := coalesce(l.number, 1); l."of" := coalesce(l."of", 1);
      if l.number not between 1 and l."of" or l."of" > 48 then raise exception 'Confira as parcelas de %.', l.description using errcode = 'P0001'; end if;
      anchor := private.invoice_of_month(c, (v.ref_month - make_interval(months => l.number - 1))::date);
      if l.expense_id is not null then
        select * into e from public.expenses where id = l.expense_id and group_id = c.group_id and card_id = c.id and deleted_at is null;
        if e.id is null or e.installments <> l."of" then raise exception 'A compra % mudou. Revise a importação.', l.description using errcode = 'P0001'; end if;
        if e.invoice_id is distinct from anchor then
          moves := moves || jsonb_build_object('id', e.id, 'invoice_id', e.invoice_id, 'anchored', e.anchored);
          update public.expenses set invoice_id = anchor, anchored = true where id = e.id;
          moved := moved + 1;
        else skipped := skipped + 1; end if;
      else
        insert into public.expenses (id, group_id, user_id, amount_cents, description, category_id, card_id, spent_on,
                                     installments, paid_installments, invoice_id, anchored, import_id, import_key)
        values (gen_random_uuid(), c.group_id, uid, l.amount_cents * l."of", left(l.description, 120), l.category_id, c.id, l.date,
                l."of", l.number - 1, anchor, true, imp, l.key)
        on conflict (card_id, import_key) where deleted_at is null and import_key is not null do nothing;
        get diagnostics n = row_count;
        made := made + n; skipped := skipped + 1 - n;
      end if;
    elsif l.kind in ('credit', 'payment') then
      -- crédito abate esta fatura; pagamento recebido quita a anterior
      if l.kind = 'payment' then prev := private.invoice_of_month(c, (v.ref_month - interval '1 month')::date); end if;
      insert into public.invoice_payments (id, group_id, user_id, invoice_id, amount_cents, paid_on, kind, note, import_id, import_key)
      values (gen_random_uuid(), c.group_id, uid, case l.kind when 'credit' then v.id else prev end, l.amount_cents, l.date, l.kind,
              left(l.description, 300), imp, c.id || ':' || l.key)
      on conflict (import_key) where deleted_at is null and import_key is not null do nothing;
      get diagnostics n = row_count;
      settled := settled + n; skipped := skipped + 1 - n;
    else raise exception 'Lançamento de tipo desconhecido.' using errcode = 'P0001'; end if;
  end loop;

  if (p ->> 'last4') ~ '^[0-9]{4}$' and c.last4 = '' then update public.cards set last4 = p ->> 'last4' where id = c.id; end if;
  update public.invoice_imports set created_count = made + settled, skipped_count = skipped, moved_count = moved,
    undo = jsonb_build_object('moves', moves, 'dates', dates) where id = imp;
  return jsonb_build_object('created', made + settled, 'skipped', skipped, 'moved', moved, 'again', false);
end $$;

/* Desfaz só o que a importação criou ou moveu. O que já existia volta para onde estava. */
create function public.undo_import(import uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.invoice_imports; m record; d jsonb;
begin
  select * into i from public.invoice_imports where id = import;
  perform private.require_writer(i.group_id);
  perform 1 from public.cards where id = i.card_id for update;
  select * into i from public.invoice_imports where id = import for update;
  if i.undone_at is not null then return; end if;
  if exists (select 1 from public.payments y join public.expenses e on e.id = y.expense_id where e.import_id = i.id and y.deleted_at is null) then
    raise exception 'Um lançamento desta fatura está ligado a um pagamento confirmado. Estorne o pagamento antes.' using errcode = 'P0001';
  end if;
  update public.expenses set deleted_at = now() where import_id = i.id and deleted_at is null;
  update public.invoice_payments set deleted_at = now() where import_id = i.id and deleted_at is null;
  for m in select * from jsonb_to_recordset(i.undo -> 'moves') as x (id uuid, invoice_id uuid, anchored boolean) loop
    -- primeiro move (exige anchored), depois devolve a marca original
    update public.expenses set invoice_id = m.invoice_id, anchored = true where id = m.id and deleted_at is null and card_id = i.card_id and m.invoice_id is not null;
    update public.expenses set anchored = m.anchored where id = m.id and deleted_at is null;
  end loop;
  -- as datas de antes da primeira importação desta fatura, seja qual for a ordem em que se desfaz
  select x.undo -> 'dates' into d from public.invoice_imports x
  where x.invoice_id = i.invoice_id and (x.undo -> 'dates' ->> 'locked') = 'false' order by x.created_at desc, x.id limit 1;
  if d is not null and not exists (select 1 from public.invoice_imports x where x.invoice_id = i.invoice_id and x.id <> i.id and x.undone_at is null) then
    update public.invoices set closes_on = (d ->> 'closes_on')::date, buys_until = (d ->> 'buys_until')::date, due_on = (d ->> 'due_on')::date,
      locked = (d ->> 'locked')::boolean, updated_at = clock_timestamp() where id = i.invoice_id;
  end if;
  update public.invoice_imports set undone_at = now(), undone_by = auth.uid() where id = i.id;
end $$;
create trigger imports_touch before insert or update on public.invoice_imports for each row execute function private.touch_row();

-- ---------------------------------------------------------------- Permissões e RLS

alter table public.fixed_expenses    enable row level security;
alter table public.fixed_occurrences enable row level security;
alter table public.payments          enable row level security;
alter table public.invoice_imports   enable row level security;
alter table public.change_log        enable row level security;
revoke all on public.fixed_expenses, public.fixed_occurrences, public.payments, public.invoice_imports, public.change_log from anon, authenticated;
grant select on public.fixed_expenses, public.fixed_occurrences, public.payments, public.invoice_imports, public.change_log to authenticated;

grant insert (prior_paid_cents, down_payment_cents, down_payment_on, installment_cents, first_due_on, every, unit, responsible_id),
      update (prior_paid_cents, down_payment_cents, down_payment_on, installment_cents, first_due_on, every, unit, responsible_id) on public.debts to authenticated;
grant insert (id, group_id, name, description, amount_cents, category, first_due_on, every, unit, starts_on, ends_on, responsible_id, card_id, notes, active),
      update (name, description, amount_cents, category, first_due_on, every, unit, starts_on, ends_on, responsible_id, card_id, notes, active, deleted_at) on public.fixed_expenses to authenticated;
grant update (canceled) on public.fixed_occurrences to authenticated;
grant insert (id, group_id, payer_id, debt_id, occurrence_id, subscription_id, due_on, amount_cents, discount_cents, paid_on, card_id, note, launch, expense_id, repeat_ok),
      update (payer_id, amount_cents, discount_cents, paid_on, card_id, note, deleted_at) on public.payments to authenticated;
grant insert (payer_id, card_id, note), update (payer_id, card_id, note) on public.invoice_payments to authenticated;

do $$ declare t text;
begin
  foreach t in array array['fixed_expenses', 'fixed_occurrences', 'payments', 'invoice_imports', 'change_log'] loop
    execute format('create policy "ver do grupo" on public.%I for select to authenticated using (private.my_role(group_id) is not null)', t);
  end loop;
  foreach t in array array['fixed_expenses', 'payments'] loop
    execute format('create policy "criar" on public.%I for insert to authenticated with check (user_id = (select auth.uid()) and private.my_role(group_id) in (''admin'', ''member''))', t);
  end loop;
  foreach t in array array['fixed_expenses', 'fixed_occurrences', 'payments'] loop
    execute format('create policy "editar" on public.%I for update to authenticated using (private.my_role(group_id) in (''admin'', ''member'')) with check (private.my_role(group_id) in (''admin'', ''member''))', t);
  end loop;
end $$;

revoke execute on all functions in schema private from public, anon;
revoke execute on function public.import_invoice(jsonb), public.undo_import(uuid) from public, anon;
grant execute on function public.import_invoice(jsonb), public.undo_import(uuid) to authenticated;

alter publication supabase_realtime add table public.fixed_expenses, public.fixed_occurrences, public.payments, public.invoice_imports;

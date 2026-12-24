-- Cartões de crédito, faturas, assinaturas e banco da dívida. Só acrescenta.
-- Todas as datas de fatura são calculadas aqui: os aparelhos só leem o resultado.

create extension if not exists pg_cron;

-- ---------------------------------------------------------------- Tabelas

alter table public.debts add column bank text not null default '' check (char_length(bank) <= 40);

alter table public.groups
  add column timezone text not null default 'America/Fortaleza' check (timezone in (
    'America/Fortaleza', 'America/Sao_Paulo', 'America/Manaus', 'America/Cuiaba', 'America/Rio_Branco', 'America/Noronha')),
  add column uf text check (uf ~ '^[A-Z]{2}$'),
  add column city text not null default '' check (char_length(city) <= 60);

alter table public.cards
  add column kind text not null default 'other' check (kind in ('cash', 'pix', 'debit', 'credit', 'other')),
  add column brand text not null default '' check (char_length(brand) <= 30),
  add column holder text not null default '' check (char_length(holder) <= 60),
  add column limit_cents bigint check (limit_cents between 1 and 9999999999),
  add column color text not null default '#0071e3' check (color ~ '^#[0-9a-f]{6}$'),
  add column due_day int check (due_day between 1 and 31),
  add column closing_days int check (closing_days between 1 and 28),
  -- compra no próprio dia do fechamento: falso = próxima fatura
  add column closing_day_included boolean not null default false,
  -- contar os dias de fechamento a partir do vencimento já ajustado ao dia útil
  add column closing_from_adjusted boolean not null default false,
  add constraint cards_due_and_closing check ((due_day is null) = (closing_days is null));

create table public.card_history (
  id         bigint generated always as identity primary key,
  group_id   uuid not null references public.groups (id) on delete cascade,
  card_id    uuid not null,
  user_id    uuid references public.profiles (id),
  changed_at timestamptz not null default now(),
  before     jsonb not null,
  after      jsonb not null,
  foreign key (card_id, group_id) references public.cards (id, group_id)
);
create index card_history_card_idx on public.card_history (card_id, group_id);
create index card_history_user_idx on public.card_history (user_id);
create index card_history_group_idx on public.card_history (group_id);

create table public.invoices (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups (id) on delete cascade,
  card_id      uuid not null,
  ref_month    date not null check (extract(day from ref_month) = 1), -- mês do vencimento original
  closes_on    date not null,
  buys_until   date not null,          -- último dia de compra que entra nesta fatura
  due_original date not null,
  due_on       date not null,          -- vencimento em dia útil
  due_reason   text not null default '',
  total_cents  bigint not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default clock_timestamp(),
  unique (id, group_id),
  unique (card_id, ref_month),
  foreign key (card_id, group_id) references public.cards (id, group_id)
);
create index invoices_group_updated_idx on public.invoices (group_id, updated_at, id);
create index invoices_card_idx on public.invoices (card_id, group_id);

alter table public.expenses
  add column invoice_id uuid,
  add foreign key (invoice_id, group_id) references public.invoices (id, group_id);
create index expenses_invoice_idx on public.expenses (invoice_id, group_id);

-- Pagar a fatura não é um gasto novo: fica nesta tabela, fora de expenses.
create table public.invoice_payments (
  id           uuid primary key,
  group_id     uuid not null references public.groups (id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles (id),
  invoice_id   uuid not null,
  amount_cents bigint not null check (amount_cents between 1 and 9999999999),
  paid_on      date not null check (paid_on >= date '2000-01-01'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  foreign key (invoice_id, group_id) references public.invoices (id, group_id)
);
create index invoice_payments_group_updated_idx on public.invoice_payments (group_id, updated_at, id);
create index invoice_payments_invoice_idx on public.invoice_payments (invoice_id, group_id);
create index invoice_payments_user_idx on public.invoice_payments (user_id);

create table public.subscriptions (
  id           uuid primary key,
  group_id     uuid not null references public.groups (id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles (id),
  service      text not null check (char_length(btrim(service)) between 1 and 80),
  period       text not null check (period in ('monthly', 'semiannual', 'yearly')),
  last_paid_on date not null check (last_paid_on >= date '2000-01-01'),
  amount_cents bigint not null check (amount_cents between 1 and 9999999999),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create index subscriptions_group_updated_idx on public.subscriptions (group_id, updated_at, id);
create index subscriptions_user_idx on public.subscriptions (user_id);

-- Feriados locais informados pelo grupo. Sem ano = todo ano.
create table public.group_holidays (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  month       int not null check (month between 1 and 12),
  day         int not null,
  year        int check (year between 2000 and 2100),
  archived_at timestamptz,
  check (day between 1 and case when month = 2 then 29 when month in (4, 6, 9, 11) then 30 else 31 end)
);
create index group_holidays_group_idx on public.group_holidays (group_id);

-- ---------------------------------------------------------------- Calendário brasileiro

-- Regra fixa (month/day) ou móvel (dias a partir da Páscoa).
-- Estaduais: biblioteca "holidays" 0.111, conferidos nos testes. Os de Santa Catarina
-- ficam de fora porque a lei os transfere para domingo.
create table private.holiday_rules (
  uf text, city text, month int, day int, easter int, name text not null,
  since int not null default 1900,
  to_friday boolean not null default false, -- Acre: terça a quinta passa para a sexta
  check ((easter is null) = (month is not null and day is not null)),
  check (city is null or uf is not null)
);
insert into private.holiday_rules (month, day, easter, name, since) values
  (1, 1, null, 'Confraternização Universal', 1900), (null, null, -48, 'Carnaval', 1900), (null, null, -47, 'Carnaval', 1900),
  (null, null, -2, 'Sexta-feira Santa', 1900), (4, 21, null, 'Tiradentes', 1900), (5, 1, null, 'Dia do Trabalho', 1900),
  (null, null, 60, 'Corpus Christi', 1900), (9, 7, null, 'Independência do Brasil', 1900), (10, 12, null, 'Nossa Senhora Aparecida', 1900),
  (11, 2, null, 'Finados', 1900), (11, 15, null, 'Proclamação da República', 1900), (11, 20, null, 'Consciência Negra', 2024),
  (12, 25, null, 'Natal', 1900);
insert into private.holiday_rules (uf, month, day, name, to_friday) values
  ('AC', 1, 23, 'Dia do Evangélico', true), ('AC', 3, 8, 'Dia da Mulher', true), ('AC', 6, 15, 'Aniversário do Acre', false),
  ('AC', 9, 5, 'Dia da Amazônia', true), ('AC', 11, 17, 'Tratado de Petrópolis', true),
  ('AL', 6, 24, 'São João', false), ('AL', 6, 29, 'São Pedro', false), ('AL', 9, 16, 'Emancipação de Alagoas', false), ('AL', 11, 30, 'Dia do Evangélico', false),
  ('AM', 9, 5, 'Elevação do Amazonas a província', false),
  ('AP', 3, 19, 'São José', false), ('AP', 7, 25, 'São Tiago', false), ('AP', 9, 13, 'Criação do Território Federal', false),
  ('BA', 7, 2, 'Independência da Bahia', false),
  ('CE', 3, 19, 'São José', false), ('CE', 3, 25, 'Data Magna do Ceará', false),
  ('DF', 11, 30, 'Dia do Evangélico', false),
  ('GO', 7, 26, 'Fundação da cidade de Goiás', false), ('GO', 10, 24, 'Pedra fundamental de Goiânia', false),
  ('MA', 7, 28, 'Adesão do Maranhão à Independência', false),
  ('MS', 10, 11, 'Criação do estado', false),
  ('PA', 8, 15, 'Adesão do Pará à Independência', false),
  ('PB', 8, 5, 'Fundação da Paraíba', false),
  ('PE', 3, 6, 'Revolução Pernambucana', false),
  ('PI', 10, 19, 'Dia do Piauí', false),
  ('RJ', 4, 23, 'São Jorge', false),
  ('RN', 8, 7, 'Dia do Rio Grande do Norte', false), ('RN', 10, 3, 'Mártires de Cunhaú e Uruaçu', false),
  ('RO', 1, 4, 'Criação do estado', false), ('RO', 6, 18, 'Dia do Evangélico', false),
  ('RR', 10, 5, 'Criação do estado', false),
  ('RS', 9, 20, 'Dia do Gaúcho', false),
  ('SE', 7, 8, 'Emancipação de Sergipe', false),
  ('SP', 7, 9, 'Revolução Constitucionalista', false),
  ('TO', 3, 18, 'Dia da Autonomia', false), ('TO', 9, 8, 'Nossa Senhora da Natividade', false), ('TO', 10, 5, 'Criação do estado', false);
insert into private.holiday_rules (uf, easter, name) values ('ES', 8, 'Nossa Senhora da Penha');
insert into private.holiday_rules (uf, city, month, day, name) values
  ('CE', 'Fortaleza', 8, 15, 'Nossa Senhora da Assunção'), ('SP', 'São Paulo', 1, 25, 'Aniversário de São Paulo');

create function private.easter(y int) returns date
language plpgsql immutable set search_path = '' as $$
declare a int := y % 19; b int := y / 100; c int := y % 100; h int; l int; m int;
begin
  h := (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
  l := (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  return make_date(y, (h + l - 7 * m + 114) / 31, (h + l - 7 * m + 114) % 31 + 1);
end $$;

/* Nome do feriado naquele dia para o grupo, ou nulo. */
create function private.holiday(gid uuid, d date) returns text
language sql stable security definer set search_path = '' as $$
  select name from (
    select r.name, 1 as ord
    from private.holiday_rules r join public.groups g on g.id = gid
    where (r.uf is null or r.uf = g.uf)
      and (r.city is null or lower(r.city) = lower(btrim(g.city)))
      and r.since <= extract(year from d)
      and case
        when r.easter is not null then d = private.easter(extract(year from d)::int) + r.easter
        when r.to_friday then d = (
          select x + case when extract(isodow from x) between 2 and 4 then 5 - extract(isodow from x)::int else 0 end
          from (select make_date(extract(year from d)::int, r.month, r.day) x) f)
        else extract(month from d) = r.month and extract(day from d) = r.day end
    union all
    select h.name, 2 from public.group_holidays h
    where h.group_id = gid and h.archived_at is null
      and extract(month from d) = h.month and extract(day from d) = h.day
      and (h.year is null or h.year = extract(year from d))
  ) x order by ord limit 1
$$;

create function private.group_today(gid uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone timezone)::date from public.groups where id = gid
$$;

-- ---------------------------------------------------------------- Datas da fatura

create type private.invoice_plan as (
  ref_month date, due_original date, due_on date, due_reason text, closes_on date, buys_until date);

/* m = primeiro dia do mês do vencimento. Dia 31 em mês curto vira o último dia do mês. */
create function private.plan_invoice(gid uuid, due_day int, closing_days int, day_included boolean, from_adjusted boolean, m date)
returns private.invoice_plan
language plpgsql stable security definer set search_path = '' as $$
declare p private.invoice_plan; why text;
begin
  p.ref_month := m;
  p.due_original := m + least(due_day, extract(day from (m + interval '1 month - 1 day'))::int) - 1;
  p.due_on := p.due_original;
  p.due_reason := '';
  loop
    why := case extract(isodow from p.due_on) when 6 then 'sábado' when 7 then 'domingo' else private.holiday(gid, p.due_on) end;
    exit when why is null;
    if p.due_reason = '' then p.due_reason := why; end if;
    p.due_on := p.due_on + 1;
  end loop;
  p.closes_on := (case when from_adjusted then p.due_on else p.due_original end) - closing_days;
  p.buys_until := p.closes_on - case when day_included then 0 else 1 end;
  return p;
end $$;

create function private.plan_for(c public.cards, m date) returns private.invoice_plan
language sql stable security definer set search_path = '' as $$
  select private.plan_invoice(c.group_id, c.due_day, c.closing_days, c.closing_day_included, c.closing_from_adjusted, m)
$$;

/* Fatura em que entra uma compra feita no dia d: a primeira que ainda aceita compras nesse dia. */
create function private.ensure_invoice(c public.cards, d date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  best public.invoices;
  p private.invoice_plan;
  m date := date_trunc('month', d)::date;
begin
  select * into best from public.invoices where card_id = c.id and buys_until >= d order by buys_until limit 1;
  for i in -1..3 loop
    p := private.plan_for(c, (m + make_interval(months => i))::date);
    continue when p.buys_until < d or exists (select 1 from public.invoices where card_id = c.id and ref_month = p.ref_month);
    if best.id is null or p.buys_until < best.buys_until then
      insert into public.invoices (group_id, card_id, ref_month, closes_on, buys_until, due_original, due_on, due_reason)
      values (c.group_id, c.id, p.ref_month, p.closes_on, p.buys_until, p.due_original, p.due_on, p.due_reason)
      on conflict (card_id, ref_month) do nothing;
      select * into best from public.invoices where card_id = c.id and ref_month = p.ref_month;
    end if;
    exit;
  end loop;
  return best.id;
end $$;

/* Mantém prontas as próximas faturas e atualiza as abertas. Nunca toca nas já fechadas. */
create function private.refresh_card(c public.cards) returns void
language plpgsql security definer set search_path = '' as $$
declare
  today date := private.group_today(c.group_id);
  p private.invoice_plan;
begin
  if c.due_day is null or c.kind <> 'credit' or c.archived_at is not null then return; end if;
  for i in 0..7 loop
    p := private.plan_for(c, (date_trunc('month', today) + make_interval(months => i))::date);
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
  -- compras feitas antes de o vencimento do cartão ser configurado
  update public.expenses set card_id = card_id where card_id = c.id and invoice_id is null and deleted_at is null;
end $$;

create function private.refresh_group(gid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.cards;
begin
  for c in select * from public.cards where group_id = gid loop perform private.refresh_card(c); end loop;
end $$;

create function private.refresh_all() returns void
language plpgsql security definer set search_path = '' as $$
declare c public.cards;
begin
  for c in select * from public.cards where kind = 'credit' loop perform private.refresh_card(c); end loop;
end $$;

-- ---------------------------------------------------------------- Gatilhos

create function private.link_invoice() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c public.cards;
begin
  -- o vínculo só muda se a própria compra mudar de cartão ou de data
  if tg_op = 'UPDATE' and new.card_id is not distinct from old.card_id and new.spent_on = old.spent_on and new.invoice_id is not null then
    return new;
  end if;
  new.invoice_id := null;
  if new.card_id is not null and new.deleted_at is null then
    select * into c from public.cards where id = new.card_id and group_id = new.group_id;
    if c.kind = 'credit' and c.due_day is not null then new.invoice_id := private.ensure_invoice(c, new.spent_on); end if;
  end if;
  return new;
end $$;
create trigger expenses_invoice before insert or update on public.expenses
  for each row execute function private.link_invoice();

create function private.sum_invoice() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.invoices v
  set total_cents = (select coalesce(sum(e.amount_cents), 0) from public.expenses e where e.invoice_id = v.id and e.deleted_at is null),
      updated_at = clock_timestamp()
  where v.id in (new.invoice_id, case when tg_op = 'UPDATE' then old.invoice_id end);
  return null;
end $$;
create trigger expenses_invoice_total after insert or update on public.expenses
  for each row execute function private.sum_invoice();

create function private.card_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  skip text[] := array['position', 'archived_at', 'kind'];
  was jsonb; now_ jsonb;
begin
  if tg_op = 'UPDATE' and new.kind = 'credit' then
    select coalesce(jsonb_object_agg(o.key, o.value), '{}'), coalesce(jsonb_object_agg(o.key, to_jsonb(new) -> o.key), '{}') into was, now_
    from jsonb_each(to_jsonb(old) - skip) o where o.value is distinct from to_jsonb(new) -> o.key;
    if was <> '{}' then
      insert into public.card_history (group_id, card_id, user_id, before, after) values (new.group_id, new.id, auth.uid(), was, now_);
    end if;
  end if;
  perform private.refresh_card(new);
  return null;
end $$;
create trigger cards_changed after insert or update on public.cards for each row execute function private.card_changed();

create function private.calendar_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'groups' then perform private.refresh_group(new.id); else perform private.refresh_group(new.group_id); end if;
  return null;
end $$;
create trigger groups_calendar after update of uf, city, timezone on public.groups for each row execute function private.calendar_changed();
create trigger holidays_calendar after insert or update on public.group_holidays for each row execute function private.calendar_changed();

create function private.check_payment() returns trigger
language plpgsql set search_path = '' as $$
begin perform private.not_in_future(new.paid_on); return new; end $$;
create function private.check_subscription() returns trigger
language plpgsql set search_path = '' as $$
begin new.service := btrim(new.service); perform private.not_in_future(new.last_paid_on); return new; end $$;
create trigger payments_check before insert or update on public.invoice_payments for each row execute function private.check_payment();
create trigger payments_touch before insert or update on public.invoice_payments for each row execute function private.touch_row();
create trigger subscriptions_check before insert or update on public.subscriptions for each row execute function private.check_subscription();
create trigger subscriptions_touch before insert or update on public.subscriptions for each row execute function private.touch_row();

-- ---------------------------------------------------------------- Operações

create function private.require_member(gid uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.my_role(gid) is null then raise exception 'Você não participa deste grupo.' using errcode = '42501'; end if;
end $$;

/* Prévia das datas antes de salvar o cartão. */
create function public.preview_invoices(gid uuid, due_day int, closing_days int, day_included boolean, from_adjusted boolean)
returns table (due_original date, due_on date, due_reason text, closes_on date, buys_until date)
language plpgsql stable security definer set search_path = '' as $$
declare today date := private.group_today(gid);
begin
  perform private.require_member(gid);
  if due_day not between 1 and 31 or closing_days not between 1 and 28 then return; end if;
  return query
    select p.due_original, p.due_on, p.due_reason, p.closes_on, p.buys_until
    from generate_series(0, 5) i,
         private.plan_invoice(gid, preview_invoices.due_day, preview_invoices.closing_days, day_included, from_adjusted,
                              (date_trunc('month', today) + make_interval(months => i))::date) p
    where p.buys_until >= today order by p.buys_until limit 3;
end $$;

/* Feriados que o grupo está considerando no ano. */
create function public.list_holidays(gid uuid, y int) returns table (day date, name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_member(gid);
  if y not between 2000 and 2100 then return; end if;
  return query select d::date, h from generate_series(make_date(y, 1, 1), make_date(y, 12, 31), interval '1 day') d,
    private.holiday(gid, d::date) h where h is not null order by 1;
end $$;

/* Só com confirmação da pessoa: refaz também as faturas fechadas que não têm pagamento. */
create function public.rebuild_card(card uuid) returns void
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
    and not exists (select 1 from public.invoice_payments y where y.invoice_id = e.invoice_id and y.deleted_at is null);
  perform private.refresh_card(c);
end $$;

create function private.default_payment_methods(gid uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.cards (group_id, name, kind, position)
  select gid, m.name, m.kind, m.ord + (select coalesce(max(position), 0) from public.cards where group_id = gid)
  from (values ('Dinheiro', 'cash', 1), ('PIX', 'pix', 2), ('Débito', 'debit', 3)) m (name, kind, ord)
  where not exists (select 1 from public.cards c where c.group_id = gid and c.kind = m.kind and c.archived_at is null)
$$;

-- grupos novos já nascem com as formas de pagamento
create function private.group_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform private.default_payment_methods(new.id); return null; end $$;
create trigger groups_payment_methods after insert on public.groups for each row execute function private.group_created();

-- o que já existia: só o que se chama cartão vira cartão de crédito
update public.cards set kind = case
  when name ~* '\mpix\M' then 'pix' when name ~* 'dinheiro' then 'cash' when name ~* 'd[ée]bito' then 'debit'
  when name ~* 'cart[ãa]o' then 'credit' else 'other' end;
select private.default_payment_methods(id) from public.groups;

select cron.schedule('atualizar-faturas', '15 6 * * *', 'select private.refresh_all()');

-- ---------------------------------------------------------------- Permissões e RLS

alter table private.holiday_rules    enable row level security;
alter table public.card_history     enable row level security;
alter table public.invoices         enable row level security;
alter table public.invoice_payments enable row level security;
alter table public.subscriptions    enable row level security;
alter table public.group_holidays   enable row level security;

revoke all on public.card_history, public.invoices, public.invoice_payments, public.subscriptions, public.group_holidays from anon, authenticated;
-- faturas e histórico só são escritos pelos gatilhos acima
grant select on public.card_history, public.invoices, public.invoice_payments, public.subscriptions, public.group_holidays to authenticated;
grant insert (bank), update (bank) on public.debts to authenticated;
grant update (timezone, uf, city) on public.groups to authenticated;
grant insert (kind, brand, holder, limit_cents, color, due_day, closing_days, closing_day_included, closing_from_adjusted),
      update (brand, holder, limit_cents, color, due_day, closing_days, closing_day_included, closing_from_adjusted) on public.cards to authenticated;
grant insert (id, group_id, invoice_id, amount_cents, paid_on), update (amount_cents, paid_on, deleted_at) on public.invoice_payments to authenticated;
grant insert (id, group_id, service, period, last_paid_on, amount_cents),
      update (service, period, last_paid_on, amount_cents, deleted_at) on public.subscriptions to authenticated;
grant insert (id, group_id, name, month, day, year), update (archived_at) on public.group_holidays to authenticated;

create policy "ver histórico de cartões" on public.card_history for select to authenticated using (private.my_role(group_id) is not null);
create policy "ver faturas" on public.invoices for select to authenticated using (private.my_role(group_id) is not null);

create policy "ver pagamentos" on public.invoice_payments for select to authenticated using (private.my_role(group_id) is not null);
create policy "registrar pagamentos" on public.invoice_payments for insert to authenticated
  with check (user_id = (select auth.uid()) and private.my_role(group_id) in ('admin', 'member'));
create policy "editar pagamentos" on public.invoice_payments for update to authenticated
  using (private.my_role(group_id) in ('admin', 'member')) with check (private.my_role(group_id) in ('admin', 'member'));

create policy "ver assinaturas" on public.subscriptions for select to authenticated using (private.my_role(group_id) is not null);
create policy "criar assinaturas" on public.subscriptions for insert to authenticated
  with check (user_id = (select auth.uid()) and private.my_role(group_id) in ('admin', 'member'));
create policy "editar assinaturas" on public.subscriptions for update to authenticated
  using (private.my_role(group_id) in ('admin', 'member')) with check (private.my_role(group_id) in ('admin', 'member'));

create policy "ver feriados locais" on public.group_holidays for select to authenticated using (private.my_role(group_id) is not null);
create policy "criar feriados locais" on public.group_holidays for insert to authenticated with check (private.my_role(group_id) in ('admin', 'member'));
create policy "editar feriados locais" on public.group_holidays for update to authenticated
  using (private.my_role(group_id) in ('admin', 'member')) with check (private.my_role(group_id) in ('admin', 'member'));

revoke execute on all functions in schema private from public, anon;
revoke execute on function public.preview_invoices(uuid, int, int, boolean, boolean), public.list_holidays(uuid, int), public.rebuild_card(uuid) from public, anon;
grant execute on function public.preview_invoices(uuid, int, int, boolean, boolean), public.list_holidays(uuid, int), public.rebuild_card(uuid) to authenticated;

alter publication supabase_realtime add table public.invoices, public.invoice_payments, public.subscriptions, public.group_holidays;

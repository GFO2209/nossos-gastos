-- Cartões, entradas, dívidas e listas. Só acrescenta: nada do que já existe é alterado.

-- ---------------------------------------------------------------- Tabelas

create table public.cards (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 40),
  position    int  not null default 0,
  archived_at timestamptz,
  unique (id, group_id)
);
create index cards_group_idx on public.cards (group_id);

alter table public.expenses
  add column card_id uuid,
  add foreign key (card_id, group_id) references public.cards (id, group_id);
create index expenses_card_idx on public.expenses (card_id, group_id);

create table public.incomes (
  id           uuid primary key,
  group_id     uuid not null references public.groups (id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles (id),
  amount_cents bigint not null check (amount_cents between 1 and 9999999999),
  description  text not null check (char_length(btrim(description)) between 1 and 120),
  received_on  date not null check (received_on >= date '2000-01-01'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create index incomes_group_updated_idx on public.incomes (group_id, updated_at, id);
create index incomes_user_idx on public.incomes (user_id);

create table public.debts (
  id           uuid primary key,
  group_id     uuid not null references public.groups (id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles (id),
  description  text not null check (char_length(btrim(description)) between 1 and 120),
  amount_cents bigint not null check (amount_cents between 1 and 9999999999),
  negotiated   boolean not null default false,
  terms        text not null default '' check (char_length(terms) <= 200),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create index debts_group_updated_idx on public.debts (group_id, updated_at, id);
create index debts_user_idx on public.debts (user_id);

-- Miniaturas (cerca de 40 KB) já reduzidas no aparelho. Uma foto nunca muda: trocar
-- cria outra linha, então cada aparelho baixa cada foto uma vez e a vê sem internet.
create table public.photos (
  id         uuid primary key,
  group_id   uuid not null references public.groups (id) on delete cascade,
  data       text not null check (data ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$' and char_length(data) <= 300000),
  created_at timestamptz not null default now(),
  unique (id, group_id)
);
create index photos_group_idx on public.photos (group_id);

create table public.items (
  id             uuid primary key,
  group_id       uuid not null references public.groups (id) on delete cascade,
  user_id        uuid not null default auth.uid() references public.profiles (id),
  list           text not null check (list in ('wish', 'essential')),
  name           text not null check (char_length(btrim(name)) between 1 and 80),
  photo_id       uuid,
  added_on       date not null default current_date,  -- fixa: não há permissão para alterar
  last_bought_on date,
  in_cart        boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  foreign key (photo_id, group_id) references public.photos (id, group_id)
);
create index items_group_updated_idx on public.items (group_id, updated_at, id);
create index items_user_idx on public.items (user_id);
create index items_photo_idx on public.items (photo_id, group_id);

-- ---------------------------------------------------------------- Gatilhos

create function private.not_in_future(d date) returns void
language plpgsql stable set search_path = '' as $$
begin
  if d > (now() at time zone 'utc')::date + 1 then
    raise exception 'A data não pode estar no futuro.' using errcode = '23514';
  end if;
end $$;

create function private.touch_row() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  if tg_op = 'UPDATE' then
    if old.deleted_at is not null then new.deleted_at := old.deleted_at;
    elsif new.deleted_at is not null then new.deleted_at := new.updated_at;
    end if;
  end if;
  return new;
end $$;

create function private.check_income() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.description := btrim(new.description);
  perform private.not_in_future(new.received_on);
  return new;
end $$;

create function private.check_item() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.name := btrim(new.name);
  perform private.not_in_future(new.added_on);
  perform private.not_in_future(new.last_bought_on);
  if new.deleted_at is not null then new.photo_id := null; new.in_cart := false; end if;
  return new;
end $$;

-- foto trocada, retirada ou de item excluído não fica ocupando espaço
create function private.drop_old_photo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.photo_id is not null and new.photo_id is distinct from old.photo_id then
    delete from public.photos p where p.id = old.photo_id
      and not exists (select 1 from public.items i where i.photo_id = p.id);
  end if;
  return null;
end $$;

create trigger incomes_check before insert or update on public.incomes for each row execute function private.check_income();
create trigger incomes_touch before insert or update on public.incomes for each row execute function private.touch_row();
create trigger debts_touch   before insert or update on public.debts   for each row execute function private.touch_row();
create trigger items_check   before insert or update on public.items   for each row execute function private.check_item();
create trigger items_touch   before insert or update on public.items   for each row execute function private.touch_row();
create trigger items_photo   after update of photo_id, deleted_at on public.items for each row execute function private.drop_old_photo();

revoke execute on function private.not_in_future(date), private.touch_row(), private.check_income(),
  private.check_item(), private.drop_old_photo() from public, anon;
grant execute on function private.not_in_future(date) to authenticated;

-- ---------------------------------------------------------------- Permissões e RLS

alter table public.cards   enable row level security;
alter table public.incomes enable row level security;
alter table public.debts   enable row level security;
alter table public.photos  enable row level security;
alter table public.items   enable row level security;

revoke all on public.cards, public.incomes, public.debts, public.photos, public.items from anon, authenticated;
grant select on public.cards, public.incomes, public.debts, public.photos, public.items to authenticated;
grant insert (id, group_id, name, position), update (name, position, archived_at) on public.cards to authenticated;
grant insert (card_id), update (card_id) on public.expenses to authenticated;
grant insert (id, group_id, amount_cents, description, received_on),
      update (amount_cents, description, received_on, deleted_at) on public.incomes to authenticated;
grant insert (id, group_id, description, amount_cents, negotiated, terms),
      update (description, amount_cents, negotiated, terms, deleted_at) on public.debts to authenticated;
grant insert (id, group_id, data) on public.photos to authenticated;
grant insert (id, group_id, list, name, photo_id, added_on, last_bought_on),
      update (name, photo_id, last_bought_on, in_cart, deleted_at) on public.items to authenticated;

create policy "ver cartões" on public.cards for select to authenticated using (private.my_role(group_id) is not null);
create policy "criar cartões" on public.cards for insert to authenticated with check (private.my_role(group_id) in ('admin', 'member'));
create policy "editar cartões" on public.cards for update to authenticated
  using (private.my_role(group_id) in ('admin', 'member')) with check (private.my_role(group_id) in ('admin', 'member'));

-- entradas seguem a regra dos gastos: cada um edita as suas
create policy "ver entradas" on public.incomes for select to authenticated using (private.my_role(group_id) is not null);
create policy "lançar entradas" on public.incomes for insert to authenticated
  with check (user_id = (select auth.uid()) and private.my_role(group_id) in ('admin', 'member'));
create policy "editar as próprias entradas" on public.incomes for update to authenticated
  using (user_id = (select auth.uid()) and private.my_role(group_id) in ('admin', 'member'))
  with check (user_id = (select auth.uid()) and private.my_role(group_id) in ('admin', 'member'));

-- dívidas e listas são do grupo: qualquer integrante com permissão de escrita edita
create policy "ver dívidas" on public.debts for select to authenticated using (private.my_role(group_id) is not null);
create policy "criar dívidas" on public.debts for insert to authenticated
  with check (user_id = (select auth.uid()) and private.my_role(group_id) in ('admin', 'member'));
create policy "editar dívidas" on public.debts for update to authenticated
  using (private.my_role(group_id) in ('admin', 'member')) with check (private.my_role(group_id) in ('admin', 'member'));

create policy "ver fotos" on public.photos for select to authenticated using (private.my_role(group_id) is not null);
create policy "enviar fotos" on public.photos for insert to authenticated with check (private.my_role(group_id) in ('admin', 'member'));

create policy "ver itens" on public.items for select to authenticated using (private.my_role(group_id) is not null);
create policy "criar itens" on public.items for insert to authenticated
  with check (user_id = (select auth.uid()) and private.my_role(group_id) in ('admin', 'member'));
create policy "editar itens" on public.items for update to authenticated
  using (private.my_role(group_id) in ('admin', 'member')) with check (private.my_role(group_id) in ('admin', 'member'));

-- fotos ficam fora do Realtime: chegam junto com o item que as usa
alter publication supabase_realtime add table public.cards, public.incomes, public.debts, public.items;

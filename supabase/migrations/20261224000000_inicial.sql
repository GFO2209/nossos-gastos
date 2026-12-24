-- Nossos Gastos: esquema, regras de segurança (RLS) e tempo real.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------- Tabelas

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  updated_at timestamptz not null default now()
);

create table public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 40),
  invite_code text not null unique,
  created_by  uuid not null references public.profiles (id),
  created_at  timestamptz not null default now()
);

-- Quem sai do grupo mantém a linha (left_at preenchido), para que os gastos
-- antigos continuem com o nome de quem lançou e o total dos meses não mude.
create table public.group_members (
  group_id  uuid not null references public.groups (id) on delete cascade,
  user_id   uuid not null references public.profiles (id),
  role      text not null default 'member' check (role in ('admin', 'member', 'viewer')),
  joined_at timestamptz not null default now(),
  left_at   timestamptz,
  primary key (group_id, user_id)
);
create index group_members_user_idx on public.group_members (user_id);

create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.groups (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 40),
  icon        text not null default 'tag' check (char_length(icon) between 1 and 30),
  position    int  not null default 0,
  archived_at timestamptz,
  unique (id, group_id)
);
create index categories_group_idx on public.categories (group_id);

-- Valores em centavos (inteiro): soma exata, sem erro de arredondamento.
-- O id nasce no aparelho; reenviar o mesmo lançamento nunca o duplica.
create table public.expenses (
  id           uuid primary key,
  group_id     uuid not null references public.groups (id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles (id),
  amount_cents bigint not null check (amount_cents between 1 and 9999999999),
  description  text not null check (char_length(btrim(description)) between 1 and 120),
  category_id  uuid,
  spent_on     date not null check (spent_on >= date '2000-01-01'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  -- a categoria precisa ser do mesmo grupo
  foreign key (category_id, group_id) references public.categories (id, group_id)
);
create index expenses_group_updated_idx on public.expenses (group_id, updated_at, id);
create index expenses_user_idx on public.expenses (user_id);
create index expenses_category_idx on public.expenses (category_id, group_id);

-- ---------------------------------------------------------------- Funções de apoio

create function private.my_role(gid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.group_members
  where group_id = gid and user_id = (select auth.uid()) and left_at is null
$$;

create function private.shares_group(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.group_members me
    join public.group_members them using (group_id)
    where me.user_id = (select auth.uid()) and me.left_at is null and them.user_id = other
  )
$$;

create function private.new_invite_code() returns text
language sql volatile set search_path = '' as $$
  -- 32 símbolos sem 0/O e 1/I
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(b, i) % 32 + 1, 1), '')
  from (select extensions.gen_random_bytes(8) as b) r, generate_series(0, 7) i
$$;

create function private.require_user() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name)
  values (new.id, coalesce(
    nullif(left(btrim(new.raw_user_meta_data ->> 'name'), 40), ''),
    nullif(left(split_part(new.email, '@', 1), 40), ''),
    'Integrante'));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.touch_expense() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.description := btrim(new.description);
  if (tg_op = 'INSERT' or new.spent_on is distinct from old.spent_on)
     -- um dia de folga por causa do fuso horário do aparelho
     and new.spent_on > (now() at time zone 'utc')::date + 1 then
    raise exception 'A data do gasto não pode estar no futuro.' using errcode = '23514';
  end if;
  new.updated_at := clock_timestamp();
  if tg_op = 'UPDATE' then
    if old.deleted_at is not null then
      new.deleted_at := old.deleted_at;      -- exclusão é definitiva
    elsif new.deleted_at is not null then
      new.deleted_at := new.updated_at;
    end if;
  end if;
  return new;
end $$;
create trigger expenses_touch before insert or update on public.expenses
  for each row execute function private.touch_expense();

create function private.touch_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.name := btrim(new.name);
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger profiles_touch before update on public.profiles
  for each row execute function private.touch_profile();

-- ---------------------------------------------------------------- Operações de grupo

create function public.create_group(group_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  gid uuid;
begin
  insert into public.groups (name, invite_code, created_by)
  values (btrim(group_name), private.new_invite_code(), uid) returning id into gid;
  insert into public.group_members (group_id, user_id, role) values (gid, uid, 'admin');
  insert into public.categories (group_id, name, icon, position) values
    (gid, 'Alimentação / Supermercado', 'cart', 1),
    (gid, 'Restaurantes / Delivery',    'food', 2),
    (gid, 'Transporte / Combustível',   'car', 3),
    (gid, 'Moradia',                    'home', 4),
    (gid, 'Saúde',                      'health', 5),
    (gid, 'Lazer',                      'fun', 6),
    (gid, 'Compras',                    'bag', 7),
    (gid, 'Outros',                     'tag', 8);
  return gid;
end $$;

create function public.preview_invite(code text)
returns table (group_name text, member_count bigint, already_member boolean)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  return query
    select g.name,
           count(m.user_id) filter (where m.left_at is null),
           coalesce(bool_or(m.user_id = uid and m.left_at is null), false)
    from public.groups g left join public.group_members m on m.group_id = g.id
    where g.invite_code = upper(btrim(code))
    group by g.id;
end $$;

create function public.join_group(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  gid uuid;
begin
  select id into gid from public.groups where invite_code = upper(btrim(code)) for update;
  if gid is null then
    raise exception 'Convite inválido ou expirado. Peça um novo código.' using errcode = 'P0002';
  end if;
  insert into public.group_members (group_id, user_id) values (gid, uid)
  on conflict (group_id, user_id) do update
    set left_at = null,
        joined_at = now(),
        -- quem volta não recupera a administração nem escapa do "somente leitura"
        role = case when public.group_members.role = 'viewer' then 'viewer' else 'member' end
    where public.group_members.left_at is not null;
  return gid;
end $$;

create function private.require_admin(gid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- trava o grupo: duas mudanças simultâneas não deixam o grupo sem administrador
  perform 1 from public.groups where id = gid for update;
  if private.my_role(gid) is distinct from 'admin' then
    raise exception 'Somente o administrador pode fazer isso.' using errcode = '42501';
  end if;
end $$;

create function private.require_other_admin(gid uuid, uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.group_members
                 where group_id = gid and user_id <> uid and role = 'admin' and left_at is null) then
    raise exception 'O grupo precisa de pelo menos um administrador. Promova outra pessoa antes.'
      using errcode = 'P0001';
  end if;
end $$;

create function public.set_member_role(gid uuid, member uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin(gid);
  if new_role is distinct from 'admin' then perform private.require_other_admin(gid, member); end if;
  update public.group_members set role = new_role
  where group_id = gid and user_id = member and left_at is null;
end $$;

create function public.rotate_invite(gid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare code text := private.new_invite_code();
begin
  perform private.require_admin(gid);
  update public.groups set invite_code = code where id = gid;
  return code;
end $$;

create function public.remove_member(gid uuid, member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin(gid);
  if member = (select auth.uid()) then
    raise exception 'Use "Sair do grupo" para sair.' using errcode = 'P0001';
  end if;
  update public.group_members set left_at = now()
  where group_id = gid and user_id = member and left_at is null;
  -- o código antigo deixa de valer: quem foi removido não volta sozinho
  update public.groups set invite_code = private.new_invite_code() where id = gid;
end $$;

create function public.leave_group(gid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  perform 1 from public.groups where id = gid for update;
  if private.my_role(gid) = 'admin' and exists (
    select 1 from public.group_members where group_id = gid and user_id <> uid and left_at is null
  ) then
    perform private.require_other_admin(gid, uid);
  end if;
  update public.group_members set left_at = now()
  where group_id = gid and user_id = uid and left_at is null;
end $$;

-- ---------------------------------------------------------------- Permissões e RLS

alter table public.profiles      enable row level security;
alter table public.groups        enable row level security;
alter table public.group_members enable row level security;
alter table public.categories    enable row level security;
alter table public.expenses      enable row level security;

revoke all on public.profiles, public.groups, public.group_members, public.categories, public.expenses
  from anon, authenticated;
grant select on public.profiles, public.groups, public.group_members, public.categories, public.expenses
  to authenticated;
-- Só as colunas abaixo podem ser escritas. user_id fica de fora: a autoria vem
-- sempre da sessão e ninguém consegue lançar um gasto em nome de outra pessoa.
grant update (name) on public.profiles to authenticated;
grant update (name) on public.groups to authenticated;
grant insert (id, group_id, name, icon, position), update (name, icon, position, archived_at)
  on public.categories to authenticated;
grant insert (id, group_id, amount_cents, description, category_id, spent_on),
      update (amount_cents, description, category_id, spent_on, deleted_at)
  on public.expenses to authenticated;

create policy "ver perfis de quem divide grupo" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.shares_group(id));
create policy "editar o próprio perfil" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "ver os próprios grupos" on public.groups for select to authenticated
  using (private.my_role(id) is not null);
create policy "administrador renomeia" on public.groups for update to authenticated
  using (private.my_role(id) = 'admin') with check (private.my_role(id) = 'admin');

-- a própria linha continua visível para o aparelho saber que a pessoa saiu
create policy "ver integrantes" on public.group_members for select to authenticated
  using (user_id = (select auth.uid()) or private.my_role(group_id) is not null);

create policy "ver categorias" on public.categories for select to authenticated
  using (private.my_role(group_id) is not null);
create policy "criar categorias" on public.categories for insert to authenticated
  with check (private.my_role(group_id) in ('admin', 'member'));
create policy "editar categorias" on public.categories for update to authenticated
  using (private.my_role(group_id) in ('admin', 'member'))
  with check (private.my_role(group_id) in ('admin', 'member'));

create policy "ver gastos do grupo" on public.expenses for select to authenticated
  using (private.my_role(group_id) is not null);
create policy "lançar gastos" on public.expenses for insert to authenticated
  with check (user_id = (select auth.uid()) and private.my_role(group_id) in ('admin', 'member'));
create policy "editar os próprios gastos" on public.expenses for update to authenticated
  using (user_id = (select auth.uid()) and private.my_role(group_id) in ('admin', 'member'))
  with check (user_id = (select auth.uid()) and private.my_role(group_id) in ('admin', 'member'));

revoke execute on all functions in schema private from public, anon;
grant execute on function private.my_role(uuid), private.shares_group(uuid) to authenticated;
revoke execute on function
  public.create_group(text), public.preview_invite(text), public.join_group(text),
  public.set_member_role(uuid, uuid, text), public.rotate_invite(uuid),
  public.remove_member(uuid, uuid), public.leave_group(uuid) from public, anon;
grant execute on function
  public.create_group(text), public.preview_invite(text), public.join_group(text),
  public.set_member_role(uuid, uuid, text), public.rotate_invite(uuid),
  public.remove_member(uuid, uuid), public.leave_group(uuid) to authenticated;

-- ---------------------------------------------------------------- Tempo real

alter publication supabase_realtime add table
  public.profiles, public.groups, public.group_members, public.categories, public.expenses;

-- Regras de fatura direto no banco. Tudo é desfeito no fim.
-- psql -v ON_ERROR_STOP=1 -f tests/db/faturas.sql (como superusuário, em um banco local)
begin;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a1', 'x@example.com', '{"name":"X"}');
insert into public.groups (id, name, invite_code, created_by, uf, city) values ('00000000-0000-0000-0000-0000000000b1', 'T', 'TESTE234', '00000000-0000-0000-0000-0000000000a1', 'CE', ' fortaleza ');
insert into public.group_members values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'admin');

create function pg_temp.eq(got anyelement, want anyelement, what text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '%: veio %, esperado %', what, got, want; end if; raise notice 'ok %', what; end $$;
create function pg_temp.plan(d int, n int, m date, incl boolean default false, adj boolean default false) returns text language sql as
$$ select rtrim(concat_ws(' ', p.closes_on, p.buys_until, p.due_original, p.due_on, p.due_reason)) from private.plan_invoice('00000000-0000-0000-0000-0000000000b1', d, n, incl, adj, m) p $$;

do $$ declare g uuid := '00000000-0000-0000-0000-0000000000b1'; n uuid; i uuid; v public.invoices; w public.invoices; c public.cards; e uuid; k int; today date := private.group_today(g);
begin
  -- exemplos do pedido
  perform pg_temp.eq(pg_temp.plan(10, 7, '2027-03-01'), '2027-03-03 2027-03-02 2027-03-10 2027-03-10', 'vence 10, fecha 7 dias antes: dia 3');
  perform pg_temp.eq(pg_temp.plan(20, 10, '2027-05-01'), '2027-05-10 2027-05-09 2027-05-20 2027-05-20', 'vence 20, fecha 10 dias antes: dia 10');
  perform pg_temp.eq(pg_temp.plan(10, 7, '2027-01-01'), '2027-01-03 2027-01-02 2027-01-10 2027-01-11 domingo', 'domingo 10 vai para segunda 11');
  -- viradas de mês e de ano, meses de 28, 29, 30 e 31 dias
  perform pg_temp.eq(pg_temp.plan(5, 10, '2027-01-01'), '2026-12-26 2026-12-25 2027-01-05 2027-01-05', 'fechamento no ano anterior');
  perform pg_temp.eq(pg_temp.plan(5, 10, '2027-03-01'), '2027-02-23 2027-02-22 2027-03-05 2027-03-05', 'fechamento atravessa fevereiro de 28');
  perform pg_temp.eq(pg_temp.plan(5, 10, '2028-03-01'), '2028-02-24 2028-02-23 2028-03-05 2028-03-06 domingo', 'fechamento atravessa fevereiro de 29');
  perform pg_temp.eq(pg_temp.plan(31, 7, '2028-02-01'), '2028-02-22 2028-02-21 2028-02-29 2028-03-01 Carnaval', 'dia 31 em fevereiro bissexto, terça de Carnaval');
  perform pg_temp.eq(pg_temp.plan(31, 7, '2027-02-01'), '2027-02-21 2027-02-20 2027-02-28 2027-03-01 domingo', 'dia 31 em fevereiro de 28');
  perform pg_temp.eq(pg_temp.plan(31, 7, '2027-04-01'), '2027-04-23 2027-04-22 2027-04-30 2027-04-30', 'dia 31 em mês de 30');
  perform pg_temp.eq(pg_temp.plan(31, 7, '2026-12-01'), '2026-12-24 2026-12-23 2026-12-31 2026-12-31', 'dia 31 em mês de 31');
  -- feriados
  perform pg_temp.eq(pg_temp.plan(25, 7, '2026-12-01'), '2026-12-18 2026-12-17 2026-12-25 2026-12-28 Natal', 'Natal na sexta pula para segunda');
  perform pg_temp.eq(pg_temp.plan(6, 7, '2027-02-01'), '2027-01-30 2027-01-29 2027-02-06 2027-02-10 sábado', 'sábado, domingo e Carnaval em sequência');
  perform pg_temp.eq(pg_temp.plan(25, 7, '2027-03-01'), '2027-03-18 2027-03-17 2027-03-25 2027-03-29 Data Magna do Ceará', 'feriado estadual emenda com Sexta-feira Santa');
  perform pg_temp.eq(pg_temp.plan(15, 7, '2028-08-01'), '2028-08-08 2028-08-07 2028-08-15 2028-08-16 Nossa Senhora da Assunção', 'feriado municipal pela cidade');
  -- regras do dia do fechamento e da base do fechamento
  perform pg_temp.eq(pg_temp.plan(10, 7, '2027-01-01', true), '2027-01-03 2027-01-03 2027-01-10 2027-01-11 domingo', 'dia do fechamento incluído');
  perform pg_temp.eq(pg_temp.plan(10, 7, '2027-01-01', false, true), '2027-01-04 2027-01-03 2027-01-10 2027-01-11 domingo', 'fechamento contado do vencimento ajustado');
  -- os vencimentos nunca voltam nem deixam dia sem fatura, em qualquer configuração
  select count(*) into k from generate_series(1, 31) d, generate_series(1, 28, 3) cd, (values (true), (false)) a(adj),
    generate_series(date '2026-01-01', date '2030-12-01', interval '1 month') m,
    private.plan_invoice(g, d, cd, false, adj, m::date) p, private.plan_invoice(g, d, cd, false, adj, (m + interval '1 month')::date) q
    where q.buys_until - p.buys_until < 20 or q.due_on <= p.due_on or private.holiday(g, p.due_on) is not null or extract(isodow from p.due_on) > 5;
  perform pg_temp.eq(k, 0, 'cinco anos, todos os vencimentos em dia útil e em ordem');

  -- compra feita antes de configurar o cartão ganha fatura depois
  insert into public.cards (group_id, name, kind) values (g, 'Um', 'credit') returning id into n;
  e := gen_random_uuid();
  insert into public.expenses (id, group_id, user_id, amount_cents, description, card_id, spent_on) values (e, g, '00000000-0000-0000-0000-0000000000a1', 1000, 'a', n, '2026-06-02');
  perform pg_temp.eq((select invoice_id from public.expenses where id = e), null::uuid, 'cartão sem vencimento não gera fatura');
  update public.cards set due_day = 10, closing_days = 7 where id = n returning * into c;
  select x.* into v from public.expenses y join public.invoices x on x.id = y.invoice_id where y.id = e;
  perform pg_temp.eq(v.due_original, date '2026-06-10', 'compra antiga vinculada ao configurar');
  perform pg_temp.eq(v.total_cents, 1000::bigint, 'valor gravado na fatura');
  perform pg_temp.eq((select count(*)::int from public.card_history where card_id = n), 1, 'histórico da mudança');
  -- antes, no dia e depois do fechamento (3/6)
  i := private.ensure_invoice(c, '2026-06-03');
  perform pg_temp.eq((select due_original from public.invoices where id = i), date '2026-07-10', 'no dia do fechamento: próxima');
  i := private.ensure_invoice(c, '2026-12-31');
  perform pg_temp.eq((select due_original from public.invoices where id = i), date '2027-01-10', 'compra em dezembro, fatura de janeiro');
  -- mudar o cartão não mexe em fatura fechada nem no vínculo
  update public.cards set due_day = 20, closing_days = 10 where id = n returning * into c;
  select * into w from public.invoices where id = v.id;
  perform pg_temp.eq(w.due_original, v.due_original, 'fatura fechada mantém a data');
  perform pg_temp.eq((select invoice_id from public.expenses where id = e), v.id, 'compra mantém o vínculo');
  update public.expenses set amount_cents = 1500 where id = e;
  perform pg_temp.eq((select invoice_id from public.expenses where id = e), v.id, 'mudar o valor mantém o vínculo');
  perform pg_temp.eq((select total_cents from public.invoices where id = v.id), 1500::bigint, 'valor acompanha a compra');
  perform pg_temp.eq((select count(*)::int from public.invoices where card_id = n and buys_until >= today and extract(day from due_original) <> 20), 0, 'faturas abertas seguem a regra nova');
  -- refazer, com confirmação
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', true);
  perform public.rebuild_card(n);
  perform pg_temp.eq((select x.due_original from public.expenses y join public.invoices x on x.id = y.invoice_id where y.id = e), date '2026-06-20', 'refazer aplica a regra nova às fechadas');
  -- com pagamento, nem refazer altera
  insert into public.invoice_payments (id, group_id, invoice_id, amount_cents, paid_on) select gen_random_uuid(), g, invoice_id, 500, '2026-06-20' from public.expenses where id = e;
  update public.cards set due_day = 10, closing_days = 7 where id = n;
  perform public.rebuild_card(n);
  perform pg_temp.eq((select x.due_original from public.expenses y join public.invoices x on x.id = y.invoice_id where y.id = e), date '2026-06-20', 'fatura com pagamento fica intacta');
  -- feriado local novo ajusta as abertas
  select * into w from public.invoices where card_id = n and buys_until >= today order by buys_until desc limit 1;
  insert into public.group_holidays (group_id, name, month, day) values (g, 'Padroeira', extract(month from w.due_on), extract(day from w.due_on));
  perform pg_temp.eq((select due_on > w.due_on from public.invoices where id = w.id), true, 'feriado cadastrado empurra o vencimento');
  perform pg_temp.eq((select due_original from public.invoices where id = w.id), w.due_original, 'vencimento original preservado');
  -- excluir a compra e trocar de cartão atualizam o total
  update public.expenses set deleted_at = now() where id = e;
  perform pg_temp.eq((select sum(total_cents)::int from public.invoices where card_id = n), 0, 'compra excluída sai da fatura');
  perform private.refresh_all();

  -- parcelas
  insert into public.cards (group_id, name, kind, due_day, closing_days) values (g, 'Dois', 'credit', 31, 7) returning * into c;
  e := gen_random_uuid();
  insert into public.expenses (id, group_id, user_id, amount_cents, description, card_id, spent_on, installments)
    values (e, g, '00000000-0000-0000-0000-0000000000a1', 10000, 'tv', c.id, today, 12);
  perform pg_temp.eq((select string_agg(x.total_cents::text, ' ' order by x.ref_month) from public.invoices x where x.card_id = c.id and x.total_cents > 0),
    '837 833 833 833 833 833 833 833 833 833 833 833', 'R$ 100 em 12 vezes: soma exata, sobra na primeira');
  select x.* into v from public.expenses y join public.invoices x on x.id = y.invoice_id where y.id = e;
  perform pg_temp.eq((select max(ref_month) from public.invoices where card_id = c.id and total_cents > 0), (v.ref_month + interval '11 months')::date, 'última parcela 11 meses depois, na virada de ano');
  perform pg_temp.eq((select sum(amount_cents)::int from public.expenses where card_id = c.id), 10000, 'continua um gasto só');
  update public.cards set due_day = 20 where id = c.id returning * into c;
  perform pg_temp.eq((select count(*)::int from public.invoices where card_id = c.id and buys_until >= today and extract(day from due_original) <> 20), 0, 'regra nova chega às faturas distantes');
  update public.expenses set installments = 3 where id = e;
  perform pg_temp.eq((select string_agg(x.total_cents::text, ' ' order by x.ref_month) from public.invoices x where x.card_id = c.id and x.total_cents > 0), '3334 3333 3333', 'mudar para 3 vezes tira as outras parcelas');
  perform pg_temp.eq((select invoice_id from public.expenses where id = e), v.id, 'a primeira parcela não muda de fatura');
  update public.expenses set paid_installments = 2 where id = e;
  perform pg_temp.eq((select string_agg(x.total_cents::text, ' ') from public.invoices x where x.card_id = c.id and x.total_cents > 0), '3333', 'parcelas já pagas ficam fora das faturas');
  update public.expenses set paid_installments = 0 where id = e;
  insert into public.invoice_payments (id, group_id, invoice_id, amount_cents, paid_on) select gen_random_uuid(), g, invoice_ids[2], 3333, today from public.expenses where id = e;
  update public.cards set due_day = 5 where id = c.id;
  perform public.rebuild_card(c.id);
  perform pg_temp.eq((select invoice_id from public.expenses where id = e), v.id, 'com parcela paga, refazer não move a compra');
  update public.expenses set deleted_at = now() where id = e;
  perform pg_temp.eq((select sum(total_cents)::int from public.invoices where card_id = c.id), 0, 'excluir a compra tira todas as parcelas');
  select id into n from public.cards where group_id = g and kind = 'pix';
  insert into public.expenses (id, group_id, user_id, amount_cents, description, card_id, spent_on, installments)
    values (gen_random_uuid(), g, '00000000-0000-0000-0000-0000000000a1', 900, 'pix', n, today, 3) returning installments into k;
  perform pg_temp.eq(k, 1, 'só cartão de crédito parcela');
end $$;
rollback;

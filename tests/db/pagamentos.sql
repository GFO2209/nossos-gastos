-- Dívidas, gastos fixos, assinaturas e importação direto no banco. Tudo é desfeito no fim.
begin;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000a1', 'x@example.com', '{"name":"X"}'), ('00000000-0000-0000-0000-0000000000a2', 'y@example.com', '{"name":"Y"}');
insert into public.groups (id, name, invite_code, created_by) values ('00000000-0000-0000-0000-0000000000b1', 'T', 'TESTE234', '00000000-0000-0000-0000-0000000000a1');
insert into public.group_members values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'admin');
create function pg_temp.eq(got anyelement, want anyelement, what text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception '%: veio %, esperado %', what, got, want; end if; raise notice 'ok %', what; end $$;
create function pg_temp.fails(q text, want text, what text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm !~ want then raise exception '%: erro inesperado %', what, sqlerrm; end if; raise notice 'ok %', what; return; end;
  raise exception '%: deveria falhar', what;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', true);

do $$ declare
  g uuid := '00000000-0000-0000-0000-0000000000b1'; u uuid := '00000000-0000-0000-0000-0000000000a1'; today date := private.group_today(g);
  d uuid := gen_random_uuid(); p uuid; f uuid := gen_random_uuid(); s uuid := gen_random_uuid(); x uuid; o public.fixed_occurrences; pix uuid; k int; due date;
  c public.cards; v public.invoices; r jsonb; doc jsonb; mine uuid; tot bigint; was date; q text;
  rest constant text := 'select private.debt_rest(d, gen_random_uuid()) from public.debts d where id = $1';
begin
  select id into pix from public.cards where group_id = g and kind = 'pix';
  -- dívida: R$ 8.000 negociados, R$ 3.000 pagos
  insert into public.debts (id, group_id, user_id, description, amount_cents, negotiated, negotiated_cents) values (d, g, u, 'Banco', 1000000, true, 800000);
  p := gen_random_uuid();
  insert into public.payments (id, group_id, user_id, debt_id, amount_cents, paid_on, card_id, launch) values (p, g, u, d, 300000, today, pix, true);
  execute rest into tot using d; perform pg_temp.eq(tot, 500000::bigint, 'pagamento parcial abate do acordo');
  perform pg_temp.eq((select e.description || e.amount_cents from public.expenses e join public.payments y on y.expense_id = e.id where y.id = p), 'Dívida: Banco300000', 'gasto criado na mesma transação');
  q := format('insert into public.payments (id, group_id, user_id, debt_id, amount_cents, paid_on, launch) values (gen_random_uuid(), %L, %L, %L, 300000, %L, true)', g, u, d, today);
  perform pg_temp.fails(q, 'pagamento igual', 'pagamento repetido é recusado');
  perform pg_temp.eq((select count(*)::int from public.expenses where group_id = g), 1, 'recusa não deixa gasto solto');
  perform pg_temp.fails(format('update public.expenses set amount_cents = 1 where id = (select expense_id from public.payments where id = %L)', p), 'pagamento confirmado', 'gasto ligado não muda sozinho');
  update public.payments set amount_cents = 200000 where id = p;
  perform pg_temp.eq((select e.amount_cents from public.expenses e join public.payments y on y.expense_id = e.id where y.id = p), 200000::bigint, 'editar o pagamento ajusta o gasto');
  update public.payments set deleted_at = now() where id = p;
  execute rest into tot using d; perform pg_temp.eq(tot, 800000::bigint, 'estorno devolve o saldo');
  perform pg_temp.eq((select e.deleted_at is not null from public.expenses e join public.payments y on y.expense_id = e.id where y.id = p), true, 'estorno retira o gasto');
  perform pg_temp.fails(format('update public.payments set amount_cents = 5 where id = %L', p), 'já foi estornado', 'pagamento estornado não muda');
  perform pg_temp.eq((select count(*)::int from public.change_log where row_id = p), 2, 'edição e estorno ficam no histórico');
  insert into public.payments (id, group_id, user_id, debt_id, amount_cents, discount_cents, paid_on) values (gen_random_uuid(), g, u, d, 700000, 100000, today);
  execute rest into tot using d; perform pg_temp.eq(tot, 0::bigint, 'quitação com desconto zera');
  perform pg_temp.fails(replace(q, '300000', '1'), 'já está quitada', 'dívida quitada não recebe outro pagamento');
  perform pg_temp.fails(format('insert into public.payments (id, group_id, user_id, payer_id, debt_id, amount_cents, paid_on) values (gen_random_uuid(), %L, %L, %L, %L, 1, %L)', g, u, '00000000-0000-0000-0000-0000000000a2', d, today), 'ser do grupo', 'responsável de fora é recusado');

  -- gasto fixo mensal
  insert into public.categories (group_id, name) values (g, 'Moradia e contas');
  insert into public.fixed_expenses (id, group_id, user_id, name, amount_cents, category, first_due_on, starts_on) values (f, g, u, 'Aluguel', 150000, 'Moradia', today, today);
  select count(*) into k from public.fixed_occurrences where fixed_id = f and deleted_at is null;
  perform pg_temp.eq(k between 2 and 3, true, 'gera o de hoje e os próximos');
  select * into o from public.fixed_occurrences where fixed_id = f and due_on = today;
  insert into public.payments (id, group_id, user_id, occurrence_id, amount_cents, paid_on, launch) values (gen_random_uuid(), g, u, o.id, 151000, today, true) returning id into p;
  perform pg_temp.eq((select e.amount_cents || ' ' || t.name from public.expenses e join public.payments y on y.expense_id = e.id join public.categories t on t.id = e.category_id where y.id = p), '151000 Moradia e contas', 'gasto com o valor pago e a categoria do grupo');
  q := format('insert into public.payments (id, group_id, user_id, occurrence_id, amount_cents, paid_on) values (gen_random_uuid(), %L, %L, %L, 1, %L)', g, u, o.id, today);
  perform pg_temp.fails(q, 'já foi pago', 'o mesmo vencimento não é pago duas vezes');
  perform private.refresh_all(); perform private.refresh_all();
  perform pg_temp.eq((select count(*)::int from public.fixed_occurrences where fixed_id = f and deleted_at is null), k, 'rotina diária não duplica');
  perform pg_temp.eq(exists (select 1 from public.fixed_occurrences where fixed_id = f and due_on = (today + interval '1 month')::date and deleted_at is null), true, 'próxima ocorrência já existe');
  update public.fixed_expenses set active = false where id = f;
  perform pg_temp.eq((select count(*)::int from public.fixed_occurrences where fixed_id = f and deleted_at is null), 1, 'pausar mantém só o que foi pago');
  update public.fixed_expenses set active = true, amount_cents = 160000 where id = f;
  perform pg_temp.eq((select string_agg(distinct amount_cents::text, ' ' order by amount_cents::text) from public.fixed_occurrences where fixed_id = f and deleted_at is null), '150000 160000', 'valor novo só nos próximos');
  update public.fixed_expenses set first_due_on = (today + interval '1 month')::date + 5 where id = f;
  perform pg_temp.eq((select min(due_on) from public.fixed_occurrences where fixed_id = f and deleted_at is null and due_on > today), (today + interval '1 month')::date + 5, 'mudar o vencimento move o próximo, sem repetir o mês');
  update public.fixed_expenses set deleted_at = now() where id = f;
  perform pg_temp.eq((select count(*)::int from public.payments where id = p and deleted_at is null), 1, 'excluir mantém o pagamento');
  perform pg_temp.eq((select count(*)::int from public.fixed_occurrences where fixed_id = f and deleted_at is null), 1, 'excluir tira os vencimentos em aberto');
  -- dia 31, quinzenal e data final
  f := gen_random_uuid();
  insert into public.fixed_expenses (id, group_id, user_id, name, amount_cents, first_due_on, starts_on, ends_on) values (f, g, u, 'Fim do mês', 100, '2026-01-31', '2026-01-31', '2026-04-30');
  perform pg_temp.eq((select string_agg(due_on::text, ' ' order by due_on) from public.fixed_occurrences where fixed_id = f), '2026-01-31 2026-02-28 2026-03-31 2026-04-30', 'dia 31 e data final');
  f := gen_random_uuid();
  insert into public.fixed_expenses (id, group_id, user_id, name, amount_cents, first_due_on, starts_on, every, unit) values (f, g, u, 'Quinzena', 100, today, today, 15, 'day');
  perform pg_temp.eq((select string_agg((due_on - today)::text, ' ' order by due_on) from public.fixed_occurrences where fixed_id = f), '0 15 30 45', 'quinzenal');
  select * into o from public.fixed_occurrences where fixed_id = f and due_on = today + 15;
  update public.fixed_occurrences set canceled = true where id = o.id; perform private.refresh_all();
  perform pg_temp.eq((select canceled and deleted_at is null from public.fixed_occurrences where id = o.id), true, 'cancelado continua cancelado');
  -- ligar a um gasto que já existe
  x := gen_random_uuid(); insert into public.expenses (id, group_id, user_id, amount_cents, description, spent_on) values (x, g, u, 100, 'já lançado', today);
  select id into o.id from public.fixed_occurrences where fixed_id = f and due_on = today;
  insert into public.payments (id, group_id, user_id, occurrence_id, amount_cents, paid_on, expense_id) values (gen_random_uuid(), g, u, o.id, 100, today, x) returning id into p;
  perform pg_temp.fails(format('update public.expenses set deleted_at = now() where id = %L', x), 'pagamento confirmado', 'gasto ligado não é excluído sozinho');
  update public.payments set deleted_at = now() where id = p;
  perform pg_temp.eq((select deleted_at from public.expenses where id = x), null::timestamptz, 'estorno preserva o gasto que já existia');

  -- assinatura
  insert into public.subscriptions (id, group_id, user_id, service, period, last_paid_on, amount_cents) values (s, g, u, 'Filmes', 'monthly', (today - interval '1 month')::date, 3990);
  due := private.renewal((select z from public.subscriptions z where id = s), (today - interval '1 month')::date);
  insert into public.payments (id, group_id, user_id, subscription_id, due_on, amount_cents, paid_on) values (gen_random_uuid(), g, u, s, due, 3990, today) returning id into p;
  perform pg_temp.eq((select next_due_on from public.subscriptions where id = s), (due + interval '1 month')::date, 'próxima cobrança segue o ciclo');
  perform pg_temp.fails(format('insert into public.payments (id, group_id, user_id, subscription_id, due_on, amount_cents, paid_on) values (gen_random_uuid(), %L, %L, %L, %L, 1, %L)', g, u, s, due, today), 'já foi pago', 'renovação não é paga duas vezes');
  update public.payments set deleted_at = now() where id = p;
  perform pg_temp.eq((select last_paid_on from public.subscriptions where id = s), (today - interval '1 month')::date, 'estorno volta a data');
  update public.subscriptions set last_paid_on = today where id = s;
  perform pg_temp.eq((select next_due_on from public.subscriptions where id = s), null::date, 'corrigir a data à mão volta a contar dela');

  -- importação: parcela 3/10 de R$ 120, compra à vista, crédito
  insert into public.cards (group_id, name, kind, due_day, closing_days, limit_cents) values (g, 'Azul', 'credit', extract(day from today + 10), 7, 500000) returning * into c;
  mine := gen_random_uuid(); -- já existia, mas a data da compra a pôs em outra fatura
  insert into public.expenses (id, group_id, user_id, amount_cents, description, card_id, spent_on, installments) values (mine, g, u, 60000, 'Sofá', c.id, today - 40, 2);
  select invoice_id into x from public.expenses where id = mine;
  doc := jsonb_build_object('id', gen_random_uuid(), 'card_id', c.id, 'due_on', today + 10, 'closes_on', today + 1, 'total_cents', 53000, 'last4', '1234', 'lines', jsonb_build_array(
    jsonb_build_object('kind', 'purchase', 'key', 'a', 'description', 'TV', 'date', today - 65, 'amount_cents', 12000, 'number', 3, 'of', 10),
    jsonb_build_object('kind', 'purchase', 'key', 'b', 'description', 'Café', 'date', today - 2, 'amount_cents', 1000),
    jsonb_build_object('kind', 'purchase', 'key', 'c', 'description', 'Sofá', 'date', today - 1, 'amount_cents', 30000, 'number', 1, 'of', 2, 'expense_id', mine),
    jsonb_build_object('kind', 'credit', 'key', 'd', 'description', 'Estorno', 'date', today - 1, 'amount_cents', 500)));
  r := public.import_invoice(doc);
  perform pg_temp.eq(r ->> 'created', '3', 'importação cria três'); perform pg_temp.eq(r ->> 'moved', '1', 'e move a que já existia');
  select i.* into v from public.invoices i join public.invoice_imports m on m.invoice_id = i.id where m.id = (doc ->> 'id')::uuid;
  perform pg_temp.eq(v.total_cents, 43000::bigint, 'total da fatura: 120 + 10 + 300');
  perform pg_temp.eq(v.closes_on, today + 1, 'fechamento vem da fatura');
  select sum(total_cents) into tot from public.invoices where card_id = c.id and ref_month > v.ref_month;
  perform pg_temp.eq(tot, 84000 + 30000::bigint, 'futuras: 7 x 120 da TV e 1 x 300 do sofá');
  perform pg_temp.eq((select paid_installments || '/' || installments || ' ' || amount_cents from public.expenses where import_key = 'a'), '2/10 120000', 'compra única com o valor cheio e as cobradas fora');
  r := public.import_invoice(doc); perform pg_temp.eq(r ->> 'again', 'true', 'reenviar a confirmação não repete');
  r := public.import_invoice(jsonb_set(doc, '{id}', to_jsonb(gen_random_uuid())));
  perform pg_temp.eq((r ->> 'created') || (r ->> 'moved') || (r ->> 'skipped'), '004', 'importar de novo não cria nada');
  perform pg_temp.eq((select sum(total_cents) from public.invoices where card_id = c.id), 157000::numeric, 'nem compromete o limite outra vez');
  perform private.refresh_all(); perform public.rebuild_card(c.id);
  perform pg_temp.eq((select closes_on from public.invoices where id = v.id), today + 1, 'datas confirmadas não são refeitas');
  perform pg_temp.eq((select invoice_id from public.expenses where id = mine), v.id, 'nem a compra ancorada');
  -- mês seguinte: a mesma compra chega como 4/10
  r := public.import_invoice(jsonb_build_object('id', gen_random_uuid(), 'card_id', c.id, 'due_on', (today + 10 + interval '1 month')::date, 'lines', jsonb_build_array(
    jsonb_build_object('kind', 'purchase', 'key', 'a', 'description', 'TV', 'date', today - 65, 'amount_cents', 12000, 'number', 4, 'of', 10))));
  perform pg_temp.eq(r ->> 'created', '0', 'parcela 4/10 reconhece a compra');
  -- mês que o cartão ainda não tinha: a fatura nasce na própria importação
  r := public.import_invoice(jsonb_build_object('id', gen_random_uuid(), 'card_id', c.id, 'due_on', (today + 10 - interval '7 months')::date, 'lines', jsonb_build_array(
    jsonb_build_object('kind', 'purchase', 'key', 'velha', 'description', 'Antiga', 'date', today - 230, 'amount_cents', 700))));
  perform pg_temp.eq((select i.due_on from public.invoices i join public.expenses e on e.invoice_id = i.id where e.import_key = 'velha'), (today + 10 - interval '7 months')::date, 'fatura antiga importada com o próprio vencimento');
  perform public.undo_import(m.id) from public.invoice_imports m where m.group_id = g order by created_at desc;
  perform pg_temp.eq((select count(*)::int from public.expenses where group_id = g and import_id is not null and deleted_at is null), 0, 'desfazer retira o que foi criado');
  perform pg_temp.eq((select invoice_id::text || anchored || (deleted_at is null) from public.expenses where id = mine), x::text || 'falsetrue', 'e devolve a compra antiga ao lugar');
  perform pg_temp.eq((select locked from public.invoices where id = v.id), false, 'e as datas da fatura');
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2"}', true);
  perform pg_temp.fails(format('select public.import_invoice(%L)', jsonb_set(doc, '{id}', to_jsonb(gen_random_uuid()))), 'permissão', 'quem é de fora não importa');
end $$;
rollback;

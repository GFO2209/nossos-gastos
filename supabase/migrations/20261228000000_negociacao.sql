-- Acordo da dívida: valor negociado e andamento das parcelas. Só acrescenta.
alter table public.debts
  add column negotiated_cents bigint check (negotiated_cents between 1 and 9999999999),
  add column installments int check (installments between 1 and 600),
  add column paid_installments int not null default 0 check (paid_installments >= 0),
  add constraint debts_paid_installments check (paid_installments <= coalesce(installments, 0));
grant insert (negotiated_cents, installments, paid_installments), update (negotiated_cents, installments, paid_installments) on public.debts to authenticated;

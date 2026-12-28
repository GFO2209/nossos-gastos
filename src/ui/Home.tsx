import { ArrowDownLeft, ArrowUpRight, Banknote, ChevronRight, CreditCard, HandCoins, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { commitments, daysBetween, formatBRL, formatDate, formatMoment, monthLabel, monthOf, sumCents, totalsByUser, usedLimit, type Bill, type Debt, type Expense, type Fixed, type Income, type Part, type Payment, type Settlement } from '../lib/logic.ts'
import { debtState, fixedPerMonth, futureParts, upcoming, type Due } from '../lib/plan.ts'
import type { Card, Group, State, User } from '../lib/store.ts'
import { getShowLimits } from '../lib/theme.ts'
import { DueTag, Empty, ExpenseRow, Fold, memberColor, memberName, Page, PayButton, Progress } from './common.tsx'
import { percentText } from './Debts.tsx'

export function Home({ s, user, group, expenses, incomes, parts, bills, billPayments, debts, fixed, payments, dues, today, onEdit, onAll, onBills, onCards, onDebts, onDue, onPay }: {
  s: State; user: User; group: Group; expenses: Expense[]; incomes: Income[]; parts: Part[]; bills: Bill[]; billPayments: Payment[]; debts: Debt[]; fixed: Fixed[]; payments: Settlement[]; dues: Due[]; today: string
  onEdit: (e: Expense) => void; onAll: () => void; onBills: () => void; onCards: () => void; onDebts: () => void; onDue: (d: Due) => void; onPay?: (d: Due) => void
}) {
  const month = monthOf(today)
  const list = expenses.filter((e) => monthOf(e.spent_on) === month)
  const total = sumCents(list)
  const byUser = totalsByUser(list)
  const people = s.members.filter((m) => m.active || byUser.has(m.id))
  const credit = new Set(s.cards.filter((c) => c.kind === 'credit').map((c) => c.id))
  const cards = s.cards.filter((c) => c.kind === 'credit' && !c.archived)
  const due = commitments(bills, today)
  const days = due.next ? daysBetween(today, due.next.due_on) : 0
  const income = sumCents(incomes.filter((i) => monthOf(i.received_on) === month))
  // pagos sem gasto ligado: contam no saldo uma vez, aqui
  const debtOut = payments.filter((p) => p.debt_id && !p.launch && !p.expense_id && monthOf(p.paid_on) === month).reduce((t, p) => t + p.amount_cents, 0)
  const balance = income - total - debtOut
  const states = debts.map((d) => ({ d, p: debtState(d, payments, today) }))
  const owed = states.reduce((t, x) => t + x.p.rest, 0)
  const settled = states.filter((x) => x.d.negotiated).reduce((t, x) => t + x.p.paid, 0)
  const future = futureParts(parts, bills, today).reduce((t, p) => t + p.amount_cents, 0)
  const limited = cards.filter((c) => c.limit_cents)
  const limit = limited.reduce((t, c) => t + c.limit_cents!, 0)
  const agreed = states.reduce((t, x) => t + x.p.value, 0)
  const available = limit - limited.reduce((t, c) => t + usedLimit(bills, c.id), 0)
  // inclui exclusões: a data é a mesma em todos os aparelhos
  let updated = ''
  for (const t of ['expenses', 'payments'] as const) for (const r of s.rows[t].values()) if (!updated || Date.parse(r.updated_at) > Date.parse(updated)) updated = r.updated_at
  const canWrite = group.role !== 'viewer'

  return (
    <Page title="Gastos" above={group.name}>
      <section className="hero px-5 py-5">
        <h2 className="text-[13px] font-semibold text-muted">GASTOS DO MÊS</h2>
        <p key={total} data-testid="total" className="bump money mt-1 origin-left text-[clamp(2.25rem,12vw,3.25rem)] leading-tight font-bold tracking-tight">{s.dataReady ? formatBRL(total) : '…'}</p>
        <p className="text-[15px] text-muted">{monthLabel(month)} · <span data-testid="count">{list.length === 1 ? '1 despesa registrada' : `${list.length} despesas registradas`}</span></p>
        <dl className="mt-4 grid grid-cols-2 gap-3">
          <div className="min-w-0"><dt className="text-[15px] text-muted">Entradas</dt><dd className="money text-[17px] font-semibold" data-testid="ind-income">{formatBRL(income)}</dd></div>
          <div className="min-w-0"><dt className="text-[15px] text-muted">Saldo do período</dt><dd className={`money text-[17px] font-semibold ${balance < 0 ? 'text-danger' : ''}`} data-testid="ind-balance">{formatBRL(balance)}</dd></div>
        </dl>
        {total > 0 && (
          <div className="mt-5 flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
            {people.map((m) => <span key={m.id} className="transition-[flex-grow] duration-500" style={{ flexGrow: byUser.get(m.id) ?? 0, background: memberColor(s.members, m.id) }} />)}
          </div>
        )}
        <ul className="mt-3 grid grid-cols-1 gap-1" aria-label="Total por integrante">
          {people.map((m) => (
            <li key={m.id} className="flex items-center gap-2.5 py-1">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: memberColor(s.members, m.id) }} />
              <span className="min-w-0 flex-1 truncate">{m.name}{m.id === user.id && <span className="text-muted"> (você)</span>}</span>
              <span className="money font-semibold">{formatBRL(byUser.get(m.id) ?? 0)}</span>
            </li>
          ))}
        </ul>
        {updated && <p className="mt-3 border-t border-line pt-3 text-[13px] text-muted">Última atualização: {formatMoment(updated)}</p>}
      </section>

      <Fold id="indicadores" title="Indicadores do mês">
        {(limit > 0 || agreed > 0) && (
          <div className="mb-3 grid auto-cols-fr grid-flow-col gap-3">
            {limit > 0 && <Ring icon={CreditCard} percent={(1 - available / limit) * 100} label="Limite usado" detail={`de ${formatBRL(limit)}`} onClick={onBills} />}
            {agreed > 0 && <Ring icon={HandCoins} percent={(1 - owed / agreed) * 100} label="Dívida paga" detail={`de ${formatBRL(agreed)}`} onClick={onDebts} />}
          </div>
        )}
        <dl className="card grid grid-cols-1 overflow-hidden pt-2.5">
          {debtOut > 0 && <Line label="Dívidas pagas, fora dos gastos" value={formatBRL(debtOut)} id="ind-debt-out" />}
          <Line label="Gastos fixos por mês" value={formatBRL(fixedPerMonth(fixed))} id="ind-fixed" />
          <Line label="Dívidas em aberto" value={formatBRL(owed)} id="ind-debts" />
          <Line label="Já pago em renegociações" value={formatBRL(settled)} id="ind-settled" good={settled > 0} />
          <Line label="Parcelas futuras no cartão" value={formatBRL(future)} id="ind-future" />
          {limited.length > 0 && <Line label="Limite disponível" value={formatBRL(available)} id="ind-limit" danger={available < 0} />}
        </dl>
      </Fold>

      <Upcoming s={s} dues={dues} today={today} onDue={onDue} onPay={onPay} />

      {cards.length > 0 && (
        <Fold id="faturas" title="Faturas" aside={formatBRL(due.total)}>
          <div className="card px-5 py-4">
            <h3 className="text-[13px] font-semibold text-muted">LIMITE DOS CARTÕES</h3>
            <ul className="grid grid-cols-1 gap-4 pt-3" aria-label="Limite dos cartões">
              {cards.map((c) => <LimitBar key={c.id} card={c} used={usedLimit(bills, c.id)} onSet={canWrite ? onCards : undefined} />)}
            </ul>
          </div>
          <div className="card mt-3 px-5 py-4">
            <dl className="-mx-5 -mt-2">
              <Line label="Compras do mês no crédito" value={formatBRL(sumCents(list.filter((e) => e.card_id && credit.has(e.card_id))))} id="on-credit" />
              <Line label="Faturas em aberto" value={formatBRL(due.total)} id="owed" />
              <Line label="A pagar em 30 dias" value={formatBRL(due.in30)} id="in30" />
              {due.overdue > 0 && <Line label="Já vencido" value={formatBRL(due.overdue)} danger />}
            </dl>
            <button className="-mb-2 flex min-h-11 w-full items-center gap-2 py-1.5 text-left text-accent" onClick={onBills}>
              <span className="min-w-0 flex-1">{due.next
                ? <>Próxima: {s.cards.find((c) => c.id === due.next!.card_id)?.name}, {formatBRL(due.next.rest)}, {days === 0 ? 'vence hoje' : `vence em ${formatDate(due.next.due_on)}`}</>
                : 'Ver faturas'}</span>
              <ChevronRight size={18} className="shrink-0" aria-hidden />
            </button>
          </div>
        </Fold>
      )}

      {debts.length > 0 && (
        <Fold id="dividas" title="Dívidas" aside={formatBRL(owed)}>
          <div className="card px-5 py-4">
            <ul className="grid grid-cols-1 gap-4" aria-label="Resumo das dívidas">
              {states.filter((x) => x.p.rest > 0).sort((a, b) => Number(b.d.negotiated) - Number(a.d.negotiated) || b.p.rest - a.p.rest).slice(0, 4).map(({ d, p }) => (
                <li key={d.id}>
                  <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate font-medium">{d.description}</span><span className="money font-semibold">{formatBRL(p.rest)}</span></div>
                  {(d.negotiated || p.paid > 0) && <><Progress className="mt-1.5" percent={p.percent} label={`Quitado de ${d.description}`} /><p className="mt-1 text-[15px] text-muted">{percentText(p)} pago</p></>}
                </li>
              ))}
            </ul>
            <button className="-mb-2 flex min-h-11 w-full items-center gap-2 pt-2 text-left text-accent" onClick={onDebts}><span className="flex-1">Ver dívidas</span><ChevronRight size={18} aria-hidden /></button>
          </div>
        </Fold>
      )}

      <Fold id="movimentos" title="Últimas movimentações">
        <Moves s={s} user={user} expenses={expenses} incomes={incomes} payments={payments} debts={debts} bills={bills} billPayments={billPayments} onEdit={canWrite ? onEdit : undefined} />
        {expenses.length > 0 && <button className="flex h-11 w-full items-center justify-end gap-0.5 pr-1 text-accent" onClick={onAll}>Ver todas <ChevronRight size={18} aria-hidden /></button>}
        {!list.length && s.dataReady && <Empty>Nenhum gasto em {monthLabel(month).toLowerCase()}. {canWrite && 'Toque em “Adicionar gasto” para lançar o primeiro.'}</Empty>}
      </Fold>
    </Page>
  )
}

const Ring = ({ icon: Icon, percent, label, detail, onClick }: { icon: LucideIcon; percent: number; label: string; detail: string; onClick: () => void }) => {
  // só mostra 100% quando chegou lá, e nunca 0% se já começou
  const shown = percent > 0 && percent < 1 ? '<1' : String(percent < 100 ? Math.min(99, Math.round(percent)) : Math.round(percent))
  return (
    <button className="card min-w-0 flex flex-col items-start p-4 text-left only:flex-row only:items-center only:gap-4 active:opacity-80" onClick={onClick}>
      <span className="relative grid size-15 shrink-0 place-items-center">
        <svg viewBox="0 0 60 60" className="absolute inset-0 -rotate-90" fill="none" strokeWidth="7" aria-hidden>
          <circle cx="30" cy="30" r="26" className="stroke-sunken" />
          {percent > 0 && <circle cx="30" cy="30" r="26" pathLength="100" strokeLinecap="round" strokeDasharray={`${Math.min(100, percent)} 100`} className={`transition-[stroke-dasharray] duration-500 ${percent > 100 ? 'stroke-danger' : 'stroke-fill'}`} />}
        </svg>
        <Icon size={22} strokeWidth={1.9} aria-hidden />
      </span>
      <span className="block min-w-0 not-first:mt-2.5"><span className="block text-[15px] text-muted">{label}</span>
      <span className="block text-2xl leading-tight font-bold tabular-nums">{shown}%</span>
      <span className="block text-[13px] break-words text-muted">{detail}</span></span>
    </button>
  )
}
const Line = ({ label, value, id, danger, good }: { label: string; value: string; id?: string; danger?: boolean; good?: boolean }) => (
  <div className={`flex items-baseline justify-between gap-3 px-5 py-1.5 last:pb-3 ${danger ? 'text-danger' : ''}`}><dt className="min-w-0">{label}</dt><dd className={`money font-semibold ${good ? 'text-good' : ''}`} data-testid={id}>{value}</dd></div>
)

// ---------------------------------------------------------------- Próximos 2 dias

const SHOWN = 4
function Upcoming({ s, dues, today, onDue, onPay }: { s: State; dues: Due[]; today: string; onDue: (d: Due) => void; onPay?: (d: Due) => void }) {
  const [all, setAll] = useState(false)
  const { list, late, total, lateTotal } = upcoming(dues, today)
  // pendentes antes dos pagos
  const ordered = [...list].sort((a, b) => Number(a.status === 'paid') - Number(b.status === 'paid') || a.due.localeCompare(b.due))
  const shown = all ? ordered : ordered.slice(0, SHOWN)
  const row = (d: Due) => (
    <li key={d.key} className="flex items-center border-b border-line last:border-0">
      <button className="flex min-w-0 flex-1 gap-3 px-4 py-3 text-left active:bg-sunken" onClick={() => onDue(d)} aria-label={`Abrir ${d.name}, ${formatBRL(d.amount)}`}>
        <span className={`mt-1.5 h-10 w-1.5 shrink-0 rounded-full ${d.status === 'paid' ? 'bg-good' : d.status === 'late' ? 'bg-danger' : 'bg-soon'}`} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="line-clamp-2 max-w-full font-medium break-words">{d.name}</span><span className={`money font-semibold ${d.status === 'paid' ? 'text-muted' : ''}`}>{formatBRL(d.amount)}</span></span>
          <DueTag due={d} today={today} />
          <span className="block text-[15px] break-words text-muted">{d.category}{(d.holder || d.responsible) && ` · ${d.holder || memberName(s.members, d.responsible!)}`}</span>
          {d.onCard && d.status !== 'paid' && <span className="block text-[15px] text-muted">No cartão de crédito: fora do total</span>}
        </span>
      </button>
      {onPay && d.status !== 'paid' && <PayButton name={d.name} onClick={() => onPay(d)} />}
    </li>
  )
  return (
    <>
      <Fold id="proximos" title="Próximos 2 dias" aside={<span data-testid="next-total">{formatBRL(total)}</span>}>
        {list.length ? (
          <>
            <ul className="card overflow-hidden" aria-label="Próximos 2 dias">{shown.map(row)}</ul>
            {ordered.length > SHOWN && <button className="flex h-11 w-full items-center justify-center text-accent" onClick={() => setAll(!all)}>{all ? 'Mostrar menos' : `Ver todos (${ordered.length})`}</button>}
          </>
        ) : s.dataReady && <Empty>Nada vence de hoje até depois de amanhã.</Empty>}
      </Fold>
      {late.length > 0 && (
        <Fold id="atrasados" title="Atrasados" aside={<span className="text-danger" data-testid="late-total">{formatBRL(lateTotal)}</span>}>
          <ul className="card overflow-hidden" aria-label="Atrasados">{late.map(row)}</ul>
        </Fold>
      )}
    </>
  )
}

// ---------------------------------------------------------------- Movimentações

function Moves({ s, user, expenses, incomes, payments, debts, bills, billPayments, onEdit }: {
  s: State; user: User; expenses: Expense[]; incomes: Income[]; payments: Settlement[]; debts: Debt[]; bills: Bill[]; billPayments: Payment[]; onEdit?: (e: Expense) => void
}) {
  const move = (id: string, icon: typeof Banknote, title: string, amount: number, date: string, who: string, plus: boolean, pending?: boolean) => {
    const Icon = icon
    return (
      <li key={id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-0">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sunken"><Icon size={19} strokeWidth={1.9} aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3"><span className="line-clamp-2 min-w-0 font-medium break-words">{title}</span><span className={`money flex items-center gap-1 font-semibold ${plus ? 'text-good' : ''}`}>{plus ? <ArrowDownLeft size={15} aria-label="Entrou" /> : <ArrowUpRight size={15} className="text-muted" aria-label="Saiu" />}{formatBRL(amount)}</span></span>
          <span className="flex justify-between gap-3 text-[15px] text-muted"><span className="min-w-0 truncate">{memberName(s.members, who)}</span><span className="shrink-0 tabular-nums">{pending ? 'Aguardando envio' : formatDate(date)}</span></span>
        </span>
      </li>
    )
  }
  const rows: { date: string; at: string; view: ReactNode }[] = [
    ...expenses.slice(0, 6).map((e) => ({ date: e.spent_on, at: e.created_at, view: <ExpenseRow key={e.id} expense={e} s={s} meId={user.id} onEdit={onEdit} /> })),
    ...incomes.slice(0, 6).map((i) => ({ date: i.received_on, at: i.created_at, view: move(i.id, Banknote, i.description, i.amount_cents, i.received_on, i.user_id, true, i.pending) })),
    // com gasto ligado, o próprio gasto já aparece
    ...payments.filter((p) => p.debt_id && !p.launch && !p.expense_id).map((p) => ({ date: p.paid_on, at: p.created_at, view: move(p.id, HandCoins, `Dívida: ${debts.find((d) => d.id === p.debt_id)?.description ?? 'retirada'}`, p.amount_cents, p.paid_on, p.payer_id ?? p.user_id, false, p.pending) })),
    ...billPayments.filter((p) => p.kind !== 'credit').slice(0, 6).map((p) => ({ date: p.paid_on, at: p.created_at, view: move(p.id, CreditCard, `Fatura ${s.cards.find((c) => c.id === bills.find((b) => b.id === p.invoice_id)?.card_id)?.name ?? ''}`, p.amount_cents, p.paid_on, p.payer_id ?? p.user_id, false, p.pending) })),
  ]
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at))
  return rows.length ? <ul className="card overflow-hidden">{rows.slice(0, 6).map((r) => r.view)}</ul> : null
}

function LimitBar({ card: c, used, onSet }: { card: Card; used: number; onSet?: () => void }) {
  if (!c.limit_cents) return (
    <li className="flex items-center justify-between gap-3">
      <span className="min-w-0 truncate font-medium">{c.name}</span>
      {onSet ? <button className="-my-2 h-11 shrink-0 text-[15px] text-accent" aria-label={`Informar limite de ${c.name}`} onClick={onSet}>Informar limite</button> : <span className="text-[15px] text-muted">Sem limite informado</span>}
    </li>
  )
  const percent = Math.round((used / c.limit_cents) * 100)
  const over = used > c.limit_cents
  const values = `${formatBRL(used)} de ${formatBRL(c.limit_cents)}`
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate font-medium">{c.name}</span>
        <span className={`shrink-0 text-[15px] tabular-nums ${over ? 'font-semibold text-danger' : 'text-muted'}`}>{percent}%</span>
      </div>
      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-label={`Limite usado de ${c.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent)} aria-valuetext={values}>
        {used > 0 && <div className="h-full min-w-2.5 rounded-full ring-1 ring-ink/25 transition-[width] duration-500 ring-inset" style={{ width: `${Math.min(100, (used / c.limit_cents) * 100)}%`, background: over ? 'var(--danger)' : c.color }} />}
      </div>
      {getShowLimits() && <p className="mt-1.5 text-[15px] text-muted tabular-nums">{values}</p>}
    </li>
  )
}

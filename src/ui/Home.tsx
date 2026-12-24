import { ChevronRight } from 'lucide-react'
import { commitments, daysBetween, formatBRL, formatDate, formatMoment, monthLabel, monthOf, sumCents, totalsByUser, usedLimit, type Bill, type Expense } from '../lib/logic.ts'
import type { Card, Group, State, User } from '../lib/store.ts'
import { getShowLimits } from '../lib/theme.ts'
import { Empty, ExpenseRow, memberColor, Page } from './common.tsx'

export function Home({ s, user, group, expenses, bills, today, onEdit, onAll, onBills, onCards }: {
  s: State; user: User; group: Group; expenses: Expense[]; today: string; onEdit: (e: Expense) => void; onAll: () => void; bills: Bill[]; onBills: () => void; onCards: () => void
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
  // inclui exclusões: a data é a mesma em todos os aparelhos
  let updated = ''
  for (const r of s.rows.expenses.values()) if (!updated || Date.parse(r.updated_at) > Date.parse(updated)) updated = r.updated_at

  return (
    <Page title="Gastos" above={group.name}>
      <section className="card px-5 py-5">
        <h2 className="text-[13px] font-semibold text-muted">GASTOS DO MÊS</h2>
        <p key={total} data-testid="total" className="bump money mt-1 origin-left text-[clamp(2.25rem,12vw,3.25rem)] leading-tight font-bold tracking-tight">{s.dataReady ? formatBRL(total) : '…'}</p>
        <p className="text-[15px] text-muted">{monthLabel(month)} · <span data-testid="count">{list.length === 1 ? '1 despesa registrada' : `${list.length} despesas registradas`}</span></p>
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

      {cards.length > 0 && (
        <section className="card mt-4 px-5 py-4">
          <h2 className="text-[13px] font-semibold text-muted">LIMITE DOS CARTÕES</h2>
          <ul className="grid grid-cols-1 gap-4 pt-3" aria-label="Limite dos cartões">
            {cards.map((c) => <LimitBar key={c.id} card={c} used={usedLimit(bills, c.id)} onSet={group.role === 'viewer' ? undefined : onCards} />)}
          </ul>
        </section>
      )}

      {credit.size > 0 && (
        <section className="card mt-4 px-5 py-4" aria-label="Resumo financeiro">
          <h2 className="text-[13px] font-semibold text-muted">COMPRAS DO MÊS</h2>
          <dl className="grid gap-1 pt-1">
            <Line label="Total de despesas" value={formatBRL(total)} />
            <Line label="No cartão de crédito" value={formatBRL(sumCents(list.filter((e) => e.card_id && credit.has(e.card_id))))} id="on-credit" />
          </dl>
          <div className="mt-3 border-t border-line pt-3">
            <h2 className="text-[13px] font-semibold text-muted">FATURAS A PAGAR</h2>
            <dl className="grid gap-1 pt-1">
              <Line label="Em aberto" value={formatBRL(due.total)} id="owed" />
              <Line label="Nos próximos 30 dias" value={formatBRL(due.in30)} id="in30" />
              {due.overdue > 0 && <Line label="Já vencido" value={formatBRL(due.overdue)} danger />}
            </dl>
            <button className="-mb-2 flex min-h-11 w-full items-center gap-2 py-1.5 text-left text-accent" onClick={onBills}>
              <span className="min-w-0 flex-1">{due.next
                ? <>Próxima: {s.cards.find((c) => c.id === due.next!.card_id)?.name}, {formatBRL(due.next.rest)}, {days === 0 ? 'vence hoje' : `vence em ${formatDate(due.next.due_on)}`}</>
                : 'Ver faturas'}</span>
              <ChevronRight size={18} className="shrink-0" aria-hidden />
            </button>
          </div>
        </section>
      )}

      <section className="mt-6">
        <div className="flex items-center justify-between pl-4">
          <h2 className="text-xl font-bold tracking-tight">Últimas despesas</h2>
          {expenses.length > 0 && <button className="flex h-11 items-center gap-0.5 pr-1 text-accent" onClick={onAll}>Ver todas <ChevronRight size={18} aria-hidden /></button>}
        </div>
        {list.length
          ? <ul className="card mt-1 overflow-hidden">{list.slice(0, 5).map((e) => <ExpenseRow key={e.id} expense={e} s={s} meId={user.id} onEdit={group.role === 'viewer' ? undefined : onEdit} />)}</ul>
          : s.dataReady && <Empty>Nenhum gasto em {monthLabel(month).toLowerCase()}. {group.role !== 'viewer' && 'Toque em “Adicionar gasto” para lançar o primeiro.'}</Empty>}
      </section>
    </Page>
  )
}

const Line = ({ label, value, id, danger }: { label: string; value: string; id?: string; danger?: boolean }) => (
  <div className={`flex justify-between gap-3 py-0.5 ${danger ? 'text-danger' : ''}`}><dt>{label}</dt><dd className="money font-semibold" data-testid={id}>{value}</dd></div>
)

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

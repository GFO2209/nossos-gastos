import { ChevronRight } from 'lucide-react'
import { formatBRL, formatMoment, monthLabel, monthOf, sumCents, totalsByUser, type Expense } from '../lib/logic.ts'
import type { Group, State, User } from '../lib/store.ts'
import { Empty, ExpenseRow, memberColor, Page } from './common.tsx'

export function Home({ s, user, group, expenses, today, onEdit, onAll }: {
  s: State; user: User; group: Group; expenses: Expense[]; today: string; onEdit: (e: Expense) => void; onAll: () => void
}) {
  const month = monthOf(today)
  const list = expenses.filter((e) => monthOf(e.spent_on) === month)
  const total = sumCents(list)
  const byUser = totalsByUser(list)
  const people = s.members.filter((m) => m.active || byUser.has(m.id))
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

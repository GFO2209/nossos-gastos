import { ChevronRight, CloudOff, RefreshCw } from 'lucide-react'
import { formatBRL, formatMoment, monthLabel, monthOf, sumCents, totalsByUser, type Expense } from '../lib/logic.ts'
import { discardOp, retryOp, type Group, type State, type User } from '../lib/store.ts'
import { ExpenseRow, memberColor } from './common.tsx'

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
  for (const r of s.rows.values()) if (!updated || Date.parse(r.updated_at) > Date.parse(updated)) updated = r.updated_at
  const pending = s.ops.filter((o) => !o.error).length
  const rejected = s.ops.filter((o) => o.error)

  return (
    <main>
      <section className="on-hero bg-hero px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-7 text-hero-ink sm:mt-6 sm:rounded-3xl">
        <p className="flex items-center justify-between gap-3 text-sm text-hero-muted">
          <span className="truncate font-medium">{group.name}</span>
          {!s.online && <span className="flex shrink-0 items-center gap-1.5"><CloudOff size={15} aria-hidden /> Sem internet</span>}
          {s.online && pending > 0 && <span className="flex shrink-0 items-center gap-1.5"><RefreshCw size={14} aria-hidden /> Enviando…</span>}
        </p>
        <h1 className="mt-6 text-sm font-semibold tracking-wide">GASTOS DO MÊS</h1>
        <p className="text-sm text-hero-muted">{monthLabel(month)}</p>
        <p key={total} data-testid="total" className="bump money mt-1 origin-left text-[clamp(2.25rem,12vw,3.25rem)] leading-tight font-bold tracking-tight">{s.dataReady ? formatBRL(total) : '…'}</p>
        <p className="mt-2 text-sm text-hero-muted">
          <span data-testid="count">{list.length === 1 ? '1 despesa registrada' : `${list.length} despesas registradas`}</span>
          {updated && <span className="block">Última atualização: {formatMoment(updated)}</span>}
        </p>
      </section>

      <div className="grid grid-cols-1 gap-6 px-4 pt-5">
        {!s.online && pending > 0 && (
          <p className="rounded-xl bg-warn-bg px-4 py-3 text-sm text-warn-ink">
            {pending === 1 ? '1 alteração será enviada' : `${pending} alterações serão enviadas`} quando a internet voltar.
          </p>
        )}
        {rejected.map((o) => (
          <div key={o.key} role="alert" className="rounded-xl bg-warn-bg px-4 pt-3 pb-1 text-sm text-warn-ink">
            <p><strong>{o.kind === 'delete' ? 'Uma exclusão' : `${o.input?.description} (${formatBRL(o.input?.amount_cents ?? 0)})`}</strong> não foi {o.kind === 'delete' ? 'feita' : 'salvo'} no grupo. {o.error}</p>
            <div className="flex gap-5 font-semibold">
              <button className="h-11" onClick={() => retryOp(o)}>Tentar de novo</button>
              <button className="h-11" onClick={() => discardOp(o)}>Descartar</button>
            </div>
          </div>
        ))}

        <section aria-label="Total por integrante" className="card px-4 py-4">
          {total > 0 && (
            <div className="mb-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
              {people.map((m) => <span key={m.id} className="transition-[flex-grow] duration-500" style={{ flexGrow: byUser.get(m.id) ?? 0, background: memberColor(s.members, m.id) }} />)}
            </div>
          )}
          <ul className="grid grid-cols-1 gap-1">
            {people.map((m) => (
              <li key={m.id} className="flex items-center gap-2.5 py-1">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: memberColor(s.members, m.id) }} />
                <span className="min-w-0 flex-1 truncate">{m.name}{m.id === user.id && <span className="text-muted"> (você)</span>}</span>
                <span className="money font-semibold">{formatBRL(byUser.get(m.id) ?? 0)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <div className="flex items-center justify-between pl-1">
            <h2 className="text-lg font-semibold">Últimas despesas</h2>
            {expenses.length > 0 && <button className="flex h-11 items-center gap-0.5 font-medium text-accent" onClick={onAll}>Ver todas <ChevronRight size={18} aria-hidden /></button>}
          </div>
          {list.length
            ? <ul className="card mt-1 overflow-hidden">{list.slice(0, 5).map((e) => <ExpenseRow key={e.id} expense={e} categories={s.categories} members={s.members} meId={user.id} onEdit={group.role === 'viewer' ? undefined : onEdit} />)}</ul>
            : s.dataReady && <p className="card mt-1 px-4 py-6 text-muted">
                Nenhum gasto em {monthLabel(month).toLowerCase()}. {group.role !== 'viewer' && 'Toque em “Adicionar gasto” para lançar o primeiro.'}
              </p>}
        </section>
      </div>
    </main>
  )
}

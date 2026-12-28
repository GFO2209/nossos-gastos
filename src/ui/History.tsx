import { Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { byMonth, filterExpenses, formatBRL, monthLabel, monthOf, sumCents, type Expense } from '../lib/logic.ts'
import type { State, User } from '../lib/store.ts'
import { Empty, ExpenseRow, MonthHeader, Page } from './common.tsx'

const PAGE = 100

export function History({ s, user, expenses, today, onEdit }: {
  s: State; user: User; expenses: Expense[]; today: string; onEdit?: (e: Expense) => void
}) {
  const [text, setText] = useState('')
  const [who, setWho] = useState('')
  const [category, setCategory] = useState('')
  const [card, setCard] = useState('')
  const [period, setPeriod] = useState('') // '' | AAAA-MM | 'custom'
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const months = useMemo(() => [...new Set([monthOf(today), ...expenses.map((e) => monthOf(e.spent_on))])].sort().reverse(), [expenses, today])
  const range = period === 'custom' ? { from, to } : period ? { from: `${period}-01`, to: `${period}-31` } : { from: '', to: '' }
  const found = filterExpenses(expenses, { text, user: who, category, card, ...range })
  const filtering = !!(text.trim() || who || category || card || period)
  const clear = () => { setText(''); setWho(''); setCategory(''); setCard(''); setPeriod(''); setFrom(''); setTo('') }

  const groups = byMonth(found, (e) => e.spent_on)
  let left = limit
  const select = (active: boolean) => `h-11 min-w-0 rounded-xl px-3 text-base ${active ? 'bg-fill text-on-fill' : 'bg-surface text-ink'}`
  const used = new Set(expenses.map((e) => e.category_id))
  const authors = new Set(expenses.map((e) => e.user_id))

  return (
    <Page title="Histórico">
      <div className="relative">
        <Search size={19} className="pointer-events-none absolute top-3.5 left-4 text-muted" aria-hidden />
        <input type="search" className="field pl-11" placeholder="Buscar por descrição" aria-label="Buscar por descrição" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <select aria-label="Período" className={`${select(!!period)}`} value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="">Todo o período</option>
          {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          <option value="custom">Escolher datas…</option>
        </select>
        <select aria-label="Integrante" className={select(!!who)} value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Integrante</option>
          {s.members.filter((m) => m.active || authors.has(m.id)).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select aria-label="Categoria" className={select(!!category)} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Categoria</option>
          {s.categories.filter((c) => !c.archived || used.has(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value="none">Sem categoria</option>
        </select>
        <select aria-label="Pago com" className={select(!!card)} value={card} onChange={(e) => setCard(e.target.value)}>
          <option value="">Pago com</option>
          {s.cards.filter((c) => !c.archived || expenses.some((e) => e.card_id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value="none">Não informado</option>
        </select>
      </div>
      {period === 'custom' && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="grid min-w-0 gap-1 text-sm text-muted">De<input type="date" className="field px-3" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="grid min-w-0 gap-1 text-sm text-muted">Até<input type="date" className="field px-3" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
      )}
      {filtering && (
        <div className="mt-3 flex items-center justify-between pl-1" role="status">
          <p><strong className="money">{formatBRL(sumCents(found))}</strong> <span className="text-muted">em {found.length} {found.length === 1 ? 'despesa' : 'despesas'}</span></p>
          <button className="flex h-11 items-center gap-1 font-medium text-accent" onClick={clear}><X size={17} aria-hidden /> Limpar</button>
        </div>
      )}

      {groups.map(([month, list]) => {
        if (left <= 0) return null
        const shown = list.slice(0, left)
        left -= shown.length
        return (
          <section key={month} className="mt-6" data-month={month}>
            <MonthHeader month={month} today={today} total={sumCents(list)} />
            <ul className="card overflow-hidden">
              {shown.map((e) => <ExpenseRow key={e.id} expense={e} s={s} meId={user.id} onEdit={onEdit} />)}
            </ul>
          </section>
        )
      })}
      {found.length > limit && <button className="btn btn-soft mt-4 w-full" onClick={() => setLimit(limit + PAGE)}>Mostrar mais</button>}
      {!found.length && s.dataReady && (
        <div className="mt-5"><Empty>{filtering ? 'Nenhum gasto encontrado com esses filtros.' : 'Os gastos do grupo vão aparecer aqui, separados por mês.'}</Empty></div>
      )}
    </Page>
  )
}

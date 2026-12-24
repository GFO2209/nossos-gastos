import { Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { filterExpenses, formatBRL, monthLabel, monthOf, sumCents, type Expense } from '../lib/logic.ts'
import type { State, User } from '../lib/store.ts'
import { ExpenseRow } from './common.tsx'

const PAGE = 100

export function History({ s, user, expenses, today, onEdit }: {
  s: State; user: User; expenses: Expense[]; today: string; onEdit?: (e: Expense) => void
}) {
  const [text, setText] = useState('')
  const [who, setWho] = useState('')
  const [category, setCategory] = useState('')
  const [period, setPeriod] = useState('') // '' | AAAA-MM | 'custom'
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [limit, setLimit] = useState(PAGE)

  const months = useMemo(() => [...new Set([monthOf(today), ...expenses.map((e) => monthOf(e.spent_on))])].sort().reverse(), [expenses, today])
  const range = period === 'custom' ? { from, to } : period ? { from: `${period}-01`, to: `${period}-31` } : { from: '', to: '' }
  const found = filterExpenses(expenses, { text, user: who, category, ...range })
  const filtering = !!(text.trim() || who || category || period)
  const clear = () => { setText(''); setWho(''); setCategory(''); setPeriod(''); setFrom(''); setTo('') }

  const groups = new Map<string, Expense[]>()
  for (const e of found) {
    const m = monthOf(e.spent_on)
    if (!groups.has(m)) groups.set(m, [])
    groups.get(m)!.push(e)
  }
  let left = limit
  const select = (active: boolean) => `h-11 min-w-0 rounded-xl px-3 text-base sm:text-sm font-medium ${active ? 'bg-accent text-on-accent' : 'bg-sunken text-ink'}`
  const used = new Set(expenses.map((e) => e.category_id))
  const authors = new Set(expenses.map((e) => e.user_id))

  return (
    <main className="px-4 pt-[calc(1.25rem+env(safe-area-inset-top))]">
      <h1 className="pl-1 text-2xl font-bold tracking-tight">Histórico</h1>
      <div className="relative mt-4">
        <Search size={19} className="pointer-events-none absolute top-3.5 left-4 text-muted" aria-hidden />
        <input type="search" className="field pl-11" placeholder="Buscar por descrição" aria-label="Buscar por descrição" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <select aria-label="Período" className={`${select(!!period)} col-span-2 sm:col-span-1`} value={period} onChange={(e) => setPeriod(e.target.value)}>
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

      {[...groups].map(([month, list]) => {
        if (left <= 0) return null
        const shown = list.slice(0, left)
        left -= shown.length
        return (
          <section key={month} className="mt-5" data-month={month}>
            <header className="flex items-baseline justify-between gap-3 px-1 pb-2">
              <h2 className="font-semibold">{monthLabel(month)} {month < monthOf(today) && <span className="ml-1 text-sm font-normal text-muted">Fechado</span>}</h2>
              <span className="money font-semibold">{formatBRL(sumCents(list))}</span>
            </header>
            <ul className="card overflow-hidden">
              {shown.map((e) => <ExpenseRow key={e.id} expense={e} categories={s.categories} members={s.members} meId={user.id} onEdit={onEdit} />)}
            </ul>
          </section>
        )
      })}
      {found.length > limit && <button className="btn btn-soft mt-4 w-full" onClick={() => setLimit(limit + PAGE)}>Mostrar mais</button>}
      {!found.length && s.dataReady && (
        <p className="card mt-5 px-4 py-6 text-muted">{filtering ? 'Nenhum gasto encontrado com esses filtros.' : 'Os gastos do grupo vão aparecer aqui, separados por mês.'}</p>
      )}
    </main>
  )
}

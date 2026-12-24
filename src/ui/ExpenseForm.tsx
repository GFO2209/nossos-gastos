import { Trash2 } from 'lucide-react'
import { useId, useRef, useState, type FormEvent } from 'react'
import { digitsToCents, formatAmount, formatBRL, formatDate, monthLabel, monthOf, validateExpense, type Expense } from '../lib/logic.ts'
import { addExpense, notify, removeExpense, updateExpense, type Category } from '../lib/store.ts'
import { CategoryIcon, Confirm, Dialog, ErrorText } from './common.tsx'

export function ExpenseForm({ expense, categories, today, onClose }: { expense?: Expense; categories: Category[]; today: string; onClose: () => void }) {
  const id = useId()
  const [cents, setCents] = useState(expense?.amount_cents ?? 0)
  const [description, setDescription] = useState(expense?.description ?? '')
  const [category, setCategory] = useState(expense?.category_id ?? null)
  const [date, setDate] = useState(expense?.spent_on ?? today)
  const [errors, setErrors] = useState<ReturnType<typeof validateExpense> & { save?: string }>({})
  const [deleting, setDeleting] = useState(false)
  const saving = useRef(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const descriptionRef = useRef<HTMLInputElement>(null)

  const input = { amount_cents: cents, description: description.trim(), category_id: category, spent_on: date }
  const month = date ? monthOf(date) : monthOf(today)
  const closedMonth = !!date && month < monthOf(today)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const found = validateExpense(input, today)
    setErrors(found)
    if (found.amount) return amountRef.current?.focus()
    if (found.description) return descriptionRef.current?.focus()
    if (found.date || saving.current) return
    saving.current = true // dois toques rápidos salvam uma vez só
    try {
      if (expense) await updateExpense(expense.id, input)
      else await addExpense(input)
      notify(navigator.onLine ? `${formatBRL(cents)} ${expense ? 'atualizado' : 'registrado'}` : 'Salvo. Será enviado quando a internet voltar')
      onClose()
    } catch {
      saving.current = false
      setErrors({ save: 'Não foi possível salvar neste aparelho. Verifique o espaço livre e tente de novo.' })
    }
  }

  // ao editar, a categoria atual vem primeiro para não ficar escondida na rolagem
  const options = categories.filter((c) => !c.archived || c.id === expense?.category_id)
    .sort((a, b) => Number(b.id === expense?.category_id) - Number(a.id === expense?.category_id))
  return (
    <Dialog title={expense ? 'Editar gasto' : 'Novo gasto'} onClose={onClose} full>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-5 pt-2">
        <div>
          <label htmlFor={`${id}-v`} className="text-sm font-medium">Valor</label>
          <div className={`mt-1 flex items-baseline gap-2 border-b-2 pb-1 focus-within:border-accent ${errors.amount ? 'border-danger' : 'border-line'}`}>
            <span className="text-2xl font-medium text-muted" aria-hidden>R$</span>
            <input id={`${id}-v`} ref={amountRef} data-autofocus inputMode="numeric" enterKeyHint="next" autoComplete="off"
              className={`money w-full min-w-0 bg-transparent text-5xl font-bold tracking-tight outline-none! ${cents ? '' : 'text-muted/60'}`}
              value={formatAmount(cents)} aria-invalid={!!errors.amount} aria-describedby={`${id}-ve`}
              onFocus={(e) => { const el = e.target; requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length)) }}
              onChange={(e) => setCents(digitsToCents(e.target.value))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); descriptionRef.current?.focus() } }} />
          </div>
          <ErrorText id={`${id}-ve`}>{errors.amount}</ErrorText>
        </div>

        <div>
          <label className="grid gap-1.5 text-sm font-medium">Descrição
            <input ref={descriptionRef} className="field" value={description} maxLength={120} autoComplete="off" autoCapitalize="sentences"
              enterKeyHint="done" placeholder="Ex.: Feira do supermercado" aria-invalid={!!errors.description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <ErrorText>{errors.description}</ErrorText>
        </div>

        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-sm font-medium">Categoria <span className="font-normal text-muted">(opcional)</span></legend>
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 py-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
            {options.map((c) => (
              <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => setCategory(category === c.id ? null : c.id)}
                className={`flex h-11 shrink-0 max-w-full items-center gap-1.5 rounded-full px-3.5 text-sm font-medium ${category === c.id ? 'bg-accent text-on-accent' : 'bg-sunken'}`}>
                <CategoryIcon name={c.icon} size={16} /><span className="truncate">{c.name}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div>
          <label className="grid gap-1.5 text-sm font-medium">Data
            <input type="date" className="field" value={date} min="2000-01-01" max={today} aria-invalid={!!errors.date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <ErrorText>{errors.date}</ErrorText>
          {closedMonth && <p className="pt-1.5 text-sm text-muted">Entra no total de {monthLabel(month)}, um mês já fechado.</p>}
        </div>

        <ErrorText>{errors.save}</ErrorText>
        <button className="btn btn-primary h-14 text-lg">{expense ? 'Salvar alterações' : 'Salvar despesa'}</button>
        {expense && <button type="button" className="btn text-danger -mt-2" onClick={() => setDeleting(true)}><Trash2 size={18} aria-hidden /> Excluir gasto</button>}
      </form>
      {deleting && expense && (
        <Confirm title="Excluir este gasto?" action="Excluir" onClose={() => setDeleting(false)}
          text={<p><strong className="text-ink">{expense.description}</strong>, {formatBRL(expense.amount_cents)}, {formatDate(expense.spent_on)}. Ele sai do total de todos os integrantes e não pode ser recuperado.</p>}
          onConfirm={async () => { await removeExpense(expense.id); notify('Gasto excluído'); onClose() }} />
      )}
    </Dialog>
  )
}

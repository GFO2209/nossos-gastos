import { Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { changes, formatBRL, formatDate, monthLabel, monthOf, validateExpense, addMonths, findInvoice, installmentCents, type Bill, type Expense } from '../lib/logic.ts'
import { addRow, notify, removeRow, updateRow, type Card, type Category } from '../lib/store.ts'
import { CategoryIcon, Confirm, Dialog, ErrorText, PaymentIcon } from './common.tsx'
import { AmountField, Labeled } from './fields.tsx'

/** Os disponíveis, mais o que já está no gasto (mesmo retirado), que vem primeiro. */
const choices = <T extends { id: string; archived: boolean }>(list: T[], current?: string | null) =>
  list.filter((c) => !c.archived || c.id === current).sort((a, b) => Number(b.id === current) - Number(a.id === current))

function Chips<T extends { id: string; name: string }>({ label, options, value, onChange, icon, wrap }: {
  label: string; options: T[]; value: string | null; onChange: (id: string | null) => void; icon: (o: T) => ReactNode; wrap?: boolean
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 pl-1 text-[15px] font-medium">{label} <span className="font-normal text-muted">(opcional)</span></legend>
      <div className={wrap ? 'flex flex-wrap gap-2' : '-mx-5 flex gap-2 overflow-x-auto px-5 py-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0'}>
        {options.map((o) => (
          <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(value === o.id ? null : o.id)}
            className={`flex h-11 max-w-full shrink-0 items-center gap-2 rounded-full px-4 text-[15px] font-medium ${value === o.id ? 'bg-fill text-on-fill' : 'bg-surface'}`}>
            {icon(o)}<span className="truncate">{o.name}</span>
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function ExpenseForm({ expense, categories, cards, bills, today, onClose }: {
  expense?: Expense; categories: Category[]; cards: Card[]; bills: Bill[]; today: string; onClose: () => void
}) {
  const [cents, setCents] = useState(expense?.amount_cents ?? 0)
  const [description, setDescription] = useState(expense?.description ?? '')
  const [category, setCategory] = useState(expense?.category_id ?? null)
  const [card, setCard] = useState(expense?.card_id ?? null)
  const [times, setTimes] = useState(expense?.installments ?? 1)
  const [settled, setSettled] = useState(expense?.paid_installments ?? 0)
  const [date, setDate] = useState(expense?.spent_on ?? today)
  const [errors, setErrors] = useState<ReturnType<typeof validateExpense> & { save?: string }>({})
  const [deleting, setDeleting] = useState(false)
  const saving = useRef(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const descriptionRef = useRef<HTMLInputElement>(null)

  const picked = cards.find((c) => c.id === card)
  const count = picked?.kind === 'credit' ? times : 1
  const input = {
    amount_cents: cents, description: description.trim(), category_id: category, card_id: card, spent_on: date,
    installments: count, paid_installments: Math.min(settled, count - 1),
  }
  const month = date ? monthOf(date) : monthOf(today)
  const closedMonth = !!date && month < monthOf(today)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const found = validateExpense(input, today)
    if (!found.amount && cents < count) found.amount = 'Valor baixo demais para tantas parcelas.'
    setErrors(found)
    if (found.amount) return amountRef.current?.focus()
    if (found.description) return descriptionRef.current?.focus()
    if (found.date || saving.current) return
    saving.current = true // dois toques rápidos salvam uma vez só
    try {
      if (expense) await updateRow('expenses', expense.id, changes({ ...expense, card_id: expense.card_id ?? null, installments: expense.installments ?? 1, paid_installments: expense.paid_installments ?? 0 }, input))
      else await addRow('expenses', input)
      notify(navigator.onLine ? `${formatBRL(cents)} ${expense ? 'atualizado' : 'registrado'}` : 'Salvo. Será enviado quando a internet voltar')
      onClose()
    } catch {
      saving.current = false
      setErrors({ save: 'Não foi possível salvar neste aparelho. Verifique o espaço livre e tente de novo.' })
    }
  }

  const unchanged = expense && expense.card_id === card && expense.spent_on === date
  const bill = unchanged ? bills.find((b) => b.id === expense.invoice_id) : findInvoice(bills, card, date)
  const cardOptions = choices(cards, expense?.card_id)
  return (
    <Dialog title={expense ? 'Editar gasto' : 'Novo gasto'} onClose={onClose} full>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-5 pt-1">
        <AmountField cents={cents} onChange={setCents} error={errors.amount} inputRef={amountRef} onEnter={() => descriptionRef.current?.focus()} />
        <Labeled label="Descrição" error={errors.description}>
          <input ref={descriptionRef} className="field" value={description} maxLength={120} autoComplete="off" autoCapitalize="sentences"
            enterKeyHint="done" placeholder="Ex.: Feira do supermercado" onChange={(e) => setDescription(e.target.value)} />
        </Labeled>
        {cardOptions.length > 0 && (
          <div>
            <Chips label="Pago com" wrap options={cardOptions} value={card} onChange={setCard} icon={(c) => <PaymentIcon card={c} />} />
            {picked?.kind === 'credit' && (
              <p role="status" className="pt-2 pl-1 text-[15px] text-muted">
                {!picked.due_day ? 'Informe o vencimento deste cartão na aba Cartões para acompanhar a fatura.'
                  : bill && count > 1 ? <>Primeira parcela na fatura que vence em <strong className="text-ink">{formatDate(bill.due_on)}</strong>, última na de {monthLabel(addMonths(bill.ref_month, count - 1)).toLowerCase()}. No total do mês, a compra conta inteira na data dela.</>
                  : bill ? <>Entra na fatura que vence em <strong className="text-ink">{formatDate(bill.due_on)}</strong>.{date > '' && bill.buys_until < today && ` Ela já ${bill.status === 'paid' ? 'foi paga' : 'fechou'}: salvar muda o valor dela.`}</>
                    : 'Entra na fatura daquele período, que será criada ao salvar.'}
              </p>
            )}
            {picked?.kind === 'credit' && (
              <div className="grid grid-cols-1 gap-4 pt-4">
                <Labeled label="Parcelas">
                  <select className="field" value={times} onChange={(e) => setTimes(Number(e.target.value))}>
                    <option value={1}>À vista</option>
                    {Array.from({ length: 47 }, (_, i) => i + 2).map((n) => <option key={n} value={n}>{n}x{cents >= n ? ` de ${formatBRL(installmentCents(cents, n, 2))}` : ''}</option>)}
                  </select>
                </Labeled>
                {count > 1 && (settled > 0 || (!!date && (bill ? bill.buys_until < today : date < today))) && (
                  <Labeled label="Parcelas que já foram pagas" hint="não entram nas faturas">
                    <select className="field" value={Math.min(settled, count - 1)} onChange={(e) => setSettled(Number(e.target.value))}>
                      {Array.from({ length: count }, (_, n) => <option key={n} value={n}>{n || 'Nenhuma'}</option>)}
                    </select>
                  </Labeled>
                )}
              </div>
            )}
          </div>
        )}
        <Chips label="Categoria" options={choices(categories, expense?.category_id)} value={category} onChange={setCategory} icon={(c) => <CategoryIcon name={c.icon} size={17} />} />
        <div>
          <Labeled label="Data" error={errors.date}>
            <input type="date" className="field" value={date} min="2000-01-01" max={today} onChange={(e) => setDate(e.target.value)} />
          </Labeled>
          {closedMonth && <p className="pt-1.5 pl-1 text-[15px] text-muted">Entra no total de {monthLabel(month)}, um mês já fechado.</p>}
        </div>
        {expense?.import_id && <p className="px-1 text-[15px] text-muted">Veio da importação de uma fatura.</p>}
        <ErrorText>{errors.save}</ErrorText>
        <button className="btn btn-primary h-14">{expense ? 'Salvar alterações' : 'Salvar despesa'}</button>
        {expense && <button type="button" className="btn -mt-2 text-danger" onClick={() => setDeleting(true)}><Trash2 size={18} aria-hidden /> Excluir gasto</button>}
      </form>
      {deleting && expense && (
        <Confirm title="Excluir este gasto?" action="Excluir" onClose={() => setDeleting(false)}
          text={<p><strong className="text-ink">{expense.description}</strong>, {formatBRL(expense.amount_cents)}, {formatDate(expense.spent_on)}. Ele sai do total de todos os integrantes e não pode ser recuperado.</p>}
          onConfirm={async () => { await removeRow('expenses', expense.id); notify('Gasto excluído'); onClose() }} />
      )}
    </Dialog>
  )
}

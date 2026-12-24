import { Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { byMonth, changes, formatBRL, formatDate, monthLabel, monthOf, sumCents, validateExpense, type Expense, type Income } from '../lib/logic.ts'
import { addRow, notify, removeRow, updateRow, type State, type User } from '../lib/store.ts'
import { Confirm, Dialog, Empty, ErrorText, memberColor, memberName, MonthHeader, Page } from './common.tsx'
import { AmountField, Labeled } from './fields.tsx'

export function IncomePage({ s, user, incomes, expenses, today, onEdit }: {
  s: State; user: User; incomes: Income[]; expenses: Expense[]; today: string; onEdit?: (i: Income) => void
}) {
  const month = monthOf(today)
  const received = sumCents(incomes.filter((i) => monthOf(i.received_on) === month))
  const balance = received - sumCents(expenses.filter((e) => monthOf(e.spent_on) === month))
  return (
    <Page title="Entrada">
      <section className="card px-5 py-5">
        <h2 className="text-[13px] font-semibold text-muted">ENTRADAS DE {monthLabel(month).toUpperCase()}</h2>
        <p data-testid="income-total" className="money mt-1 text-[2.5rem] leading-tight font-bold tracking-tight text-good">{s.dataReady ? formatBRL(received) : '…'}</p>
        <p className="mt-3 flex justify-between gap-3 border-t border-line pt-3">
          <span className="text-muted">Entradas menos gastos</span>
          <span data-testid="balance" className={`money font-semibold ${balance < 0 ? 'text-danger' : ''}`}>{formatBRL(balance)}</span>
        </p>
      </section>
      {byMonth(incomes, (i) => i.received_on).map(([m, list]) => (
        <section key={m} className="mt-6">
          <MonthHeader month={m} today={today} total={sumCents(list)} />
          <ul className="card overflow-hidden">
            {list.map((i) => {
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium break-words">{i.description}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[15px] text-muted">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: memberColor(s.members, i.user_id) }} />
                      <span className="truncate">{memberName(s.members, i.user_id)} · {i.pending ? 'Aguardando envio' : formatDate(i.received_on)}</span>
                    </span>
                  </span>
                  <span className="money font-semibold text-good">{formatBRL(i.amount_cents)}</span>
                </>
              )
              const cls = 'flex w-full items-center gap-3 px-4 py-3 text-left'
              return (
                <li key={i.id} className="border-b border-line last:border-0">
                  {onEdit && i.user_id === user.id
                    ? <button className={`${cls} active:bg-sunken`} onClick={() => onEdit(i)} aria-label={`Editar ${i.description}, ${formatBRL(i.amount_cents)}`}>{body}</button>
                    : <div className={cls}>{body}</div>}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {!incomes.length && s.dataReady && <Empty>Salário, freelas, reembolsos: lance aqui o que entra e compare com os gastos do mês.</Empty>}
    </Page>
  )
}

export function IncomeForm({ income, today, onClose }: { income?: Income; today: string; onClose: () => void }) {
  const [cents, setCents] = useState(income?.amount_cents ?? 0)
  const [description, setDescription] = useState(income?.description ?? '')
  const [date, setDate] = useState(income?.received_on ?? today)
  const [errors, setErrors] = useState<ReturnType<typeof validateExpense> & { save?: string }>({})
  const [deleting, setDeleting] = useState(false)
  const saving = useRef(false)
  const descriptionRef = useRef<HTMLInputElement>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const input = { amount_cents: cents, description: description.trim(), received_on: date }
    const found = validateExpense({ ...input, spent_on: date }, today)
    setErrors(found)
    if (Object.keys(found).length || saving.current) return
    saving.current = true
    try {
      if (income) await updateRow('incomes', income.id, changes(income, input))
      else await addRow('incomes', input)
      notify(`Entrada de ${formatBRL(cents)} salva`)
      onClose()
    } catch { saving.current = false; setErrors({ save: 'Não foi possível salvar neste aparelho. Tente de novo.' }) }
  }
  return (
    <Dialog title={income ? 'Editar entrada' : 'Nova entrada'} onClose={onClose} full>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-5 pt-2">
        <AmountField cents={cents} onChange={setCents} error={errors.amount} onEnter={() => descriptionRef.current?.focus()} />
        <Labeled label="Descrição" error={errors.description}>
          <input ref={descriptionRef} className="field" value={description} maxLength={120} autoComplete="off" placeholder="Ex.: Salário" onChange={(e) => setDescription(e.target.value)} />
        </Labeled>
        <Labeled label="Data" error={errors.date}><input type="date" className="field" value={date} min="2000-01-01" max={today} onChange={(e) => setDate(e.target.value)} /></Labeled>
        <ErrorText>{errors.save}</ErrorText>
        <button className="btn btn-primary h-14">{income ? 'Salvar alterações' : 'Salvar entrada'}</button>
        {income && <button type="button" className="btn -mt-2 text-danger" onClick={() => setDeleting(true)}><Trash2 size={18} aria-hidden /> Excluir entrada</button>}
      </form>
      {deleting && income && <Confirm title="Excluir esta entrada?" action="Excluir" onClose={() => setDeleting(false)}
        text={`${income.description}, ${formatBRL(income.amount_cents)}. Não pode ser recuperada.`}
        onConfirm={async () => { await removeRow('incomes', income.id); notify('Entrada excluída'); onClose() }} />}
    </Dialog>
  )
}

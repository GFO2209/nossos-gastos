// Confirmação de pagamento, única para dívidas, gastos fixos, assinaturas e faturas, e o histórico deles.
import { History as HistoryIcon, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { changes, daysBetween, formatBRL, formatDate, formatMoment, type Expense, type Payment, type Settlement } from '../lib/logic.ts'
import type { Due } from '../lib/plan.ts'
import { likeness } from '../lib/statement.ts'
import { addRow, changeLog, notify, removeRow, updateRow, type LoggedChange, type State, type User } from '../lib/store.ts'
import { Confirm, Dialog, Empty, ErrorText, memberName } from './common.tsx'
import { AmountField, Labeled, MoneyInput } from './fields.tsx'

export interface PayTarget {
  source: Due['source']
  id: string
  occurrence?: string
  due?: string
  name: string
  category: string
  expected: number
  rest?: number // dívida e fatura: quanto falta no total
  card_id?: string | null
  responsible?: string | null
  payment?: Settlement // editar um pagamento já feito
}
export const dueTarget = (d: Due, rest?: number): PayTarget =>
  ({ source: d.source, id: d.id, occurrence: d.occurrence, due: d.due, name: d.name, category: d.category, expected: d.amount, rest, card_id: d.card_id, responsible: d.responsible })

export function PayDialog({ s, user, target: t, expenses, payments, today, onClose }: {
  s: State; user: User; target: PayTarget; expenses: Expense[]; payments: Settlement[]; today: string; onClose: () => void
}) {
  const old = t.payment
  const members = s.members.filter((m) => m.active || m.id === old?.payer_id)
  const methods = s.cards.filter((c) => (!c.archived || c.id === old?.card_id) && (t.source !== 'bill' || c.kind !== 'credit'))
  const linked = new Set(payments.map((p) => p.expense_id))
  // o gasto pode já ter sido lançado à mão: ligar em vez de lançar outra vez
  const nearby = t.source === 'bill' || old ? [] : expenses.filter((e) => !linked.has(e.id) && !e.pending && (e.installments ?? 1) === 1
    && Math.abs(daysBetween(e.spent_on, t.due ?? today)) <= 20 && (e.amount_cents === t.expected || likeness(e.description, t.name) >= 0.5)).slice(0, 8)
  const already = nearby.find((e) => e.amount_cents === t.expected && likeness(e.description, t.name) >= 0.5)

  const [cents, setCents] = useState(old?.amount_cents ?? t.expected)
  const [discount, setDiscount] = useState(old?.discount_cents ?? 0)
  const [date, setDate] = useState(old?.paid_on ?? today)
  const [method, setMethod] = useState(old ? old.card_id ?? '' : methods.some((c) => c.id === t.card_id) ? t.card_id! : '')
  const [payer, setPayer] = useState(old ? old.payer_id ?? '' : members.some((m) => m.id === t.responsible) ? t.responsible! : user.id)
  const [note, setNote] = useState(old?.note ?? '')
  const [entry, setEntry] = useState(already ? already.id : t.source === 'debt' ? 'none' : 'new')
  const [repeat, setRepeat] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [errors, setErrors] = useState<{ amount?: string; date?: string; repeat?: boolean; save?: string }>({})
  const saving = useRef(false)
  const credit = methods.find((c) => c.id === method)?.kind === 'credit'
  const covered = cents + discount

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const same = t.source === 'debt' && !old && payments.some((p) => p.debt_id === t.id && p.amount_cents === cents && p.paid_on === date)
    const found = {
      amount: cents < 1 ? 'Digite o valor pago.' : undefined,
      date: !date || date > today || date < '2000-01-01' ? 'Escolha uma data até hoje.' : undefined,
      repeat: same && !repeat,
    }
    setErrors(found)
    if (found.amount || found.date || found.repeat || saving.current) return
    saving.current = true // vários toques registram um pagamento só
    try {
      const base = { amount_cents: cents, paid_on: date, card_id: method || null, payer_id: payer || null, note: note.trim() }
      if (t.source === 'bill') await addRow('invoice_payments', { invoice_id: t.id, ...base })
      else if (old) await updateRow('payments', old.id, changes({ ...old }, t.source === 'debt' ? { ...base, discount_cents: discount } : base))
      else await addRow('payments', {
        ...base, launch: entry === 'new', expense_id: entry === 'new' || entry === 'none' ? null : entry,
        ...(t.source === 'debt' ? { debt_id: t.id, discount_cents: discount, repeat_ok: repeat } : t.source === 'fixed' ? { occurrence_id: t.occurrence, due_on: t.due } : { subscription_id: t.id, due_on: t.due }),
      })
      const left = t.rest === undefined ? 0 : t.rest - covered
      notify(!navigator.onLine ? 'Salvo. Será enviado quando a internet voltar' : old ? 'Pagamento atualizado'
        : t.source === 'bill' ? (left > 0 ? 'Pagamento parcial registrado' : 'Fatura paga') : t.source === 'debt' && left <= 0 ? 'Dívida quitada' : 'Pagamento registrado')
      onClose()
    } catch { saving.current = false; setErrors({ save: 'Não foi possível salvar neste aparelho. Tente de novo.' }) }
  }
  const hint = old || cents < 1 ? '' : t.rest !== undefined
    ? covered < t.rest ? `${t.source === 'bill' ? 'Pagamento parcial: ficam' : 'Depois deste pagamento ficam'} faltando ${formatBRL(t.rest - covered)}.`
      : covered > t.rest ? `${formatBRL(covered - t.rest)} a mais que ${t.source === 'bill' ? 'o valor da fatura' : 'o saldo da dívida'}.` : t.source === 'bill' ? 'Quita a fatura.' : 'Quita a dívida.'
    : cents !== t.expected ? `O previsto era ${formatBRL(t.expected)}.` : ''
  return (
    <Dialog title={old ? 'Editar pagamento' : 'Registrar pagamento'} onClose={onClose} full={t.source !== 'bill'}>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 pt-1">
        <div className="text-center">
          <p className="font-semibold break-words">{t.name}</p>
          <p className="text-[15px] text-muted">{t.category}{t.due && `, vence em ${formatDate(t.due)}`}</p>
          <p className="text-[15px] text-muted">Previsto <span className="money">{formatBRL(t.expected)}</span></p>
        </div>
        <AmountField cents={cents} onChange={setCents} error={errors.amount} />
        <p role="status" className="text-center text-[15px] text-muted">{hint}</p>
        {t.source === 'debt' && t.rest !== undefined && !old && t.rest !== cents && (
          <button type="button" className="btn btn-soft -mt-2" onClick={() => { setCents(t.rest!); setDiscount(0) }}>Quitar tudo: {formatBRL(t.rest)}</button>
        )}
        <Labeled label="Data do pagamento" error={errors.date}><input type="date" className="field" value={date} min="2000-01-01" max={today} onChange={(e) => setDate(e.target.value)} /></Labeled>
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="Pago com"><select className="field" value={method} onChange={(e) => setMethod(e.target.value)}><option value="">Não informar</option>{methods.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Labeled>
          <Labeled label="Quem pagou"><select className="field" value={payer} onChange={(e) => setPayer(e.target.value)}>{!payer && <option value="">Não informado</option>}{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Labeled>
        </div>
        {t.source === 'debt' && <Labeled label="Desconto obtido" hint="opcional"><MoneyInput cents={discount} placeholder="R$ 0,00" onChange={setDiscount} /></Labeled>}
        <Labeled label="Observação" hint="opcional"><input className="field" value={note} maxLength={300} autoComplete="off" onChange={(e) => setNote(e.target.value)} /></Labeled>
        {t.source === 'bill' ? <p className="px-1 text-[15px] text-muted">Não conta como um novo gasto: as compras já foram lançadas.</p>
          : !old && (
            <div>
              <Labeled label="Em Gastos do mês">
                <select className="field" value={entry} onChange={(e) => setEntry(e.target.value)}>
                  <option value="new">Lançar este pagamento</option>
                  {nearby.map((e) => <option key={e.id} value={e.id}>Já lançado: {e.description}, {formatBRL(e.amount_cents)}, {formatDate(e.spent_on)}</option>)}
                  <option value="none">Não lançar</option>
                </select>
              </Labeled>
              <p className="pt-1.5 pl-1 text-[15px] text-muted">
                {entry === 'new' ? (credit ? 'Entra nos gastos e na fatura desse cartão.' : 'Cria um gasto ligado a este pagamento.')
                  : entry === 'none' ? (t.source === 'debt' ? 'Fica só no histórico da dívida. O saldo do mês desconta este valor.' : 'Fica só no histórico de pagamentos.')
                    : 'Liga ao gasto que já existe, sem lançar outro.'}
              </p>
            </div>
          )}
        {errors.repeat && (
          <label role="alert" className="flex items-start gap-3 rounded-2xl bg-warn-bg px-4 py-3 text-[15px] text-warn-ink">
            <input type="checkbox" className="mt-1 size-5 shrink-0" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
            Já existe um pagamento de {formatBRL(cents)} em {formatDate(date)}. Marque se este é outro pagamento.
          </label>
        )}
        <ErrorText>{errors.save}</ErrorText>
        <button className="btn btn-primary h-14">{old ? 'Salvar alterações' : t.source === 'bill' ? 'Salvar pagamento' : 'Confirmar pagamento'}</button>
        {old && <button type="button" className="btn -mt-1 text-danger" onClick={() => setUndoing(true)}><Undo2 size={18} aria-hidden /> Estornar pagamento</button>}
      </form>
      {undoing && old && <Confirm title="Estornar este pagamento?" action="Estornar" onClose={() => setUndoing(false)}
        text={<p>{formatBRL(old.amount_cents)}, {formatDate(old.paid_on)}. O compromisso volta a ficar em aberto{old.launch && ' e o gasto lançado junto sai do mês'}. O estorno fica no histórico.</p>}
        onConfirm={async () => { await removeRow('payments', old.id); notify('Pagamento estornado'); onClose() }} />}
    </Dialog>
  )
}

/** Inclui os estornados, riscados: nada some do histórico. */
export function PaymentList({ s, list, onEdit }: { s: State; list: Settlement[]; onEdit?: (p: Settlement) => void }) {
  if (!list.length) return <Empty>Nenhum pagamento registrado ainda.</Empty>
  return (
    <ul className="card overflow-hidden" aria-label="Histórico de pagamentos">
      {[...list].sort((a, b) => b.paid_on.localeCompare(a.paid_on) || b.created_at.localeCompare(a.created_at)).map((p) => {
        const undone = !!p.deleted_at
        const who = p.payer_id ?? p.user_id
        const body = (
          <>
            <span className="flex items-baseline justify-between gap-3">
              <span className={`money font-semibold ${undone ? 'text-muted line-through' : ''}`}>{formatBRL(p.amount_cents)}</span>
              <span className="shrink-0 text-[15px] text-muted tabular-nums">{p.pending ? 'Aguardando envio' : formatDate(p.paid_on)}</span>
            </span>
            <span className="block text-[15px] break-words text-muted">
              {[undone && 'Estornado', `Pago por ${memberName(s.members, who)}`, s.cards.find((c) => c.id === p.card_id)?.name, p.due_on && `vencimento ${formatDate(p.due_on)}`].filter(Boolean).join(' · ')}
            </span>
            {p.user_id !== who && <span className="block text-[15px] text-muted">Registrado por {memberName(s.members, p.user_id)}</span>}
            {p.discount_cents > 0 && <span className="block text-[15px] text-good">Desconto de {formatBRL(p.discount_cents)}</span>}
            {p.note && <span className="block text-[15px] break-words">{p.note}</span>}
          </>
        )
        return (
          <li key={p.id} className="border-b border-line last:border-0">
            {onEdit && !undone ? <button className="block w-full px-4 py-3 text-left active:bg-sunken" aria-label={`Editar pagamento de ${formatBRL(p.amount_cents)}`} onClick={() => onEdit(p)}>{body}</button> : <div className="px-4 py-3">{body}</div>}
          </li>
        )
      })}
    </ul>
  )
}
/** Tudo que já foi pago para uma origem, com os estornos. */
export const allPayments = (s: State, live: Settlement[], mine: (p: Settlement) => boolean) =>
  [...live.filter(mine), ...[...s.rows.payments.values()].filter((p) => p.deleted_at && mine(p))]

// ---------------------------------------------------------------- Alterações

const FIELDS: Record<string, string> = {
  amount_cents: 'Valor', negotiated_cents: 'Valor da negociação', down_payment_cents: 'Entrada', down_payment_on: 'Data da entrada', installment_cents: 'Valor da parcela',
  installments: 'Parcelas', first_due_on: 'Primeiro vencimento', prior_paid_cents: 'Já pago antes', responsible_id: 'Responsável', payer_id: 'Quem pagou', card_id: 'Forma de pagamento',
  paid_on: 'Data do pagamento', discount_cents: 'Desconto', note: 'Observação', notes: 'Observações', description: 'Descrição', name: 'Nome', bank: 'Credor', terms: 'Acordo', negotiated: 'Negociada',
  category: 'Categoria', every: 'Intervalo', unit: 'Unidade', starts_on: 'Início', ends_on: 'Fim', active: 'Ativo', canceled: 'Cancelado', invoice_id: 'Fatura',
}
export function ChangesButton({ s, ids }: { s: State; ids: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="btn w-full text-accent" onClick={() => setOpen(true)}><HistoryIcon size={18} aria-hidden /> Alterações</button>
      {open && <ChangesDialog s={s} ids={ids} onClose={() => setOpen(false)} />}
    </>
  )
}
function ChangesDialog({ s, ids, onClose }: { s: State; ids: string[]; onClose: () => void }) {
  const [list, setList] = useState<LoggedChange[] | null>(null)
  const [error, setError] = useState<string>()
  const key = ids.join()
  useEffect(() => { changeLog(key.split(',')).then((r) => (r.error !== undefined ? setError(r.error) : setList(r.data))) }, [key])
  const show = (k: string, v: unknown): string => v === null || v === '' ? 'vazio' : typeof v === 'boolean' ? (v ? 'sim' : 'não')
    : k.endsWith('_cents') ? formatBRL(v as number) : k.endsWith('_on') ? formatDate(v as string)
      : k === 'responsible_id' || k === 'payer_id' ? memberName(s.members, v as string) : k === 'card_id' ? s.cards.find((c) => c.id === v)?.name ?? 'outra'
        : k === 'unit' ? (v === 'day' ? 'dias' : 'meses') : String(v)
  return (
    <Dialog title="Alterações" onClose={onClose}>
      <ErrorText>{error}</ErrorText>
      {list && (list.length ? (
        <ul className="card mt-2 overflow-hidden" aria-label="Alterações">
          {list.map((h) => (
            <li key={h.id} className="border-b border-line px-4 py-3 last:border-0">
              <p className="text-[15px] text-muted">{memberName(s.members, h.user_id ?? '')}, {formatMoment(h.changed_at)}{h.entity === 'payments' && ', em um pagamento'}</p>
              {'deleted_at' in h.after && <p className="font-semibold">{h.entity === 'payments' ? 'Estornou o pagamento' : 'Excluiu'}</p>}
              {Object.keys(h.after).filter((k) => FIELDS[k] && k !== 'invoice_id').map((k) => <p key={k} className="break-words">{FIELDS[k]}: {show(k, h.before[k])} → <strong className="font-semibold">{show(k, h.after[k])}</strong></p>)}
            </li>
          ))}
        </ul>
      ) : <Empty>Nenhuma alteração desde o cadastro.</Empty>)}
    </Dialog>
  )
}

export const billPaymentLabel = (p: Payment) => (p.kind === 'credit' ? 'Crédito na fatura' : 'Pagamento')

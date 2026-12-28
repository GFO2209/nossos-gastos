import { Check, Pencil, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { changes, formatBRL, formatDate, MAX_CENTS, type Debt, type Settlement, type Unit } from '../lib/logic.ts'
import { debtState, debtValue, repeatLabel, REPEATS, type DebtState, type DebtStatus } from '../lib/plan.ts'
import { addRow, notify, removeRow, updateRow, type State, type User } from '../lib/store.ts'
import { Confirm, Dialog, Empty, ErrorText, memberName, Page, Progress } from './common.tsx'
import { AmountField, Labeled, MoneyInput, Segmented } from './fields.tsx'
import { allPayments, ChangesButton, PaymentList, type PayTarget } from './Pay.tsx'

const BANKS = ['Banco do Brasil', 'Banco do Nordeste', 'Banco Inter', 'Banco PAN', 'BMG', 'Bradesco', 'BTG Pactual', 'C6 Bank', 'Caixa', 'Itaú', 'Mercado Pago', 'Neon', 'Nubank', 'PagBank', 'PicPay', 'Safra', 'Santander', 'Sicoob', 'Sicredi', 'Will Bank', 'XP']

export const DEBT_STATUS: Record<DebtStatus, { label: string; cls: string }> = {
  new: { label: 'Não iniciada', cls: 'text-muted' }, ongoing: { label: 'Em andamento', cls: 'text-accent' },
  pending: { label: 'Parcela pendente', cls: 'text-soon' }, late: { label: 'Atrasada', cls: 'text-danger' }, settled: { label: 'Quitada', cls: 'text-good' },
}
export const percentText = (p: DebtState) => `${p.percent.toLocaleString('pt-BR')}%`

export const debtTarget = (d: Debt, p: DebtState): PayTarget => ({
  source: 'debt', id: d.id, name: d.description, category: p.next ? (p.next.number ? `Parcela ${p.next.number} de ${p.count}` : 'Entrada') : 'Dívida',
  due: p.next?.due ?? undefined, expected: p.next?.missing ?? p.rest, rest: p.rest, responsible: d.responsible_id,
})

export function DebtsPage({ s, debts, payments, today, onOpen }: { s: State; debts: Debt[]; payments: Settlement[]; today: string; onOpen: (id: string) => void }) {
  const all = debts.map((d) => ({ d, p: debtState(d, payments, today) }))
  const owed = (list: typeof all) => list.reduce((t, x) => t + x.p.rest, 0)
  const section = (title: string, list: typeof all, id: string) => (
    <section className="mt-6" data-testid={id}>
      <header className="flex items-baseline justify-between gap-3 px-4 pb-2">
        <h2 className="text-xl font-bold tracking-tight">{title}</h2>
        {id !== 'settled' && <span className="money text-muted">{formatBRL(owed(list))}</span>}
      </header>
      {list.length ? (
        <ul className="card overflow-hidden">
          {list.map(({ d, p }) => (
            <li key={d.id} className="border-b border-line last:border-0">
              <button className="flex min-h-14 w-full items-start gap-3 px-4 py-3 text-left active:bg-sunken" aria-label={`Abrir ${d.description}, ${formatBRL(p.value)}, ${DEBT_STATUS[p.status].label}`} onClick={() => onOpen(d.id)}>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">{d.description}</span>
                  {(d.pending || d.bank || (d.negotiated && d.terms)) && <span className="mt-0.5 block text-[15px] break-words text-muted">{d.pending ? 'Aguardando envio' : [d.bank, d.negotiated && d.terms].filter(Boolean).join(' · ')}</span>}
                  {d.negotiated && !d.negotiated_cents && <span className="mt-0.5 block text-[15px] text-accent">Falta informar o valor da negociação</span>}
                  {(d.negotiated || p.paid > 0) && (
                    <>
                      {p.count > 0 && <span className="mt-1 block text-[15px]">{p.done} de {p.count} {p.count === 1 ? 'parcela paga' : 'parcelas pagas'}</span>}
                      <Progress className="mt-1.5" percent={p.percent} label={`Quitado de ${d.description}`} />
                      <span className="mt-1 flex justify-between gap-3 text-[15px] text-muted"><span>{p.rest ? `Falta ${formatBRL(p.rest)}` : 'Nada a pagar'}</span><span className="tabular-nums">{percentText(p)}</span></span>
                    </>
                  )}
                </span>
                <span className="shrink-0 text-right">
                  <span className="money block font-semibold">{formatBRL(p.value)}</span>
                  {d.amount_cents && p.value !== d.amount_cents ? <span className="money block text-[15px] text-muted">era {formatBRL(d.amount_cents)}</span> : null}
                  <span className={`block text-[15px] ${DEBT_STATUS[p.status].cls}`}>{DEBT_STATUS[p.status].label}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : <Empty>{s.dataReady ? `Nenhuma dívida ${id === 'open' ? 'sem negociação' : 'negociada'}.` : 'Carregando…'}</Empty>}
    </section>
  )
  const sorted = [...all].sort((a, b) => b.p.rest - a.p.rest)
  const open = sorted.filter((x) => x.p.rest > 0)
  const settled = sorted.filter((x) => !x.p.rest)
  const paid = all.filter((x) => x.d.negotiated).reduce((t, x) => t + x.p.paid, 0)
  return (
    <Page title="Dívidas">
      <section className="hero px-5 py-5">
        <h2 className="text-[13px] font-semibold text-muted">TOTAL EM DÍVIDAS</h2>
        <p data-testid="debt-total" className="money mt-1 text-[2.5rem] leading-tight font-bold tracking-tight">{s.dataReady ? formatBRL(owed(all)) : '…'}</p>
        <p className="text-[15px] text-muted">O que ainda falta pagar</p>
        {paid > 0 && <p className="mt-2 text-[15px]">Já pago em renegociações: <strong className="money font-semibold">{formatBRL(paid)}</strong></p>}
      </section>
      {section('Não negociadas', open.filter((x) => !x.d.negotiated), 'open')}
      {section('Negociadas', open.filter((x) => x.d.negotiated), 'negotiated')}
      {settled.length > 0 && section('Quitadas', settled, 'settled')}
    </Page>
  )
}

const Info = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 border-b border-line px-4 py-2.5 last:border-0"><dt className="text-muted">{label}</dt><dd className="max-w-[70%] text-right break-words tabular-nums">{children}</dd></div>
)

export function DebtDialog({ s, debt: d, payments, today, onPay, onEdit, onEditPayment, onClose }: {
  s: State; debt: Debt; payments: Settlement[]; today: string; onPay?: (t: PayTarget) => void; onEdit?: () => void; onEditPayment?: (p: Settlement) => void; onClose: () => void
}) {
  const p = debtState(d, payments, today)
  const history = allPayments(s, payments, (x) => x.debt_id === d.id)
  return (
    <Dialog title={d.description} onClose={onClose} full>
      <p className={`font-medium ${DEBT_STATUS[p.status].cls}`} data-testid="debt-status">{DEBT_STATUS[p.status].label}</p>
      <p className="text-[15px] text-muted">Falta pagar</p>
      <p data-testid="debt-rest" className="money text-[2.5rem] leading-tight font-bold tracking-tight">{formatBRL(p.rest)}</p>
      <Progress className="mt-2" percent={p.percent} label="Quitado" />
      <p className="flex justify-between gap-3 pt-1.5 pb-4 text-[15px] text-muted"><span>Já pago <span className="money text-ink" data-testid="debt-paid">{formatBRL(p.paid)}</span></span><span className="font-semibold text-ink tabular-nums" data-testid="debt-percent">{percentText(p)}</span></p>
      {onPay && p.rest > 0 && <button className="btn btn-primary mb-4 h-14 w-full" onClick={() => onPay(debtTarget(d, p))}>Registrar pagamento</button>}
      <dl className="card overflow-hidden">
        {d.bank && <Info label="Credor">{d.bank}</Info>}
        <Info label="Valor original">{d.amount_cents ? formatBRL(d.amount_cents) : 'Não informado'}</Info>
        {d.negotiated && <Info label="Valor negociado">{d.negotiated_cents ? formatBRL(d.negotiated_cents) : 'Não informado'}</Info>}
        {d.negotiated && d.down_payment_cents > 0 && <Info label="Entrada">{formatBRL(d.down_payment_cents)}{d.down_payment_on && <span className="block text-[15px] text-muted">{formatDate(d.down_payment_on)}</span>}</Info>}
        {p.count > 0 && <Info label="Parcelas">{p.count}x de {formatBRL(p.parcels.find((x) => x.number)!.amount)}<span className="block text-[15px] text-muted">{p.done} de {p.count} {p.count === 1 ? 'paga' : 'pagas'}</span></Info>}
        {d.negotiated && p.count > 1 && <Info label="Frequência">{repeatLabel(d.every ?? 1, d.unit ?? 'month')}</Info>}
        {p.next && <Info label="Próximo vencimento">{p.next.due ? formatDate(p.next.due) : 'Não informado'}{p.next.due && <span className="block text-[15px] text-muted">{formatBRL(p.next.missing)}</span>}</Info>}
        {p.discount > 0 && <Info label="Descontos">{formatBRL(p.discount)}</Info>}
        {d.prior_paid_cents > 0 && <Info label="Pago antes de usar o app">{formatBRL(d.prior_paid_cents)}</Info>}
        <Info label="Responsável">{d.responsible_id ? memberName(s.members, d.responsible_id) : 'Não definido'}</Info>
        <Info label="Registrada por">{memberName(s.members, d.user_id)}</Info>
        {d.negotiated && d.terms && <Info label="Acordo">{d.terms}</Info>}
      </dl>
      <section className="mt-6">
        <h3 className="px-4 pb-2 text-lg font-bold tracking-tight">Pagamentos</h3>
        <PaymentList s={s} list={history} onEdit={onEditPayment} />
      </section>
      {p.count > 1 && (
        <details className="fold mt-5">
          <summary><span className="flex-1 text-lg">Parcelas</span></summary>
          <ul className="card overflow-hidden" aria-label="Parcelas">
            {p.parcels.map((x) => (
              <li key={x.number} className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 last:border-0">
                <span>{x.number ? `Parcela ${x.number}` : 'Entrada'}{x.due && <span className={`block text-[15px] ${x.missing && x.due < today ? 'text-danger' : 'text-muted'}`}>{formatDate(x.due)}</span>}</span>
                <span className="text-right"><span className="money block">{formatBRL(x.amount)}</span>{!x.missing ? <span className="flex items-center justify-end gap-1 text-[15px] text-good"><Check size={15} aria-hidden /> Paga</span> : x.missing < x.amount && <span className="money block text-[15px] text-muted">falta {formatBRL(x.missing)}</span>}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="grid gap-1 pt-4">
        {onEdit && <button className="btn btn-soft" onClick={onEdit}><Pencil size={17} aria-hidden /> Editar dívida</button>}
        <ChangesButton s={s} ids={[d.id, ...history.map((x) => x.id)]} />
      </div>
    </Dialog>
  )
}

const CountInput = ({ value, max, zero, placeholder, onChange }: { value: number; max: number; zero?: boolean; placeholder?: string; onChange: (n: number) => void }) => (
  <input className="field" inputMode="numeric" autoComplete="off" placeholder={placeholder} value={value || (zero ? '0' : '')}
    onChange={(e) => onChange(Math.min(max, Number(e.target.value.replace(/\D/g, '').slice(0, 4))))} />
)
/** Intervalos prontos ou personalizado; usado também nos gastos fixos. */
export function RepeatField({ every, unit, onChange }: { every: number; unit: Unit; onChange: (every: number, unit: Unit) => void }) {
  const known = REPEATS.find((r) => r.every === every && r.unit === unit)
  const [custom, setCustom] = useState(!known)
  return (
    <>
      <Labeled label="Frequência">
        <select className="field" value={custom ? 'custom' : known?.id} onChange={(e) => {
          const r = REPEATS.find((x) => x.id === e.target.value)
          setCustom(!r)
          if (r) onChange(r.every, r.unit)
        }}>{REPEATS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}<option value="custom">Personalizada…</option></select>
      </Labeled>
      {custom && (
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="A cada"><CountInput value={every} max={366} onChange={(n) => onChange(n, unit)} /></Labeled>
          <Labeled label="Unidade"><select className="field" value={unit} onChange={(e) => onChange(every, e.target.value as Unit)}><option value="day">dias</option><option value="month">meses</option></select></Labeled>
        </div>
      )}
    </>
  )
}
export const MemberSelect = ({ s, value, onChange }: { s: State; value: string; onChange: (id: string) => void }) => (
  <select className="field" value={value} onChange={(e) => onChange(e.target.value)}><option value="">Não definido</option>{s.members.filter((m) => m.active || m.id === value).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
)

export function DebtForm({ s, user, debt, onClose }: { s: State; user: User; debt?: Debt; onClose: () => void }) {
  const [v, setV] = useState({
    amount_cents: debt?.amount_cents ?? 0, description: debt?.description ?? '', negotiated: debt?.negotiated ?? false, terms: debt?.terms ?? '', bank: debt?.bank ?? '',
    negotiated_cents: debt?.negotiated_cents ?? 0, installments: debt?.installments ?? 0, installment_cents: debt?.installment_cents ?? 0,
    down_payment_cents: debt?.down_payment_cents ?? 0, down_payment_on: debt?.down_payment_on ?? '', first_due_on: debt?.first_due_on ?? '',
    every: debt?.every ?? 1, unit: debt?.unit ?? 'month' as Unit, prior_paid_cents: debt?.prior_paid_cents ?? 0, responsible_id: debt ? debt.responsible_id ?? '' : user.id,
  })
  const put = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }))
  const [errors, setErrors] = useState<{ amount?: string; description?: string; deal?: string; entry?: string; prior?: string; every?: string; save?: string }>({})
  const [deleting, setDeleting] = useState(false)
  const saving = useRef(false)
  const descriptionRef = useRef<HTMLInputElement>(null)
  const input = {
    ...v, description: v.description.trim(), terms: v.terms.trim(), bank: v.bank.trim(),
    amount_cents: v.amount_cents || null, negotiated_cents: v.negotiated_cents || null, installments: v.installments || null, installment_cents: v.installment_cents || null,
    down_payment_on: v.down_payment_on || null, first_due_on: v.first_due_on || null, responsible_id: v.responsible_id || null,
  }
  const draft = { ...input, id: '' } as unknown as Debt
  const value = debtValue(draft)
  const plan = debtState({ ...draft, prior_paid_cents: 0 }, [], '2000-01-01').parcels
  // atalho: quantas parcelas o valor já pago cobre
  let left = v.prior_paid_cents
  const covered = plan.filter((p) => { left -= p.amount; return left >= 0 }).filter((p) => p.number).length
  const first = plan.find((p) => p.number)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const found = {
      amount: v.amount_cents > MAX_CENTS || (!v.amount_cents && !(v.negotiated && v.negotiated_cents)) ? 'Digite o valor.' : undefined,
      description: input.description ? undefined : 'Escreva uma descrição.',
      deal: v.negotiated && v.negotiated_cents > 0 && v.negotiated_cents < v.installments ? 'Valor baixo demais para tantas parcelas.' : undefined,
      entry: v.negotiated && v.down_payment_cents > value ? 'A entrada é maior que o valor da dívida.' : undefined,
      prior: v.prior_paid_cents > value ? 'É maior que o valor da dívida.' : undefined,
      every: v.every < 1 ? 'Informe o intervalo.' : undefined,
    }
    setErrors(found)
    if (Object.values(found).some(Boolean) || saving.current) return
    saving.current = true
    try {
      if (debt) await updateRow('debts', debt.id, changes({ ...debt }, input))
      else await addRow('debts', input)
      notify('Dívida salva')
      onClose()
    } catch { saving.current = false; setErrors({ save: 'Não foi possível salvar neste aparelho. Tente de novo.' }) }
  }
  return (
    <Dialog title={debt ? 'Editar dívida' : 'Nova dívida'} onClose={onClose} full>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-5 pt-2">
        <AmountField label={v.negotiated ? 'Valor original' : 'Valor'} cents={v.amount_cents} onChange={(amount_cents) => put({ amount_cents })} error={errors.amount} onEnter={() => descriptionRef.current?.focus()} />
        <Labeled label="Dívida" error={errors.description}>
          <input ref={descriptionRef} className="field" value={v.description} maxLength={120} autoComplete="off" placeholder="Ex.: Empréstimo do banco" onChange={(e) => put({ description: e.target.value })} />
        </Labeled>
        <Labeled label="Credor" hint="opcional">
          <input className="field" list="bancos" value={v.bank} maxLength={40} autoComplete="off" placeholder="Banco, loja ou pessoa" onChange={(e) => put({ bank: e.target.value })} />
        </Labeled>
        <datalist id="bancos">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
        <Labeled label="Responsável"><MemberSelect s={s} value={v.responsible_id} onChange={(responsible_id) => put({ responsible_id })} /></Labeled>
        <Segmented label="Situação" value={v.negotiated ? 'yes' : 'no'} options={[['no', 'Não negociada'], ['yes', 'Negociada']]} onChange={(x) => put({ negotiated: x === 'yes' })} />
        {v.negotiated && (
          <>
            <Labeled label="Valor da negociação" error={errors.deal}><MoneyInput cents={v.negotiated_cents} placeholder="R$ 0,00" onChange={(negotiated_cents) => put({ negotiated_cents })} /></Labeled>
            <div className="grid grid-cols-2 gap-3">
              <Labeled label="Entrada" error={errors.entry}><MoneyInput cents={v.down_payment_cents} placeholder="Sem entrada" onChange={(down_payment_cents) => put({ down_payment_cents })} /></Labeled>
              <Labeled label="Data da entrada"><input type="date" className="field px-3" value={v.down_payment_on} disabled={!v.down_payment_cents} onChange={(e) => put({ down_payment_on: e.target.value })} /></Labeled>
              <Labeled label="Parcelas"><CountInput value={v.installments} max={600} placeholder="Ex.: 12" onChange={(installments) => put({ installments })} /></Labeled>
              <Labeled label="Valor da parcela"><MoneyInput cents={v.installment_cents} placeholder={first ? formatBRL(first.amount) : 'Automático'} onChange={(installment_cents) => put({ installment_cents })} /></Labeled>
            </div>
            <Labeled label="Primeiro vencimento"><input type="date" className="field" value={v.first_due_on} min="2000-01-01" onChange={(e) => put({ first_due_on: e.target.value })} /></Labeled>
            <RepeatField every={v.every} unit={v.unit} onChange={(every, unit) => put({ every, unit })} />
            <ErrorText>{errors.every}</ErrorText>
          </>
        )}
        <div className="grid grid-cols-2 items-end gap-3">
          {v.negotiated && v.installments > 0 && <Labeled label="Já pagas"><CountInput value={covered} max={v.installments} zero onChange={(n) => put({ prior_paid_cents: n ? plan.filter((p) => p.number <= n).reduce((t, p) => t + p.amount, 0) : 0 })} /></Labeled>}
          <Labeled label="Já pago antes" error={errors.prior}><MoneyInput cents={v.prior_paid_cents} placeholder="R$ 0,00" onChange={(prior_paid_cents) => put({ prior_paid_cents })} /></Labeled>
        </div>
        <p role="status" className="-mt-3 pl-1 text-[15px] text-muted">{v.negotiated && first ? `${covered} de ${v.installments} pagas, ${v.installments}x de ${formatBRL(first.amount)}. ` : ''}Só o que foi pago antes de registrar aqui. Os próximos entram em “Registrar pagamento”.</p>
        {v.negotiated && (
          <Labeled label="Como ficou o acordo" hint="opcional">
            <input className="field" value={v.terms} maxLength={200} autoComplete="off" placeholder="Ex.: todo dia 10, no boleto" onChange={(e) => put({ terms: e.target.value })} />
          </Labeled>
        )}
        <ErrorText>{errors.save}</ErrorText>
        <button className="btn btn-primary h-14">{debt ? 'Salvar alterações' : 'Salvar dívida'}</button>
        {debt && <button type="button" className="btn -mt-2 text-danger" onClick={() => setDeleting(true)}><Trash2 size={18} aria-hidden /> Tirar da lista</button>}
      </form>
      {deleting && debt && <Confirm title="Tirar esta dívida da lista?" action="Tirar" onClose={() => setDeleting(false)}
        text={`${debt.description}, ${formatBRL(debtValue(debt))}. Use se ela foi lançada por engano: a quitada já sai do total sozinha. Ela some para todos e não pode ser recuperada.`}
        onConfirm={async () => { await removeRow('debts', debt.id); notify('Dívida retirada'); onClose() }} />}
    </Dialog>
  )
}

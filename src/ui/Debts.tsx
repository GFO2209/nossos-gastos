import { Minus, Plus, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { changes, debtProgress, formatBRL, installmentCents, validateExpense, type Debt } from '../lib/logic.ts'
import { addRow, notify, removeRow, updateRow, type State } from '../lib/store.ts'
import { Confirm, Dialog, Empty, ErrorText, Page } from './common.tsx'
import { AmountField, Labeled, MoneyInput, Segmented } from './fields.tsx'

const BANKS = ['Banco do Brasil', 'Banco do Nordeste', 'Banco Inter', 'Banco PAN', 'BMG', 'Bradesco', 'BTG Pactual', 'C6 Bank', 'Caixa', 'Itaú', 'Mercado Pago', 'Neon', 'Nubank', 'PagBank', 'PicPay', 'Safra', 'Santander', 'Sicoob', 'Sicredi', 'Will Bank', 'XP']

const owed = (list: Debt[]) => list.reduce((t, d) => t + debtProgress(d).rest, 0)

export function DebtsPage({ s, debts, onEdit }: { s: State; debts: Debt[]; onEdit?: (d: Debt) => void }) {
  const section = (title: string, list: Debt[], id: string) => (
    <section className="mt-6" data-testid={id}>
      <header className="flex items-baseline justify-between gap-3 px-4 pb-2">
        <h2 className="text-xl font-bold tracking-tight">{title}</h2>
        <span className="money text-muted">{formatBRL(owed(list))}</span>
      </header>
      {list.length ? (
        <ul className="card overflow-hidden">
          {list.map((d) => {
            const p = debtProgress(d)
            const body = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">{d.description}</span>
                  {(d.pending || d.bank || (d.negotiated && d.terms)) && <span className="mt-0.5 block text-[15px] break-words text-muted">{d.pending ? 'Aguardando envio' : [d.bank, d.negotiated && d.terms].filter(Boolean).join(' · ')}</span>}
                  {d.negotiated && !d.negotiated_cents && <span className="mt-0.5 block text-[15px] text-accent">{onEdit ? 'Toque para informar o valor da negociação' : 'Valor da negociação não informado'}</span>}
                  {p.count > 0 && (
                    <>
                      <span className="mt-1 block text-[15px]">{p.done} de {p.count} {p.count === 1 ? 'parcela paga' : 'parcelas pagas'}</span>
                      <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-sunken" aria-hidden><span className="block h-full rounded-full bg-good transition-[width] duration-500" style={{ width: `${(p.done / p.count) * 100}%` }} /></span>
                      <span className="mt-1 block text-[15px] text-muted">{p.rest ? `Falta ${formatBRL(p.rest)}` : 'Quitada'}</span>
                    </>
                  )}
                </span>
                <span className="self-start text-right">
                  <span className="money block font-semibold">{formatBRL(p.value)}</span>
                  {p.value !== d.amount_cents && <span className="money block text-[15px] text-muted">era {formatBRL(d.amount_cents)}</span>}
                </span>
              </>
            )
            const cls = 'flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left'
            return (
              <li key={d.id} className="border-b border-line last:border-0">
                {onEdit ? <button className={`${cls} active:bg-sunken`} aria-label={`Editar ${d.description}, ${formatBRL(p.value)}${p.count ? `, ${p.done} de ${p.count} parcelas pagas` : ''}`} onClick={() => onEdit(d)}>{body}</button> : <div className={cls}>{body}</div>}
              </li>
            )
          })}
        </ul>
      ) : <Empty>{s.dataReady ? `Nenhuma dívida ${id === 'open' ? 'sem negociação' : 'negociada'}.` : 'Carregando…'}</Empty>}
    </section>
  )
  const sorted = [...debts].sort((a, b) => debtProgress(b).rest - debtProgress(a).rest)
  return (
    <Page title="Dívidas">
      <section className="card px-5 py-5">
        <h2 className="text-[13px] font-semibold text-muted">TOTAL EM DÍVIDAS</h2>
        <p data-testid="debt-total" className="money mt-1 text-[2.5rem] leading-tight font-bold tracking-tight">{s.dataReady ? formatBRL(owed(debts)) : '…'}</p>
        <p className="text-[15px] text-muted">O que ainda falta pagar</p>
      </section>
      {section('Não negociadas', sorted.filter((d) => !d.negotiated), 'open')}
      {section('Negociadas', sorted.filter((d) => d.negotiated), 'negotiated')}
    </Page>
  )
}

const CountInput = ({ value, max, zero, placeholder, onChange }: { value: number; max: number; zero?: boolean; placeholder?: string; onChange: (n: number) => void }) => (
  <input className="field" inputMode="numeric" autoComplete="off" placeholder={placeholder} value={value || (zero ? '0' : '')}
    onChange={(e) => onChange(Math.min(max, Number(e.target.value.replace(/\D/g, '').slice(0, 4))))} />
)

export function DebtForm({ debt, onClose }: { debt?: Debt; onClose: () => void }) {
  const [cents, setCents] = useState(debt?.amount_cents ?? 0)
  const [description, setDescription] = useState(debt?.description ?? '')
  const [negotiated, setNegotiated] = useState(debt?.negotiated ?? false)
  const [terms, setTerms] = useState(debt?.terms ?? '')
  const [bank, setBank] = useState(debt?.bank ?? '')
  const [deal, setDeal] = useState(debt?.negotiated_cents ?? 0)
  const [count, setCount] = useState(debt?.installments ?? 0)
  const [done, setDone] = useState(debt?.paid_installments ?? 0)
  const paid = Math.min(done, count)
  const [errors, setErrors] = useState<{ amount?: string; description?: string; deal?: string; save?: string }>({})
  const [deleting, setDeleting] = useState(false)
  const saving = useRef(false)
  const descriptionRef = useRef<HTMLInputElement>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const input = { amount_cents: cents, description: description.trim(), negotiated, terms: terms.trim(), bank: bank.trim(),
      negotiated_cents: deal || null, installments: count || null, paid_installments: paid }
    const { amount, description: text } = validateExpense({ ...input, spent_on: '2000-01-01' })
    const low = negotiated && deal > 0 && deal < count ? 'Valor baixo demais para tantas parcelas.' : undefined
    setErrors({ amount, description: text, deal: low })
    if (amount || text || low || saving.current) return
    saving.current = true
    try {
      if (debt) await updateRow('debts', debt.id, changes({ ...debt, bank: debt.bank ?? '', negotiated_cents: debt.negotiated_cents ?? null, installments: debt.installments ?? null, paid_installments: debt.paid_installments ?? 0 }, input))
      else await addRow('debts', input)
      notify('Dívida salva')
      onClose()
    } catch { saving.current = false; setErrors({ save: 'Não foi possível salvar neste aparelho. Tente de novo.' }) }
  }
  return (
    <Dialog title={debt ? 'Editar dívida' : 'Nova dívida'} onClose={onClose} full>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-5 pt-2">
        <AmountField cents={cents} onChange={setCents} error={errors.amount} onEnter={() => descriptionRef.current?.focus()} />
        <Labeled label="Dívida" error={errors.description}>
          <input ref={descriptionRef} className="field" value={description} maxLength={120} autoComplete="off" placeholder="Ex.: Empréstimo do banco" onChange={(e) => setDescription(e.target.value)} />
        </Labeled>
        <Labeled label="Banco" hint="opcional">
          <input className="field" list="bancos" value={bank} maxLength={40} autoComplete="off" placeholder="Ex.: Itaú" onChange={(e) => setBank(e.target.value)} />
        </Labeled>
        <datalist id="bancos">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
        <Segmented label="Situação" value={negotiated ? 'yes' : 'no'} options={[['no', 'Não negociada'], ['yes', 'Negociada']]} onChange={(v) => setNegotiated(v === 'yes')} />
        {negotiated && (
          <>
            <Labeled label="Valor da negociação" error={errors.deal}><MoneyInput cents={deal} placeholder="R$ 0,00" onChange={setDeal} /></Labeled>
            <div className="grid grid-cols-2 gap-3">
              <Labeled label="Parcelas"><CountInput value={count} max={600} placeholder="Ex.: 12" onChange={setCount} /></Labeled>
              <Labeled label="Já pagas"><CountInput value={paid} max={count} zero onChange={setDone} /></Labeled>
            </div>
            {count > 0 && (
              <div className="-mt-2 flex items-center gap-3 pl-1">
                <p role="status" className="min-w-0 flex-1 text-[15px] text-muted">{paid} de {count} pagas{deal >= count && <>, {count}x de {formatBRL(installmentCents(deal, count, 2))}</>}</p>
                <button type="button" className="icon-btn bg-surface text-accent" aria-label="Uma parcela paga a menos" disabled={!paid} onClick={() => setDone(paid - 1)}><Minus size={20} /></button>
                <button type="button" className="icon-btn bg-surface text-accent" aria-label="Mais uma parcela paga" disabled={paid >= count} onClick={() => setDone(paid + 1)}><Plus size={20} /></button>
              </div>
            )}
          <Labeled label="Como ficou o acordo" hint="opcional">
            <input className="field" value={terms} maxLength={200} autoComplete="off" placeholder="Ex.: todo dia 10, no boleto" onChange={(e) => setTerms(e.target.value)} />
          </Labeled>
          </>
        )}
        <ErrorText>{errors.save}</ErrorText>
        <button className="btn btn-primary h-14">{debt ? 'Salvar alterações' : 'Salvar dívida'}</button>
        {debt && <button type="button" className="btn -mt-2 text-danger" onClick={() => setDeleting(true)}><Trash2 size={18} aria-hidden /> Tirar da lista</button>}
      </form>
      {deleting && debt && <Confirm title="Tirar esta dívida da lista?" action="Tirar" onClose={() => setDeleting(false)}
        text={`${debt.description}, ${formatBRL(debt.amount_cents)}. Use quando ela for quitada ou se foi lançada por engano. Ela sai do total para todos e não pode ser recuperada.`}
        onConfirm={async () => { await removeRow('debts', debt.id); notify('Dívida retirada'); onClose() }} />}
    </Dialog>
  )
}

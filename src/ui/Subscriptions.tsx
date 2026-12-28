import { Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { changes, formatBRL, formatDate, MAX_CENTS, nextPayment, perMonth, PERIODS, type Period, type Settlement, type Subscription } from '../lib/logic.ts'
import { addRow, notify, removeRow, updateRow, type State } from '../lib/store.ts'
import { Confirm, Dialog, Empty, ErrorText, Page, PayButton } from './common.tsx'
import { AmountField, Labeled, Segmented } from './fields.tsx'
import { Back } from './Lists.tsx'
import { allPayments, PaymentList, type PayTarget } from './Pay.tsx'

export const subTarget = (x: Subscription): PayTarget => ({ source: 'sub', id: x.id, due: nextPayment(x), name: x.service, category: 'Assinatura', expected: x.amount_cents })

export function SubscriptionsPage({ s, subs, today, onBack, onEdit, onPay }: { onPay?: (t: PayTarget) => void; s: State; subs: Subscription[]; today: string; onBack: () => void; onEdit?: (x: Subscription) => void }) {
  const list = [...subs].sort((a, b) => nextPayment(a).localeCompare(nextPayment(b)) || a.service.localeCompare(b.service, 'pt-BR'))
  return (
    <Page title="Assinaturas" back={<Back onBack={onBack} />}>
      {list.length ? (
        <>
          <section className="card mb-5 px-5 py-5">
            <h2 className="text-[13px] font-semibold text-muted">CUSTO MÉDIO POR MÊS</h2>
            <p data-testid="subs-total" className="money mt-1 text-[2.25rem] leading-tight font-bold tracking-tight">{formatBRL(perMonth(list))}</p>
          </section>
          <ul className="card overflow-hidden" aria-label="Assinaturas">
            {list.map((x) => {
              const next = nextPayment(x)
              const late = next < today
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="max-w-full font-medium break-words">{x.service}</span><span className="money font-semibold">{formatBRL(x.amount_cents)}</span></span>
                    <span className={`mt-0.5 block text-[15px] ${late ? 'text-danger' : 'text-muted'}`}>{x.pending ? 'Aguardando envio' : `${late ? 'Era para' : 'Próximo em'} ${formatDate(next)}`}</span>
                    <span className="block text-[15px] text-muted">{PERIODS[x.period].label} · pago em {formatDate(x.last_paid_on)}</span>
                  </span>
                </>
              )
              const cls = 'flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left'
              return (
                <li key={x.id} className="flex items-center border-b border-line last:border-0">
                  {onEdit ? <button className={`${cls} active:bg-sunken`} aria-label={`Editar ${x.service}, ${formatBRL(x.amount_cents)}`} onClick={() => onEdit(x)}>{body}</button> : <div className={cls}>{body}</div>}
                  {onPay && !x.pending && <PayButton name={x.service} onClick={() => onPay(subTarget(x))} />}
                </li>
              )
            })}
          </ul>
        </>
      ) : s.dataReady && <Empty>Streaming, internet, academia: registre o que se renova sozinho e veja quando vem a próxima cobrança.</Empty>}
    </Page>
  )
}

export function SubscriptionForm({ s, payments, sub, today, onPayment, onClose }: { s: State; payments: Settlement[]; onPayment: (p: Settlement) => void; sub?: Subscription; today: string; onClose: () => void }) {
  const [cents, setCents] = useState(sub?.amount_cents ?? 0)
  const [service, setService] = useState(sub?.service ?? '')
  const [period, setPeriod] = useState<Period>(sub?.period ?? 'monthly')
  const [date, setDate] = useState(sub?.last_paid_on ?? today)
  const [errors, setErrors] = useState<{ amount?: string; service?: string; date?: string; save?: string }>({})
  const [deleting, setDeleting] = useState(false)
  const saving = useRef(false)
  const serviceRef = useRef<HTMLInputElement>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const found = {
      amount: cents < 1 || cents > MAX_CENTS ? 'Digite o valor.' : undefined,
      service: service.trim() ? undefined : 'Escreva o nome do serviço.',
      date: !date || date > today || date < '2000-01-01' ? 'Escolha uma data até hoje.' : undefined,
    }
    setErrors(found)
    if (found.amount || found.service || found.date || saving.current) return
    saving.current = true
    try {
      const input = { amount_cents: cents, service: service.trim(), period, last_paid_on: date }
      if (sub) await updateRow('subscriptions', sub.id, changes(sub, input))
      else await addRow('subscriptions', input)
      notify('Assinatura salva')
      onClose()
    } catch { saving.current = false; setErrors({ save: 'Não foi possível salvar neste aparelho. Tente de novo.' }) }
  }
  return (
    <Dialog title={sub ? 'Editar assinatura' : 'Nova assinatura'} onClose={onClose} full>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-5 pt-2">
        <AmountField cents={cents} onChange={setCents} error={errors.amount} onEnter={() => serviceRef.current?.focus()} />
        <Labeled label="Serviço" error={errors.service}>
          <input ref={serviceRef} className="field" value={service} maxLength={80} autoComplete="off" placeholder="Ex.: Internet de casa" onChange={(e) => setService(e.target.value)} />
        </Labeled>
        <div>
          <p className="mb-1.5 pl-1 text-[15px] font-medium">Recorrência do pagamento</p>
          <Segmented<Period> label="Recorrência" value={period} options={[['monthly', 'Mensal'], ['semiannual', 'Semestral'], ['yearly', 'Anual']]} onChange={setPeriod} />
        </div>
        <Labeled label="Último pagamento" error={errors.date}>
          <input type="date" className="field" value={date} min="2000-01-01" max={today} onChange={(e) => setDate(e.target.value)} />
        </Labeled>
        <ErrorText>{errors.save}</ErrorText>
        <button className="btn btn-primary h-14">{sub ? 'Salvar alterações' : 'Salvar assinatura'}</button>
        {sub && allPayments(s, payments, (p) => p.subscription_id === sub.id).length > 0 && <div><p className="mb-1.5 pl-1 text-[15px] font-medium">Pagamentos</p><PaymentList s={s} list={allPayments(s, payments, (p) => p.subscription_id === sub.id)} onEdit={onPayment} /></div>}
        {sub && <button type="button" className="btn -mt-2 text-danger" onClick={() => setDeleting(true)}><Trash2 size={18} aria-hidden /> Excluir assinatura</button>}
      </form>
      {deleting && sub && <Confirm title={`Excluir ${sub.service}?`} action="Excluir" onClose={() => setDeleting(false)} text="Sai da lista para todos. Isso não cancela o serviço com a empresa."
        onConfirm={async () => { await removeRow('subscriptions', sub.id); notify('Assinatura excluída'); onClose() }} />}
    </Dialog>
  )
}

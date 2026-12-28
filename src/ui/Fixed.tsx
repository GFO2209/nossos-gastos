// Gastos fixos: o cadastro é a regra; cada vencimento é gerado no banco e pago uma vez.
import { Ban, Check, Pause, Pencil, Play, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { changes, daysBetween, formatBRL, formatDate, MAX_CENTS, type Fixed, type Settlement, type Unit } from '../lib/logic.ts'
import { fixedPerMonth, repeatLabel, type Due } from '../lib/plan.ts'
import { addRow, notify, removeRow, updateRow, type State, type User } from '../lib/store.ts'
import { Confirm, Dialog, DueTag, Empty, ErrorText, memberName, Page, PayButton } from './common.tsx'
import { MemberSelect, RepeatField } from './Debts.tsx'
import { AmountField, Labeled } from './fields.tsx'
import { Back } from './Lists.tsx'
import { allPayments, ChangesButton, dueTarget, PaymentList, type PayTarget } from './Pay.tsx'

const CATEGORIES = ['Moradia', 'Condomínio', 'Energia', 'Água', 'Internet', 'Telefone', 'Academia', 'Saúde', 'Educação', 'Seguros', 'Transporte', 'Serviços', 'Outros']
const openOf = (dues: Due[], id: string) => dues.filter((d) => d.source === 'fixed' && d.id === id && d.status !== 'paid')

export function FixedPage({ s, fixed, dues, today, onBack, onOpen, onPay }: {
  s: State; fixed: Fixed[]; dues: Due[]; today: string; onBack: () => void; onOpen: (id: string) => void; onPay?: (t: PayTarget) => void
}) {
  const rows = fixed.map((f) => ({ f, next: openOf(dues, f.id)[0] }))
    .sort((a, b) => Number(b.f.active) - Number(a.f.active) || (a.next?.due ?? '9').localeCompare(b.next?.due ?? '9') || a.f.name.localeCompare(b.f.name, 'pt-BR'))
  const month = dues.filter((d) => d.source === 'fixed' && d.due.slice(0, 7) === today.slice(0, 7))
  const sum = (l: Due[]) => l.reduce((t, d) => t + d.amount, 0)
  return (
    <Page title="Gastos fixos" back={<Back onBack={onBack} />}>
      {rows.length ? (
        <>
          <section className="hero mb-5 px-5 py-5">
            <h2 className="text-[13px] font-semibold text-muted">CUSTO MÉDIO POR MÊS</h2>
            <p data-testid="fixed-total" className="money mt-1 text-[2.25rem] leading-tight font-bold tracking-tight">{formatBRL(fixedPerMonth(fixed))}</p>
            <p className="mt-1 text-[15px] text-muted">Neste mês: <span className="text-good">{formatBRL(sum(month.filter((d) => d.status === 'paid')))} pagos</span>, {formatBRL(sum(month.filter((d) => d.status !== 'paid')))} pendentes</p>
          </section>
          <ul className="card overflow-hidden" aria-label="Gastos fixos">
            {rows.map(({ f, next }) => (
              <li key={f.id} className={`flex items-center border-b border-line last:border-0 ${f.active ? '' : 'opacity-60'}`}>
                <button className="min-w-0 flex-1 px-4 py-3 text-left active:bg-sunken" aria-label={`Abrir ${f.name}, ${formatBRL(f.amount_cents)}`} onClick={() => onOpen(f.id)}>
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="max-w-full font-medium break-words">{f.name}</span><span className="money font-semibold">{formatBRL(next?.amount ?? f.amount_cents)}</span></span>
                  <span className="block text-[15px] text-muted">{f.category} · {repeatLabel(f.every, f.unit)}</span>
                  {f.pending ? <span className="block text-[15px] text-muted">Aguardando envio</span> : !f.active ? <span className="block text-[15px] text-muted">Pausado</span>
                    : next ? <DueTag due={next} today={today} /> : <span className="block text-[15px] text-muted">Encerrado</span>}
                </button>
                {onPay && next && <PayButton name={f.name} onClick={() => onPay(dueTarget(next))} />}
              </li>
            ))}
          </ul>
        </>
      ) : s.dataReady && <Empty>Aluguel, condomínio, energia, internet: cadastre uma vez e cada vencimento aparece sozinho, com aviso no início.</Empty>}
    </Page>
  )
}

export function FixedDialog({ s, fixed: f, dues, payments, today, onPay, onEdit, onEditPayment, onClose }: {
  s: State; fixed: Fixed; dues: Due[]; payments: Settlement[]; today: string
  onPay?: (t: PayTarget) => void; onEdit?: () => void; onEditPayment?: (p: Settlement) => void; onClose: () => void
}) {
  const open = openOf(dues, f.id)
  const [canceling, setCanceling] = useState<Due | null>(null)
  const mine = new Set([...s.rows.fixed_occurrences.values()].filter((o) => o.fixed_id === f.id).map((o) => o.id))
  const history = allPayments(s, payments, (p) => !!p.occurrence_id && mine.has(p.occurrence_id))
  const canceled = [...s.rows.fixed_occurrences.values()].filter((o) => o.fixed_id === f.id && o.canceled && !o.deleted_at).sort((a, b) => b.due_on.localeCompare(a.due_on))
  const card = s.cards.find((c) => c.id === f.card_id)
  const line = (label: string, value: string) => <div className="flex justify-between gap-4 border-b border-line px-4 py-2.5 last:border-0"><dt className="text-muted">{label}</dt><dd className="max-w-[70%] text-right break-words tabular-nums">{value}</dd></div>
  return (
    <Dialog title={f.name} onClose={onClose} full>
      <p className="money text-[2.25rem] leading-tight font-bold tracking-tight">{formatBRL(f.amount_cents)}</p>
      <p className="pb-4 text-[15px] text-muted">{repeatLabel(f.every, f.unit)}{!f.active && ' · Pausado'}</p>
      {open.length > 0 && (
        <section className="pb-6">
          <h3 className="px-4 pb-2 text-lg font-bold tracking-tight">Em aberto</h3>
          <ul className="card overflow-hidden" aria-label="Vencimentos em aberto">
            {open.map((d) => (
              <li key={d.key} className="flex items-center border-b border-line last:border-0">
                <span className="min-w-0 flex-1 px-4 py-2.5"><span className="money block font-medium">{formatBRL(d.amount)}</span><DueTag due={d} today={today} /></span>
                {onPay && <button className="icon-btn text-muted" aria-label={`Cancelar vencimento de ${formatDate(d.due)}`} onClick={() => setCanceling(d)}><Ban size={18} /></button>}
                {onPay && <PayButton name={`${f.name} de ${formatDate(d.due)}`} onClick={() => onPay(dueTarget(d))} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      <dl className="card overflow-hidden">
        {f.description && line('Descrição', f.description)}
        {line('Categoria', f.category)}
        {line('Início', formatDate(f.starts_on))}
        {f.ends_on && line('Fim', formatDate(f.ends_on))}
        {line('Responsável', f.responsible_id ? memberName(s.members, f.responsible_id) : 'Não definido')}
        {card && line('Forma de pagamento', card.name)}
        {line('Registrado por', memberName(s.members, f.user_id))}
        {f.notes && line('Observações', f.notes)}
      </dl>
      <section className="mt-6">
        <h3 className="px-4 pb-2 text-lg font-bold tracking-tight">Pagamentos</h3>
        <PaymentList s={s} list={history} onEdit={onEditPayment} />
      </section>
      {canceled.length > 0 && <p className="px-4 pt-3 text-[15px] text-muted">Cancelados: {canceled.map((o) => formatDate(o.due_on)).join(', ')}</p>}
      <div className="grid gap-1 pt-4">
        {onEdit && <button className="btn btn-soft" onClick={onEdit}><Pencil size={17} aria-hidden /> Editar gasto fixo</button>}
        {onEdit && <button className="btn text-accent" onClick={async () => { await updateRow('fixed_expenses', f.id, { active: !f.active }); notify(f.active ? 'Gasto fixo pausado' : 'Gasto fixo reativado') }}>{f.active ? <><Pause size={17} aria-hidden /> Pausar</> : <><Play size={17} aria-hidden /> Reativar</>}</button>}
        <ChangesButton s={s} ids={[f.id, ...history.map((x) => x.id)]} />
      </div>
      {canceling && <Confirm title="Cancelar este vencimento?" action="Cancelar vencimento" onClose={() => setCanceling(null)}
        text={`${f.name}, ${formatDate(canceling.due)}. Só este deixa de ser cobrado; os próximos continuam.`}
        onConfirm={async () => { await updateRow('fixed_occurrences', canceling.occurrence!, { canceled: true }); notify('Vencimento cancelado') }} />}
    </Dialog>
  )
}

export function FixedForm({ s, user, fixed, today, onClose }: { s: State; user: User; fixed?: Fixed; today: string; onClose: () => void }) {
  const [v, setV] = useState({
    name: fixed?.name ?? '', description: fixed?.description ?? '', amount_cents: fixed?.amount_cents ?? 0, category: fixed?.category ?? 'Moradia',
    first_due_on: fixed?.first_due_on ?? today, every: fixed?.every ?? 1, unit: fixed?.unit ?? 'month' as Unit, starts_on: fixed?.starts_on ?? '', ends_on: fixed?.ends_on ?? '',
    responsible_id: fixed ? fixed.responsible_id ?? '' : user.id, card_id: fixed?.card_id ?? '', notes: fixed?.notes ?? '',
  })
  const put = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }))
  const [errors, setErrors] = useState<{ amount?: string; name?: string; due?: string; end?: string; every?: string; save?: string }>({})
  const [deleting, setDeleting] = useState(false)
  const saving = useRef(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const methods = s.cards.filter((c) => !c.archived || c.id === v.card_id)
  const late = !fixed && v.first_due_on && daysBetween(v.first_due_on, today) > 0
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const starts_on = v.starts_on || v.first_due_on
    const found = {
      amount: v.amount_cents < 1 || v.amount_cents > MAX_CENTS ? 'Digite o valor.' : undefined,
      name: v.name.trim() ? undefined : 'Escreva o nome do gasto.',
      due: !v.first_due_on || v.first_due_on < '2000-01-01' ? 'Escolha o vencimento.' : undefined,
      end: v.ends_on && v.ends_on < starts_on ? 'O fim precisa ser depois do início.' : undefined,
      every: v.every < 1 ? 'Informe o intervalo.' : undefined,
    }
    setErrors(found)
    if (found.amount || found.name || found.due || found.end || found.every || saving.current) return
    saving.current = true
    try {
      const input = { ...v, name: v.name.trim(), description: v.description.trim(), notes: v.notes.trim(), starts_on, ends_on: v.ends_on || null, responsible_id: v.responsible_id || null, card_id: v.card_id || null }
      if (fixed) await updateRow('fixed_expenses', fixed.id, changes({ ...fixed }, input))
      else await addRow('fixed_expenses', input)
      notify('Gasto fixo salvo')
      onClose()
    } catch { saving.current = false; setErrors({ save: 'Não foi possível salvar neste aparelho. Tente de novo.' }) }
  }
  return (
    <Dialog title={fixed ? 'Editar gasto fixo' : 'Novo gasto fixo'} onClose={onClose} full>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-5 pt-2">
        <AmountField cents={v.amount_cents} onChange={(amount_cents) => put({ amount_cents })} error={errors.amount} onEnter={() => nameRef.current?.focus()} />
        <Labeled label="Nome" error={errors.name}><input ref={nameRef} className="field" value={v.name} maxLength={80} autoComplete="off" placeholder="Ex.: Aluguel" onChange={(e) => put({ name: e.target.value })} /></Labeled>
        <Labeled label="Categoria">
          <select className="field" value={v.category} onChange={(e) => put({ category: e.target.value })}>{[...new Set([...CATEGORIES, v.category])].map((c) => <option key={c}>{c}</option>)}</select>
        </Labeled>
        <Labeled label={fixed ? 'Vencimento' : 'Primeiro vencimento'} hint="o dia vale para os próximos" error={errors.due}><input type="date" className="field" value={v.first_due_on} min="2000-01-01" onChange={(e) => put({ first_due_on: e.target.value })} /></Labeled>
        {late && <p className="-mt-3 pl-1 text-[15px] text-muted">Os vencimentos desde essa data entram como atrasados até serem marcados como pagos.</p>}
        <RepeatField every={v.every} unit={v.unit} onChange={(every, unit) => put({ every, unit })} />
        <ErrorText>{errors.every}</ErrorText>
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="Responsável"><MemberSelect s={s} value={v.responsible_id} onChange={(responsible_id) => put({ responsible_id })} /></Labeled>
          <Labeled label="Pago com"><select className="field" value={v.card_id} onChange={(e) => put({ card_id: e.target.value })}><option value="">Não definido</option>{methods.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Labeled>
        </div>
        {methods.find((c) => c.id === v.card_id)?.kind === 'credit' && <p className="-mt-3 pl-1 text-[15px] text-muted">Ao marcar como pago, entra na fatura deste cartão. Não soma duas vezes no total a pagar.</p>}
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="Início"><input type="date" className="field px-3" value={v.starts_on || v.first_due_on} min="2000-01-01" onChange={(e) => put({ starts_on: e.target.value })} /></Labeled>
          <Labeled label="Fim" hint="opcional" error={errors.end}><input type="date" className="field px-3" value={v.ends_on} onChange={(e) => put({ ends_on: e.target.value })} /></Labeled>
        </div>
        <Labeled label="Descrição" hint="opcional"><input className="field" value={v.description} maxLength={200} autoComplete="off" onChange={(e) => put({ description: e.target.value })} /></Labeled>
        <Labeled label="Observações" hint="opcional"><input className="field" value={v.notes} maxLength={500} autoComplete="off" onChange={(e) => put({ notes: e.target.value })} /></Labeled>
        <ErrorText>{errors.save}</ErrorText>
        <button className="btn btn-primary h-14"><Check size={20} aria-hidden /> {fixed ? 'Salvar alterações' : 'Salvar gasto fixo'}</button>
        {fixed && <button type="button" className="btn -mt-2 text-danger" onClick={() => setDeleting(true)}><Trash2 size={18} aria-hidden /> Excluir gasto fixo</button>}
      </form>
      {deleting && fixed && <Confirm title={`Excluir ${fixed.name}?`} action="Excluir" onClose={() => setDeleting(false)} text="Os vencimentos em aberto somem para todos. Os pagamentos já feitos e os gastos lançados continuam."
        onConfirm={async () => { await removeRow('fixed_expenses', fixed.id); notify('Gasto fixo excluído'); onClose() }} />}
    </Dialog>
  )
}

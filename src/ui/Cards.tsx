// Aba Cartões: faturas e cadastro dos cartões. As datas vêm prontas do banco.
import { ChevronRight, FileUp, History as HistoryIcon, MapPin, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { commitments, daysBetween, formatBRL, formatDate, formatMoment, monthLabel, monthOf, sumCents, usedLimit, type Bill, type Expense, type InvoiceStatus, type Part, type Payment } from '../lib/logic.ts'
import { archiveCard, cardHistory, notify, previewInvoices, rebuildCard, removeRow, saveCard, type Card, type CardChange, type CardSettings, type Group, type Plan, type State, type User } from '../lib/store.ts'
import { Confirm, Dialog, Empty, ErrorText, ExpenseRow, memberName, Page, useAction } from './common.tsx'
import { Labeled, MoneyInput, Segmented } from './fields.tsx'
import { billPaymentLabel, type PayTarget } from './Pay.tsx'
import { PlaceDialog } from './Place.tsx'

const ImportDialog = lazy(() => import('./Import.tsx').then((m) => ({ default: m.ImportDialog })))
const ImportLog = lazy(() => import('./Import.tsx').then((m) => ({ default: m.ImportLog })))

export type CardsView = 'invoices' | 'cards'
const STATUS: Record<InvoiceStatus, { label: string; cls: string }> = {
  open: { label: 'Aberta', cls: 'text-accent' }, closed: { label: 'Fechada', cls: 'text-warn-ink' },
  overdue: { label: 'Vencida', cls: 'text-danger' }, paid: { label: 'Paga', cls: 'text-good' },
}
const dueIn = (b: Bill, today: string) => {
  const n = daysBetween(today, b.due_on)
  return n === 0 ? 'vence hoje' : n === 1 ? 'vence amanhã' : n > 0 ? `vence em ${n} dias` : n === -1 ? 'venceu ontem' : `venceu há ${-n} dias`
}
/** Texto legível sobre a cor escolhida para o cartão. */
const inkOn = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? '#000000' : '#ffffff'
}

export function CardsPage({ s, group, view, onView, bills, parts, expenses, payments, today, onCard, onBill }: {
  s: State; group: Group; view: CardsView; onView: (v: CardsView) => void; bills: Bill[]; parts: Part[]; expenses: Expense[]; payments: Payment[]; today: string
  onCard?: (c: Card) => void; onBill: (id: string) => void
}) {
  const [importing, setImporting] = useState(false)
  const [place, setPlace] = useState(false)
  const cards = s.cards.filter((c) => c.kind === 'credit')
  const active = cards.filter((c) => !c.archived)
  const canWrite = group.role !== 'viewer'
  const imports = [...s.rows.invoice_imports.values()].filter((i) => !i.deleted_at).sort((a, b) => b.created_at.localeCompare(a.created_at))
  const props = { s, cards, active, bills, expenses, today, onOpen: onBill, onCard }
  return (
    <Page title={view === 'invoices' ? 'Faturas' : 'Cartões'}>
      <Segmented<CardsView> label="Mostrar" value={view} options={[['invoices', 'Faturas'], ['cards', 'Cartões']]} onChange={onView} />
      {canWrite && active.some((c) => c.due_day) && <button className="btn btn-soft mt-3 h-13 w-full" onClick={() => setImporting(true)}><FileUp size={19} aria-hidden /> Importar fatura</button>}
      {active.filter((c) => !c.due_day).map((c) => (
        <Notice key={c.id} onClick={onCard && (() => onCard(c))}><strong className="font-semibold">{c.name}:</strong> informe o vencimento e o fechamento para montar as faturas.</Notice>
      ))}
      {!group.uf && active.some((c) => c.due_day) && <Notice onClick={() => setPlace(true)}><MapPin size={18} className="mr-1 inline" aria-hidden /> Informe estado e cidade para considerar os feriados locais.</Notice>}
      {!cards.length && s.dataReady ? <div className="mt-4"><Empty>Cadastre um cartão com o dia do vencimento. Depois é só lançar os gastos: cada compra vai sozinha para a fatura certa.</Empty></div>
        : view === 'invoices' ? <Invoices {...props} /> : <CardList {...props} />}
      {view === 'invoices' && imports.length > 0 && (
        <details className="fold mt-6" data-testid="imports">
          <summary><span className="flex-1">Importações</span><ChevronRight size={20} className="fold-mark text-muted transition-transform" aria-hidden /></summary>
          <Suspense><ImportLog s={s} imports={imports} bills={bills} canWrite={canWrite} /></Suspense>
        </details>
      )}
      {importing && <Suspense><ImportDialog s={s} group={group} bills={bills} parts={parts} expenses={expenses} payments={payments} today={today} onClose={() => setImporting(false)} /></Suspense>}
      {place && <PlaceDialog s={s} group={group} onClose={() => setPlace(false)} />}
    </Page>
  )
}

const Notice = ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => {
  const cls = 'mt-3 flex w-full items-center gap-2 rounded-2xl bg-warn-bg px-4 py-3 text-left text-[15px] text-warn-ink'
  return onClick ? <button className={cls} onClick={onClick}><span className="min-w-0 flex-1">{children}</span><ChevronRight size={18} className="shrink-0" aria-hidden /></button> : <p className={cls}>{children}</p>
}

interface ViewProps { s: State; cards: Card[]; active: Card[]; bills: Bill[]; expenses: Expense[]; today: string; onOpen: (id: string) => void; onCard?: (c: Card) => void }

function Invoices({ s, cards, active, bills, expenses, today, onOpen }: ViewProps) {
  const mine = bills.filter((b) => cards.some((c) => c.id === b.card_id && (!c.archived || b.total > 0 || b.paid > 0)))
  const toPay = mine.filter((b) => b.buys_until < today && b.rest > 0)
  const running = mine.filter((b) => b.buys_until >= today)
  const current = active.flatMap((c) => running.filter((b) => b.card_id === c.id).sort((a, b) => (a.buys_until < b.buys_until ? -1 : 1)).slice(0, 1))
  const later = running.filter((b) => !current.includes(b))
  const past = mine.filter((b) => b.buys_until < today && !b.rest && (b.total > 0 || b.paid > 0)).reverse()
  const due = commitments(bills, today)
  const months = new Map<string, number>()
  for (const b of due.owed) months.set(monthOf(b.due_on), (months.get(monthOf(b.due_on)) ?? 0) + b.rest)
  const row = (b: Bill) => <BillRow key={b.id} bill={b} card={cards.find((c) => c.id === b.card_id)} today={today} onOpen={() => onOpen(b.id)} />
  const section = (title: string, list: Bill[], id: string) => list.length > 0 && (
    <section className="mt-6" data-testid={id}>
      <h2 className="px-4 pb-2 text-xl font-bold tracking-tight">{title}</h2>
      <ul className="card overflow-hidden">{list.map(row)}</ul>
    </section>
  )
  const folded = (title: string, list: Bill[], id: string) => list.length > 0 && (
    <details className="group mt-6" data-testid={id}>
      <summary className="flex min-h-11 list-none items-center justify-between px-4 text-xl font-bold tracking-tight [&::-webkit-details-marker]:hidden">{title}<ChevronRight size={20} className="text-muted transition-transform group-open:rotate-90" aria-hidden /></summary>
      <ul className="card mt-1 overflow-hidden">{list.map(row)}</ul>
    </details>
  )
  return (
    <>
      <section className="card mt-4 px-5 py-5">
        <h2 className="text-[13px] font-semibold text-muted">COMPROMETIDO EM FATURAS</h2>
        <p data-testid="committed" className="money mt-1 text-[2.5rem] leading-tight font-bold tracking-tight">{s.dataReady ? formatBRL(due.total) : '…'}</p>
        {months.size > 0 && (
          <dl className="mt-3 grid gap-1 border-t border-line pt-3" aria-label="Por mês de vencimento">
            {[...months].sort().map(([m, v]) => <div key={m} className="flex justify-between gap-3"><dt className="text-muted">{monthLabel(m)}</dt><dd className="money font-semibold">{formatBRL(v)}</dd></div>)}
          </dl>
        )}
      </section>
      {section('A pagar', toPay, 'to-pay')}
      {section(current.length > 1 ? 'Faturas atuais' : 'Fatura atual', current, 'current')}
      {folded('Próximas faturas', later, 'later')}
      {folded('Faturas anteriores', past, 'past')}
      <section className="mt-6" data-testid="by-card">
        <h2 className="px-4 pb-2 text-xl font-bold tracking-tight">Total gasto por cartão</h2>
        <ul className="card overflow-hidden">
          {cards.map((c) => {
            const list = expenses.filter((e) => e.card_id === c.id)
            if (c.archived && !list.length) return null
            return (
              <li key={c.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-0">
                <span className="h-9 w-1.5 shrink-0 rounded-full" style={{ background: c.color }} />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span><span className="text-[15px] text-muted">{formatBRL(sumCents(list.filter((e) => monthOf(e.spent_on) === monthOf(today))))} neste mês</span></span>
                <span className="money font-semibold">{formatBRL(sumCents(list))}</span>
              </li>
            )
          })}
        </ul>
      </section>
    </>
  )
}

function BillRow({ bill: b, card, today, onOpen }: { bill: Bill; card?: Card; today: string; onOpen: () => void }) {
  return (
    <li className="border-b border-line last:border-0">
      <button className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-sunken" onClick={onOpen} aria-label={`Fatura ${card?.name}, vence em ${formatDate(b.due_on)}, ${formatBRL(b.total)}, ${STATUS[b.status].label}`}>
        <span className="h-14 w-1.5 shrink-0 rounded-full" style={{ background: card?.color }} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate font-medium">{card?.name}</span><span className="money font-semibold">{formatBRL(b.total)}</span></span>
          <span className="mt-0.5 flex justify-between gap-3 text-[15px] text-muted">
            <span className="min-w-0"><span className="block">{today <= b.buys_until ? 'Fecha' : 'Fechou'} em {formatDate(b.closes_on)}</span><span className="block">{b.status === 'paid' || today <= b.buys_until ? `Vence em ${formatDate(b.due_on)}` : `Vencimento ${formatDate(b.due_on)}`}</span>
              {b.status !== 'paid' && <span className={`block ${b.status === 'overdue' ? 'text-danger' : ''}`}>{daysBetween(today, b.due_on) > 1 ? `Faltam ${daysBetween(today, b.due_on)} dias` : dueIn(b, today).replace(/^v/, 'V')}</span>}</span>
            <span className="shrink-0 text-right"><span className={`block font-medium ${STATUS[b.status].cls}`}>{STATUS[b.status].label}</span>{b.paid > 0 && b.rest > 0 && <span className="money block">falta {formatBRL(b.rest)}</span>}</span>
          </span>
        </span>
      </button>
    </li>
  )
}

const Info = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 border-b border-line px-4 py-2.5 last:border-0"><dt className="text-muted">{label}</dt><dd className="text-right tabular-nums">{children}</dd></div>
)

export function BillDialog({ s, user, bill: b, card, parts, payments, today, canWrite, onEdit, onPay, onClose }: {
  onPay: (t: PayTarget) => void;
  s: State; user: User; bill: Bill; card?: Card; parts: Part[]; payments: Payment[]; today: string; canWrite: boolean; onEdit?: (e: Expense) => void; onClose: () => void
}) {
  const [removing, setRemoving] = useState<Payment | null>(null)
  const adjusted = b.due_on !== b.due_original
  return (
    <Dialog title={card?.name ?? 'Fatura'} onClose={onClose} full>
      <p className="text-[15px] text-muted">Fatura de {monthLabel(monthOf(b.ref_month)).toLowerCase()} · <span className={`font-medium ${STATUS[b.status].cls}`}>{STATUS[b.status].label}</span></p>
      <p data-testid="bill-total" className="money pb-3 text-[2.5rem] leading-tight font-bold tracking-tight">{formatBRL(b.total)}</p>
      <dl className="card overflow-hidden">
        <Info label="Fechamento">{formatDate(b.closes_on)}</Info>
        <Info label="Compras até">{formatDate(b.buys_until)}</Info>
        <Info label={adjusted ? 'Vencimento original' : 'Vencimento'}>{formatDate(b.due_original)}{adjusted && <span className="block text-[15px] text-muted">{b.due_reason}</span>}</Info>
        {adjusted && <Info label="Vencimento ajustado"><strong className="font-semibold">{formatDate(b.due_on)}</strong></Info>}
        {b.status !== 'paid' && <Info label="Prazo"><span className={b.status === 'overdue' ? 'text-danger' : ''}>{dueIn(b, today)}</span></Info>}
        {b.paid > 0 && <Info label="Pago"><span data-testid="bill-paid">{formatBRL(b.paid)}</span></Info>}
        {b.paid > 0 && b.rest > 0 && <Info label="Falta pagar"><strong className="font-semibold" data-testid="bill-rest">{formatBRL(b.rest)}</strong></Info>}
      </dl>
      {canWrite && b.rest > 0 && <button className="btn btn-primary mt-4 h-14 w-full" onClick={() => onPay({ source: 'bill', id: b.id, due: b.due_on, name: `Fatura ${card?.name ?? ''}`, category: 'Fatura de cartão', expected: b.rest, rest: b.rest })}>Registrar pagamento</button>}

      {payments.length > 0 && (
        <section className="mt-6">
          <h3 className="px-4 pb-2 text-lg font-bold tracking-tight">Pagamentos</h3>
          <ul className="card overflow-hidden" aria-label="Pagamentos">
            {payments.map((p) => (
              <li key={p.id} className="flex min-h-14 items-center gap-3 border-b border-line pl-4 last:border-0">
                <span className="min-w-0 flex-1 py-2"><span className="money block font-medium">{formatBRL(p.amount_cents)}</span><span className="text-[15px] text-muted">{p.pending ? 'Aguardando envio' : [billPaymentLabel(p), formatDate(p.paid_on), memberName(s.members, p.payer_id ?? p.user_id), s.cards.find((c) => c.id === p.card_id)?.name].filter(Boolean).join(' · ')}{p.note && <span className="block break-words">{p.note}</span>}</span></span>
                {canWrite && <button className="icon-btn mr-1 text-danger" aria-label={`Excluir pagamento de ${formatBRL(p.amount_cents)}`} onClick={() => setRemoving(p)}><Trash2 size={18} /></button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="mt-6">
        <h3 className="px-4 pb-2 text-lg font-bold tracking-tight">Despesas</h3>
        {parts.length ? <ul className="card overflow-hidden" aria-label="Despesas da fatura">{parts.map((p) => <ExpenseRow key={p.expense.id} expense={p.expense} part={p} s={s} meId={user.id} onEdit={onEdit} />)}</ul>
          : <Empty>Nenhuma compra nesta fatura.</Empty>}
      </section>
      {removing && <Confirm title="Excluir este pagamento?" action="Excluir" onClose={() => setRemoving(null)} text={`${formatBRL(removing.amount_cents)}, ${formatDate(removing.paid_on)}. O valor volta a contar como falta pagar.`}
        onConfirm={async () => { await removeRow('invoice_payments', removing.id); notify('Pagamento excluído') }} />}
    </Dialog>
  )
}

// ---------------------------------------------------------------- Cadastro

function CardList({ s, active, bills, onCard }: ViewProps) {
  if (!active.length) return s.dataReady ? <div className="mt-4"><Empty>Nenhum cartão ativo.</Empty></div> : null
  return (
    <ul className="mt-4 grid gap-4" aria-label="Cartões">
      {active.map((c) => {
        const used = usedLimit(bills, c.id)
        const body = (
          <>
            <span className="flex items-start justify-between gap-3"><span className="min-w-0 text-xl font-bold tracking-tight break-words">{c.name}</span>{onCard && <Pencil size={18} className="mt-1 shrink-0" aria-hidden />}</span>
            <span className="block text-[15px]">{[c.holder, c.brand].filter(Boolean).join(' · ') || ' '}</span>
            <span className="mt-5 block text-[15px]">{c.due_day ? `Vence dia ${c.due_day} · fecha ${c.closing_days} ${c.closing_days === 1 ? 'dia' : 'dias'} antes` : 'Vencimento não informado'}</span>
            {c.limit_cents && <span className="mt-1 block text-[15px]">Disponível {formatBRL(c.limit_cents - used)} de {formatBRL(c.limit_cents)}</span>}
          </>
        )
        const cls = 'block w-full rounded-[1.25rem] px-5 py-4 text-left'
        const style = { background: c.color, color: inkOn(c.color) }
        return <li key={c.id}>{onCard ? <button className={`${cls} transition-transform active:scale-[0.98]`} style={style} aria-label={`Editar ${c.name}`} onClick={() => onCard(c)}>{body}</button> : <div className={cls} style={style}>{body}</div>}</li>
      })}
    </ul>
  )
}

const COLORS: [string, string][] = [['#0071e3', 'Azul'], ['#7a1fd1', 'Roxo'], ['#f07a00', 'Laranja'], ['#c81e1e', 'Vermelho'], ['#1f8f3f', 'Verde'], ['#d63384', 'Rosa'], ['#1c1c1e', 'Preto']]
const BRANDS = ['Visa', 'Mastercard', 'Elo', 'American Express', 'Hipercard', 'Outra']
const FIELDS: Record<keyof CardSettings, string> = {
  name: 'Nome', brand: 'Bandeira', holder: 'Titular', limit_cents: 'Limite', color: 'Cor', due_day: 'Dia do vencimento', closing_days: 'Dias entre fechamento e vencimento',
  closing_day_included: 'Compra no dia do fechamento', closing_from_adjusted: 'Fechamento contado do vencimento',
}
const show = (k: keyof CardSettings, v: unknown) =>
  k === 'closing_day_included' ? (v ? 'fatura atual' : 'próxima fatura') : k === 'closing_from_adjusted' ? (v ? 'ajustado' : 'original')
    : v === null || v === '' ? 'vazio' : k === 'limit_cents' ? formatBRL(v as number) : String(v)

export function CardForm({ s, group, card, onClose }: { s: State; group: Group; card?: Card; onClose: () => void }) {
  const [v, setV] = useState<CardSettings>({
    name: card?.name ?? '', brand: card?.brand ?? '', holder: card?.holder ?? '', limit_cents: card?.limit_cents ?? null, color: card?.color ?? COLORS[0][0],
    due_day: card?.due_day ?? null, closing_days: card?.closing_days ?? 7, closing_day_included: card?.closing_day_included ?? false, closing_from_adjusted: card?.closing_from_adjusted ?? false,
  })
  const put = (p: Partial<CardSettings>) => setV((x) => ({ ...x, ...p }))
  const [plans, setPlans] = useState<Plan[]>([])
  const [dialog, setDialog] = useState<'remove' | 'rebuild' | 'history' | null>(null)
  const { busy, error, run, setError } = useAction()
  const { due_day, closing_days, closing_day_included, closing_from_adjusted } = v
  useEffect(() => {
    let live = true
    if (!due_day) setPlans([])
    else previewInvoices(group.id, { ...v }).then((r) => { if (live) setPlans(r.data ?? []) })
    return () => { live = false }
  }, [group.id, due_day, closing_days, closing_day_included, closing_from_adjusted])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!v.name.trim()) return setError('Escreva o nome do cartão.')
    if (!v.due_day) return setError('Escolha o dia do vencimento.')
    run(async () => {
      const err = await saveCard(group.id, card?.id, { ...v, name: v.name.trim(), holder: v.holder.trim() }, 'credit')
      if (!err) { notify('Cartão salvo'); onClose() }
      return err
    })
  }
  return (
    <Dialog title={card ? 'Editar cartão' : 'Novo cartão'} onClose={onClose} full>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-5 pt-2">
        <Labeled label="Nome do cartão"><input data-autofocus={card ? undefined : true} className="field" value={v.name} maxLength={40} autoComplete="off" placeholder="Ex.: Nubank" onChange={(e) => put({ name: e.target.value })} /></Labeled>
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="Vence no dia"><select className="field" value={v.due_day ?? ''} onChange={(e) => put({ due_day: Number(e.target.value) || null })}><option value="">Escolher</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></Labeled>
          <Labeled label="Fecha antes"><select className="field" value={v.closing_days ?? 7} onChange={(e) => put({ closing_days: Number(e.target.value) })}>{Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>{i + 1} {i ? 'dias' : 'dia'}</option>)}</select></Labeled>
        </div>
        {plans.length > 0 && (
          <ul className="card -mt-2 overflow-hidden" aria-label="Próximas datas">
            {plans.map((p) => (
              <li key={p.due_original} className="border-b border-line px-4 py-2.5 text-[15px] last:border-0">
                <span className="flex justify-between gap-3"><span className="text-muted">Fecha</span><span className="tabular-nums">{formatDate(p.closes_on)}</span></span>
                <span className="flex justify-between gap-3"><span className="text-muted">Vence</span><span className="font-medium tabular-nums">{formatDate(p.due_on)}</span></span>
                {p.due_on !== p.due_original && <span className="block text-right text-muted">era {formatDate(p.due_original)}, {p.due_reason}</span>}
              </li>
            ))}
          </ul>
        )}
        <div>
          <p className="mb-1.5 pl-1 text-[15px] font-medium">Compra no dia do fechamento entra</p>
          <Segmented label="Compra no dia do fechamento" value={v.closing_day_included ? 'yes' : 'no'} options={[['no', 'Na próxima'], ['yes', 'Na atual']]} onChange={(x) => put({ closing_day_included: x === 'yes' })} />
        </div>
        <div>
          <p className="mb-1.5 pl-1 text-[15px] font-medium">Contar o fechamento a partir do vencimento</p>
          <Segmented label="Base do fechamento" value={v.closing_from_adjusted ? 'yes' : 'no'} options={[['no', 'Original'], ['yes', 'Ajustado']]} onChange={(x) => put({ closing_from_adjusted: x === 'yes' })} />
        </div>
        <Labeled label="Titular" hint="opcional"><input className="field" value={v.holder} maxLength={60} autoComplete="off" placeholder="Nome de quem é o cartão" onChange={(e) => put({ holder: e.target.value })} /></Labeled>
        <Labeled label="Bandeira" hint="opcional"><select className="field" value={v.brand} onChange={(e) => put({ brand: e.target.value })}><option value="">Não informada</option>{BRANDS.map((b) => <option key={b}>{b}</option>)}</select></Labeled>
        <Labeled label="Limite total" hint="opcional"><MoneyInput cents={v.limit_cents ?? 0} placeholder="R$ 0,00" onChange={(c) => put({ limit_cents: c || null })} /></Labeled>
        <div>
          <p className="mb-1.5 pl-1 text-[15px] font-medium">Cor</p>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Cor">
            {COLORS.map(([c, name]) => <button key={c} type="button" aria-label={name} aria-pressed={v.color === c} className="grid size-11 place-items-center" onClick={() => put({ color: c })}><span className={`size-8 rounded-full ${v.color === c ? 'ring-2 ring-accent ring-offset-2 ring-offset-bg' : 'ring-1 ring-line'}`} style={{ background: c }} /></button>)}
            <label className="flex h-11 items-center gap-2 px-2 text-[15px] text-accent">Outra<input type="color" className="size-8 bg-transparent" value={v.color} onChange={(e) => put({ color: e.target.value })} /></label>
          </div>
        </div>
        {card?.due_day && <p className="px-1 text-[15px] text-muted">Mudanças de data valem para as faturas abertas e as próximas. As já fechadas ficam como estão.</p>}
        <ErrorText>{error}</ErrorText>
        <button className="btn btn-primary h-14" disabled={busy}>Salvar cartão</button>
        {card && (
          <div className="card divide-y divide-line overflow-hidden *:flex *:min-h-13 *:w-full *:items-center *:gap-3 *:px-4 *:text-left">
            <button type="button" onClick={() => setDialog('history')}><HistoryIcon size={19} aria-hidden /> Histórico de alterações</button>
            {card.due_day && <button type="button" onClick={() => setDialog('rebuild')}><RefreshCw size={19} aria-hidden /> Refazer faturas já fechadas</button>}
            <button type="button" className="text-danger" onClick={() => setDialog('remove')}><Trash2 size={19} aria-hidden /> Remover cartão</button>
          </div>
        )}
      </form>
      {card && dialog === 'history' && <HistoryDialog s={s} card={card} onClose={() => setDialog(null)} />}
      {card && dialog === 'rebuild' && <Confirm title="Refazer faturas já fechadas?" action="Refazer" danger={false} onClose={() => setDialog(null)}
        text="As datas são recalculadas com a configuração salva deste cartão, e as compras podem mudar de fatura. Faturas com algum pagamento registrado não mudam."
        onConfirm={async () => { const e = await rebuildCard(card.id); if (!e) notify('Faturas refeitas'); return e }} />}
      {card && dialog === 'remove' && <Confirm title={`Remover ${card.name}?`} action="Remover" onClose={() => setDialog(null)}
        text="Some das opções ao lançar um gasto. As compras e as faturas que já existem continuam."
        onConfirm={async () => { const e = await archiveCard(card.id); if (!e) onClose(); return e }} />}
    </Dialog>
  )
}

function HistoryDialog({ s, card, onClose }: { s: State; card: Card; onClose: () => void }) {
  const [list, setList] = useState<CardChange[] | null>(null)
  const [error, setError] = useState<string>()
  useEffect(() => { cardHistory(card.id).then((r) => (r.error !== undefined ? setError(r.error) : setList(r.data))) }, [card.id])
  return (
    <Dialog title="Histórico de alterações" onClose={onClose}>
      <ErrorText>{error}</ErrorText>
      {list && (list.length ? (
        <ul className="card mt-2 overflow-hidden" aria-label="Alterações">
          {list.map((h) => (
            <li key={h.id} className="border-b border-line px-4 py-3 last:border-0">
              <p className="text-[15px] text-muted">{memberName(s.members, h.user_id ?? '')}, {formatMoment(h.changed_at)}</p>
              {(Object.keys(h.after) as (keyof CardSettings)[]).filter((k) => FIELDS[k]).map((k) => <p key={k} className="break-words">{FIELDS[k]}: {show(k, h.before[k])} → <strong className="font-semibold">{show(k, h.after[k])}</strong></p>)}
            </li>
          ))}
        </ul>
      ) : <Empty>Nenhuma alteração desde o cadastro.</Empty>)}
    </Dialog>
  )
}

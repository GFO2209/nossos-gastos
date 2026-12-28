import { Banknote, Clock, CloudOff, CreditCard, HandCoins, ListChecks, Plus, ReceiptText, Settings as SettingsIcon, ShoppingCart } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { applyOps, formatBRL, isoDate, newestFirst, toBills, todayIn, toParts, visibleExpenses, withInvoice, type Debt, type Expense, type Fixed, type Income, type Item, type Settlement, type Subscription } from '../lib/logic.ts'
import { debtState, toDues, type Due } from '../lib/plan.ts'
import { discardOp, retryOp, useStore, type Card, type State } from '../lib/store.ts'
import { Auth, NewPassword } from './Auth.tsx'
import { BillDialog, CardForm, CardsPage, type CardsView } from './Cards.tsx'
import { useToday } from './common.tsx'
import { DebtDialog, DebtForm, DebtsPage, debtTarget } from './Debts.tsx'
import { ExpenseForm } from './ExpenseForm.tsx'
import { FixedDialog, FixedForm, FixedPage } from './Fixed.tsx'
import { History } from './History.tsx'
import { Home } from './Home.tsx'
import { IncomeForm, IncomePage } from './Income.tsx'
import { clearInvite, JoinDialog, pendingInvite, Welcome } from './Join.tsx'
import { CartDialog, EssentialPage, ItemForm, ListsPage, WishPage, type ListKind } from './Lists.tsx'
import { dueTarget, PayDialog, type PayTarget } from './Pay.tsx'
import { Settings } from './Settings.tsx'
import { SubscriptionForm, SubscriptionsPage } from './Subscriptions.tsx'

const TABS = [
  { id: 'expenses', label: 'Gastos', icon: ReceiptText },
  { id: 'income', label: 'Entrada', icon: Banknote },
  { id: 'history', label: 'Histórico', icon: Clock },
  { id: 'cards', label: 'Cartões', icon: CreditCard },
  { id: 'debts', label: 'Dívidas', icon: HandCoins },
  { id: 'lists', label: 'Listas', icon: ListChecks },
  { id: 'settings', label: 'Configurações', icon: SettingsIcon },
] as const
type Tab = (typeof TABS)[number]['id']

type Open =
  | { kind: 'expense'; row?: Expense }
  | { kind: 'income'; row?: Income }
  | { kind: 'debt'; row?: Debt }
  | { kind: 'item'; list: ListKind; row?: Item }
  | { kind: 'cart' }
  | { kind: 'sub'; row?: Subscription }
  | { kind: 'card'; row?: Card }
  | { kind: 'fixed'; row?: Fixed }
/** Ficha aberta por baixo do formulário ou do pagamento. */
type Detail = { kind: 'bill' | 'debt' | 'fixed'; id: string }
type ListId = ListKind | 'subs' | 'fixed'

export function App() {
  const s = useStore()
  const timezone = s.groups.find((g) => g.id === s.groupId)?.timezone
  const today = useToday(useCallback(() => (timezone ? todayIn(timezone) : isoDate()), [timezone]))
  const [tab, setTab] = useState<Tab>('expenses')
  const [list, setList] = useState<ListId | null>(null)
  const [cardsView, setCardsView] = useState<CardsView>('invoices')
  const [open, setOpen] = useState<Open | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [pay, setPay] = useState<PayTarget | null>(null)
  const [invite, setInvite] = useState(pendingInvite)
  const ops = useMemo(() => s.ops.filter((o) => o.groupId === s.groupId), [s.ops, s.groupId])
  const invoices = useMemo(() => [...s.rows.invoices.values()], [s.rows.invoices])
  const expenses = useMemo(() => visibleExpenses(s.rows.expenses, ops).map((e) => withInvoice(e, s.rows.expenses.get(e.id), invoices)), [s.rows.expenses, ops, invoices])
  const parts = useMemo(() => toParts(expenses), [expenses])
  const payments = useMemo(() => newestFirst(applyOps('invoice_payments', s.rows.invoice_payments, ops), (p) => p.paid_on), [s.rows.invoice_payments, ops])
  const bills = useMemo(() => toBills(invoices, parts, payments, today), [invoices, parts, payments, today])
  const subs = useMemo(() => applyOps('subscriptions', s.rows.subscriptions, ops), [s.rows.subscriptions, ops])
  const incomes = useMemo(() => newestFirst(applyOps('incomes', s.rows.incomes, ops), (i) => i.received_on), [s.rows.incomes, ops])
  const debts = useMemo(() => applyOps('debts', s.rows.debts, ops), [s.rows.debts, ops])
  const items = useMemo(() => applyOps('items', s.rows.items, ops), [s.rows.items, ops])

  const settlements = useMemo(() => newestFirst(applyOps('payments', s.rows.payments, ops), (p) => p.paid_on), [s.rows.payments, ops])
  const fixed = useMemo(() => applyOps('fixed_expenses', s.rows.fixed_expenses, ops), [s.rows.fixed_expenses, ops])
  const occurrences = useMemo(() => applyOps('fixed_occurrences', s.rows.fixed_occurrences, ops), [s.rows.fixed_occurrences, ops])
  const dues = useMemo(() => toDues({ bills, debts, fixed, occurrences, subs, payments: settlements, cards: s.cards, today }), [bills, debts, fixed, occurrences, subs, settlements, s.cards, today])

  // o botão "voltar" do Android sai da lista aberta, não do aplicativo
  useEffect(() => {
    const back = () => { setList(null); scrollTo(0, 0) }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [])
  const openList = (k: ListId) => { history.pushState({ list: k }, ''); setList(k); scrollTo(0, 0) }

  const group = s.groups.find((g) => g.id === s.groupId)
  const canWrite = !!group && group.role !== 'viewer'
  const closeInvite = () => { clearInvite(); setInvite(null) }
  // renderiza na hora do toque: é o que permite ao iPhone abrir o teclado sozinho
  const show = (o: Open) => flushSync(() => setOpen(o))
  const close = () => setOpen(null)
  /** O gasto criado por um pagamento muda pelo pagamento, para os dois não divergirem. */
  const editExpense = (row: Expense) => {
    const p = settlements.find((x) => x.expense_id === row.id && x.launch)
    if (p) editPayment(p); else show({ kind: 'expense', row })
  }
  const editPayment = (p: Settlement) => {
    const o = p.occurrence_id ? s.rows.fixed_occurrences.get(p.occurrence_id) : undefined
    const id = p.debt_id ?? o?.fixed_id ?? p.subscription_id ?? ''
    const name = p.debt_id ? s.rows.debts.get(id)?.description : o ? s.rows.fixed_expenses.get(id)?.name : s.rows.subscriptions.get(id)?.service
    setPay({ source: p.debt_id ? 'debt' : p.occurrence_id ? 'fixed' : 'sub', id, name: name ?? 'Pagamento', category: p.debt_id ? 'Dívida' : p.occurrence_id ? 'Gasto fixo' : 'Assinatura',
      due: p.due_on ?? undefined, expected: o?.amount_cents ?? p.amount_cents, payment: p })
  }
  const payDue = (d: Due) => {
    const debt = d.source === 'debt' && debts.find((x) => x.id === d.id)
    if (debt) setPay({ ...debtTarget(debt, debtState(debt, settlements, today)), expected: d.amount, due: d.due, category: d.category })
    else setPay(dueTarget(d, d.source === 'bill' ? d.amount : undefined))
  }
  const openDue = (d: Due) => {
    if (d.source !== 'sub') return setDetail({ kind: d.source, id: d.id })
    const row = subs.find((x) => x.id === d.id)
    if (row && canWrite) show({ kind: 'sub', row }); else { setTab('lists'); openList('subs') }
  }
  const go = (t: Tab) => { if (list) history.back(); setTab(t); scrollTo(0, 0) }

  const toast = (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[calc(0.75rem+env(safe-area-inset-top))] z-50 flex justify-center px-4">
      {s.notice && <p key={s.notice.id} className="toast glass rounded-3xl px-5 py-3 text-[15px] font-medium">{s.notice.text}</p>}
    </div>
  )

  if (s.user && s.recovering) return <><NewPassword />{toast}</>
  if (!s.user) return <><Auth invited={!!invite} />{toast}</>
  const user = s.user

  // Cada aba tem sua ação principal; adicionar gasto continua a um toque em todas.
  const main: { label: string; icon: typeof Plus; run: () => void; disabled?: boolean } | null =
    tab === 'income' ? { label: 'Adicionar entrada', icon: Plus, run: () => show({ kind: 'income' }) }
      : tab === 'debts' ? { label: 'Adicionar dívida', icon: Plus, run: () => show({ kind: 'debt' }) }
        : tab === 'cards' && cardsView === 'cards' ? { label: 'Adicionar cartão', icon: Plus, run: () => show({ kind: 'card' }) }
        : tab === 'lists' && list === 'subs' ? { label: 'Nova assinatura', icon: Plus, run: () => show({ kind: 'sub' }) }
        : tab === 'lists' && list === 'fixed' ? { label: 'Novo gasto fixo', icon: Plus, run: () => show({ kind: 'fixed' }) }
        : tab === 'lists' && list && list !== 'subs' && list !== 'fixed' ? { label: 'Adicionar item', icon: Plus, run: () => show({ kind: 'item', list }) }
          : null
  const inCart = tab === 'lists' && list === 'essential' ? items.filter((i) => i.list === 'essential' && i.in_cart).length : 0

  let content
  if (!group) content = s.groupsReady && !s.groups.length ? (invite ? <main className="min-h-dvh" /> : <Welcome />) : <Loading online={s.online} />
  else content = (
    <>
      <div className="mx-auto max-w-xl pb-[calc(12rem+env(safe-area-inset-bottom))]">
        <Alerts s={s} />
        {tab === 'expenses' && <Home s={s} user={user} group={group} expenses={expenses} incomes={incomes} parts={parts} bills={bills} billPayments={payments} debts={debts} fixed={fixed} payments={settlements} dues={dues} today={today}
          onDebts={() => go('debts')} onDue={openDue} onPay={canWrite ? payDue : undefined} onEdit={editExpense} onAll={() => go('history')} onBills={() => { setCardsView('invoices'); go('cards') }} onCards={() => { setCardsView('cards'); go('cards') }} />}
        {tab === 'income' && <IncomePage s={s} user={user} incomes={incomes} expenses={expenses} today={today} onEdit={canWrite ? (row) => show({ kind: 'income', row }) : undefined} />}
        {tab === 'history' && <History s={s} user={user} expenses={expenses} today={today} onEdit={canWrite ? editExpense : undefined} />}
        {tab === 'cards' && <CardsPage s={s} group={group} view={cardsView} onView={setCardsView} bills={bills} parts={parts} expenses={expenses} payments={payments} today={today}
          onCard={canWrite ? (row) => show({ kind: 'card', row }) : undefined} onBill={(id) => setDetail({ kind: 'bill', id })} />}
        {tab === 'debts' && <DebtsPage s={s} debts={debts} payments={settlements} today={today} onOpen={(id) => setDetail({ kind: 'debt', id })} />}
        {tab === 'lists' && !list && <ListsPage items={items} subs={subs.length} fixed={fixed.filter((f) => f.active).length} onOpen={openList} />}
        {tab === 'lists' && list === 'wish' && <WishPage s={s} items={items} today={today} onBack={() => history.back()} onEdit={canWrite ? (row) => show({ kind: 'item', list, row }) : undefined} />}
        {tab === 'lists' && list === 'essential' && <EssentialPage s={s} items={items} today={today} onBack={() => history.back()} onEdit={canWrite ? (row) => show({ kind: 'item', list, row }) : undefined} />}
        {tab === 'lists' && list === 'subs' && <SubscriptionsPage s={s} subs={subs} today={today} onBack={() => history.back()} onEdit={canWrite ? (row) => show({ kind: 'sub', row }) : undefined} onPay={canWrite ? setPay : undefined} />}
        {tab === 'lists' && list === 'fixed' && <FixedPage s={s} fixed={fixed} dues={dues} today={today} onBack={() => history.back()} onOpen={(id) => setDetail({ kind: 'fixed', id })} onPay={canWrite ? setPay : undefined} />}
        {tab === 'settings' && <Settings s={s} user={user} group={group} />}
      </div>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10">
        <div className="absolute inset-x-0 bottom-0 -z-10 h-28 bg-linear-to-t from-(--fade) to-transparent" aria-hidden />
        {canWrite && (
          <div className="mx-auto grid max-w-xl justify-items-end gap-2 px-4 pb-3 *:pointer-events-auto">
            {inCart > 0 && <button className="btn glass h-13" onClick={() => show({ kind: 'cart' })}><ShoppingCart size={20} aria-hidden /> Ver carrinho ({inCart})</button>}
            {main ? (
              <div className="flex max-w-full gap-2">
                <button className="btn btn-primary h-13 min-w-0 gap-1.5 px-4 text-base whitespace-nowrap shadow-lg shadow-black/20" onClick={main.run}><main.icon size={21} strokeWidth={2.4} aria-hidden /> {main.label}</button>
                <button className="btn glass h-13 shrink-0 gap-1 px-4 text-base" aria-label="Adicionar gasto" onClick={() => show({ kind: 'expense' })}><Plus size={19} strokeWidth={2.4} aria-hidden /> Gasto</button>
              </div>
            ) : <button className="btn btn-primary h-13 shadow-lg shadow-black/20" onClick={() => show({ kind: 'expense' })}><Plus size={22} strokeWidth={2.4} aria-hidden /> Adicionar gasto</button>}
          </div>
        )}
        <nav aria-label="Principal" className="glass pointer-events-auto mx-2 mb-[max(0.5rem,calc(env(safe-area-inset-bottom)-0.5rem))] rounded-[2rem] p-1 sm:mx-auto sm:max-w-xl">
          <div className="flex justify-between">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => go(id)} aria-current={tab === id ? 'page' : undefined}
                className={`flex h-[3.4rem] flex-auto flex-col items-center justify-center gap-1 rounded-[1.75rem] text-[10px] font-medium tracking-tight transition-colors ${tab === id ? 'bg-sunken text-ink' : 'text-muted'}`}>
                <Icon size={23} strokeWidth={tab === id ? 2.1 : 1.6} aria-hidden />{label}
              </button>
            ))}
          </div>
        </nav>
      </div>
    </>
  )

  const shownBill = detail?.kind === 'bill' ? bills.find((b) => b.id === detail.id) : undefined
  const shownDebt = detail?.kind === 'debt' ? debts.find((d) => d.id === detail.id) : undefined
  const shownFixed = detail?.kind === 'fixed' ? fixed.find((f) => f.id === detail.id) : undefined
  const closeDetail = () => setDetail(null)
  return (
    <>
      {content}
      {group && shownBill && <BillDialog s={s} user={user} bill={shownBill} card={s.cards.find((c) => c.id === shownBill.card_id)} parts={parts.filter((p) => p.invoice_id === shownBill.id)}
        payments={payments.filter((p) => p.invoice_id === shownBill.id)} today={today} canWrite={canWrite} onEdit={canWrite ? editExpense : undefined} onPay={setPay} onClose={closeDetail} />}
      {group && shownDebt && <DebtDialog s={s} debt={shownDebt} payments={settlements} today={today} onPay={canWrite ? setPay : undefined} onEditPayment={canWrite ? editPayment : undefined}
        onEdit={canWrite ? () => show({ kind: 'debt', row: shownDebt }) : undefined} onClose={closeDetail} />}
      {group && shownFixed && <FixedDialog s={s} fixed={shownFixed} dues={dues} payments={settlements} today={today} onPay={canWrite ? setPay : undefined} onEditPayment={canWrite ? editPayment : undefined}
        onEdit={canWrite ? () => show({ kind: 'fixed', row: shownFixed }) : undefined} onClose={closeDetail} />}
      {group && open?.kind === 'expense' && <ExpenseForm expense={open.row} categories={s.categories} cards={s.cards} bills={bills} today={today} onClose={close} />}
      {group && open?.kind === 'income' && <IncomeForm income={open.row} today={today} onClose={close} />}
      {group && open?.kind === 'debt' && <DebtForm s={s} user={user} debt={open.row} onClose={close} />}
      {group && open?.kind === 'fixed' && <FixedForm s={s} user={user} fixed={open.row} today={today} onClose={close} />}
      {group && open?.kind === 'item' && <ItemForm s={s} list={open.list} item={open.row} today={today} onClose={close} />}
      {group && open?.kind === 'sub' && <SubscriptionForm s={s} payments={settlements} onPayment={editPayment} sub={open.row} today={today} onClose={close} />}
      {group && open?.kind === 'card' && <CardForm s={s} group={group} card={open.row} onClose={close} />}
      {group && open?.kind === 'cart' && <CartDialog s={s} items={items} today={today} onClose={close} />}
      {group && pay && <PayDialog s={s} user={user} target={pay} expenses={expenses} payments={settlements} today={today} onClose={() => setPay(null)} />}
      {invite && <JoinDialog code={invite} onClose={closeInvite} onDone={() => go('expenses')} />}
      {toast}
    </>
  )
}

/** Avisos que valem em qualquer aba: sem internet e alterações recusadas pelo servidor. */
function Alerts({ s }: { s: State }) {
  const pending = s.ops.filter((o) => !o.error && o.table !== 'photos').length
  const rejected = s.ops.filter((o) => o.error)
  if (s.online && !rejected.length) return null
  const box = (key: string | number, children: ReactNode, alert = false) => (
    <div key={key} role={alert ? 'alert' : 'status'} className="rounded-2xl bg-warn-bg px-4 py-3 text-[15px] text-warn-ink">{children}</div>
  )
  return (
    <div className="grid grid-cols-1 gap-2 px-4 pt-[calc(1rem+env(safe-area-inset-top))]">
      {!s.online && box('offline', <span className="flex items-center gap-2.5"><CloudOff size={18} className="shrink-0" aria-hidden />
        <span>Sem internet. {pending > 0 && `${pending === 1 ? '1 alteração será enviada' : `${pending} alterações serão enviadas`} quando a conexão voltar.`}</span></span>)}
      {rejected.map((o) => {
        const { description, name, service, amount_cents } = o.values as { description?: string; name?: string; service?: string; amount_cents?: number }
        const what = o.table === 'photos' ? 'Uma foto' : (description ?? name ?? service ?? (o.table === 'invoice_payments' ? 'Pagamento de fatura' : o.table === 'payments' ? 'Pagamento' : 'Uma alteração')) + (amount_cents ? ` (${formatBRL(amount_cents)})` : '')
        return box(o.key!, <>
          <p><strong>{what}</strong>: {o.kind === 'delete' ? 'a exclusão não foi feita.' : 'não foi salvo no grupo.'} {o.error}</p>
          <div className="-mb-2 flex gap-5 font-semibold">
            <button className="h-11" onClick={() => retryOp(o)}>Tentar de novo</button>
            <button className="h-11" onClick={() => discardOp(o)}>Descartar</button>
          </div>
        </>, true)
      })}
    </div>
  )
}

const Loading = ({ online }: { online: boolean }) => (
  <main className="grid min-h-dvh place-content-center justify-items-center gap-3 px-8 text-center text-muted" role="status">
    {online ? <><img src="./icon.svg" alt="" className="size-14 animate-pulse" /><p>Carregando…</p></>
      : <><CloudOff size={32} aria-hidden /><p>Sem internet. Conecte-se uma vez para carregar seus dados neste aparelho.</p></>}
  </main>
)

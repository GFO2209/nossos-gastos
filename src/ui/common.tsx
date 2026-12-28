import { Banknote, Car, CreditCard, QrCode, HeartPulse, House, PartyPopper, Plane, PawPrint, GraduationCap, ShoppingBag, ShoppingCart, Tag, Utensils, Wallet, Wifi, X, type LucideIcon, ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { daysBetween, formatBRL, formatDate, installmentCents, monthLabel, monthOf, type Expense, type Part } from '../lib/logic.ts'
import type { Due } from '../lib/plan.ts'
import type { Card, Member, State } from '../lib/store.ts'

export const ICONS: Record<string, { icon: LucideIcon; label: string }> = {
  cart: { icon: ShoppingCart, label: 'Carrinho' }, food: { icon: Utensils, label: 'Talheres' },
  car: { icon: Car, label: 'Carro' }, home: { icon: House, label: 'Casa' },
  health: { icon: HeartPulse, label: 'Saúde' }, fun: { icon: PartyPopper, label: 'Festa' },
  bag: { icon: ShoppingBag, label: 'Sacola' }, tag: { icon: Tag, label: 'Etiqueta' },
  wifi: { icon: Wifi, label: 'Internet' }, travel: { icon: Plane, label: 'Viagem' },
  pet: { icon: PawPrint, label: 'Animal' }, study: { icon: GraduationCap, label: 'Estudo' },
}
export function CategoryIcon({ name, size = 20 }: { name?: string; size?: number }) {
  const Icon = (ICONS[name ?? ''] ?? ICONS.tag).icon
  return <Icon size={size} strokeWidth={1.9} aria-hidden />
}

export function PaymentIcon({ card, size = 18 }: { card: Card; size?: number }) {
  if (card.kind === 'credit') return <span className="h-4 w-6 shrink-0 rounded-[4px] ring-1 ring-white/50" style={{ background: card.color }} aria-hidden />
  const Icon = { pix: QrCode, cash: Banknote, debit: CreditCard, other: Wallet }[card.kind] ?? Wallet
  return <Icon size={size} strokeWidth={1.9} className="shrink-0" aria-hidden />
}

/** Cor fixa de cada pessoa, pela ordem de entrada no grupo. */
export const memberColor = (members: Member[], id: string) => `var(--m${Math.max(0, members.findIndex((m) => m.id === id)) % 6})`
export const memberName = (members: Member[], id: string) => members.find((m) => m.id === id)?.name ?? 'Integrante'

/** Página com o título grande do iOS. */
export const Page = ({ title, above, back, children }: { title: string; above?: string; back?: ReactNode; children: ReactNode }) => (
  <main className={`px-4 ${back ? 'push pt-[calc(0.5rem+env(safe-area-inset-top))]' : 'pt-[calc(1.5rem+env(safe-area-inset-top))]'}`}>
    {back}
    {above && <p className="truncate pl-1 text-[15px] font-medium text-muted">{above}</p>}
    <h1 className="large-title pb-4 pl-1">{title}</h1>
    {children}
  </main>
)
export const Empty = ({ children }: { children: ReactNode }) => <p className="card mt-1 px-5 py-6 text-muted">{children}</p>
export const MonthHeader = ({ month, today, total }: { month: string; today: string; total: number }) => (
  <header className="flex items-baseline justify-between gap-3 px-4 pb-2">
    <h2 className="text-lg font-bold tracking-tight">{monthLabel(month)} {month < monthOf(today) && <span className="ml-1 text-[15px] font-normal tracking-normal text-muted">Fechado</span>}</h2>
    <span className="money font-semibold">{formatBRL(total)}</span>
  </header>
)

export function Dialog({ title, onClose, children, full }: { title: string; onClose: () => void; children: ReactNode; full?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    if (!d.open) d.showModal()
    // o navegador focaria o botão de fechar; o teclado tem de abrir no campo principal
    d.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])
  const shape = full
    ? 'w-full h-[calc(100dvh-env(safe-area-inset-top)-0.75rem)] max-w-none max-h-none mt-auto mb-0 rounded-t-[1.75rem] sm:h-fit sm:max-h-[92dvh] sm:max-w-md sm:m-auto sm:rounded-[1.75rem]'
    : 'w-full max-w-none sm:max-w-md mt-auto mb-0 sm:m-auto rounded-t-[1.75rem] sm:rounded-[1.75rem] max-h-[88dvh]'
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} className={`bg-bg overflow-y-auto ${shape}`}
      onMouseDown={(e) => { if (!full && e.target === e.currentTarget) onClose() }}>
      <div className="px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <header className="flex items-center justify-between pt-3 pb-1">
          <h2 className="text-xl font-bold tracking-tight">{title}</h2>
          <button type="button" className="icon-btn -mr-2" onClick={onClose} aria-label="Fechar"><span className="grid size-8 place-items-center rounded-full bg-sunken text-muted"><X size={18} strokeWidth={2.6} /></span></button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function Confirm({ title, text, action, danger = true, onConfirm, onClose }: {
  title: string; text: ReactNode; action: string; danger?: boolean
  onConfirm: () => Promise<string | null | void> | void; onClose: () => void
}) {
  const { busy, error, run } = useAction()
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="text-muted pb-5">{text}</div>
      <ErrorText>{error}</ErrorText>
      <div className="grid grid-cols-2 gap-3">
        <button className="btn btn-soft" data-autofocus onClick={onClose}>Cancelar</button>
        <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}
          onClick={() => run(async () => { const e = await onConfirm(); if (!e) onClose(); return e })}>{action}</button>
      </div>
    </Dialog>
  )
}

export const ErrorText = ({ children, id }: { children?: ReactNode; id?: string }) =>
  children ? <p id={id} role="alert" className="py-1.5 pl-1 text-[15px] text-danger">{children}</p> : null

/** Executa uma ação que devolve texto de erro ou nada, controlando "ocupado" e mensagem. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<string | null | void>) => {
    setBusy(true)
    setError(null)
    try { setError((await fn()) ?? null) } catch { setError('Não foi possível concluir. Tente de novo.') }
    setBusy(false)
  }
  return { busy, error, run, setError }
}

export function NameForm({ label, initial = '', placeholder, action, onSave }: {
  label: string; initial?: string; placeholder?: string; action: string; onSave: (name: string) => Promise<string | null | void>
}) {
  const [name, setName] = useState(initial)
  const { busy, error, run } = useAction()
  const submit = (e: FormEvent) => { e.preventDefault(); if (name.trim()) run(() => onSave(name.trim())) }
  return (
    <form onSubmit={submit} className="grid gap-3">
      <label className="grid gap-1.5 text-[15px] font-medium">{label}
        <input className="field" value={name} maxLength={40} required data-autofocus placeholder={placeholder} onChange={(e) => setName(e.target.value)} />
      </label>
      <ErrorText>{error}</ErrorText>
      <button className="btn btn-primary" disabled={busy || !name.trim()}>{action}</button>
    </form>
  )
}

export function ExpenseRow({ expense: e, part, s: { categories, cards, members }, meId, onEdit }: {
  expense: Expense; part?: Part; s: State; meId: string; onEdit?: (e: Expense) => void
}) {
  const category = categories.find((c) => c.id === e.category_id)
  const card = cards.find((c) => c.id === e.card_id)
  const editable = onEdit && e.user_id === meId
  const body = (
    <>
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-sunken text-ink"><CategoryIcon name={category?.icon} size={19} /></span>
      <span className="min-w-0 flex-1 text-left">
        <span className="flex items-baseline justify-between gap-3">
          <span className="font-medium line-clamp-2 break-words">{e.description}</span>
          <span className="money font-semibold">{formatBRL(part?.amount_cents ?? e.amount_cents)}</span>
        </span>
        <span className="mt-0.5 flex justify-between gap-3 text-[15px] text-muted">
          <span className="min-w-0">
            <span className="flex items-baseline gap-1.5">
              <span className="size-2 shrink-0 rounded-full" style={{ background: memberColor(members, e.user_id) }} />
              <span className="min-w-0 break-words">{memberName(members, e.user_id)}{card && ` · ${card.name}`}</span>
            </span>
            {e.installments > 1 && <span className="block">{part ? `Parcela ${part.number} de ${e.installments}` : `${e.installments}x de ${formatBRL(installmentCents(e.amount_cents, e.installments, 2))}`}</span>}
            {category && <span className="block truncate">{category.name}</span>}
          </span>
          <span className="shrink-0 tabular-nums">{e.pending ? 'Aguardando envio' : formatDate(e.spent_on)}</span>
        </span>
      </span>
    </>
  )
  const cls = 'flex w-full items-center gap-3 px-4 py-3'
  return (
    <li className="border-b border-line last:border-0">
      {editable
        ? <button className={`${cls} active:bg-sunken`} onClick={() => onEdit(e)} aria-label={`Editar ${e.description}, ${formatBRL(e.amount_cents)}`}>{body}</button>
        : <div className={cls}>{body}</div>}
    </li>
  )
}

export const Progress = ({ percent, label, className = '' }: { percent: number; label: string; className?: string }) => (
  <span className={`block h-2 overflow-hidden rounded-full bg-sunken ${className}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
    <span className="block h-full rounded-full bg-good transition-[width] duration-500" style={{ width: `${percent}%` }} />
  </span>
)

/** Data e situação: verde pago, amarelo próximo, vermelho atrasado. Sempre com texto, não só cor. */
export function DueTag({ due: d, today }: { due: Due; today: string }) {
  const n = daysBetween(today, d.due)
  const text = d.status === 'paid' ? `Pago, ${n < 0 ? 'venceu' : 'vence'} ${n === 0 ? 'hoje' : `em ${formatDate(d.due)}`}` : n < 0 ? `Atrasado desde ${formatDate(d.due)}` : n === 0 ? 'Vence hoje' : n === 1 ? 'Vence amanhã' : `Vence em ${formatDate(d.due)}`
  const cls = d.status === 'paid' ? 'text-good' : d.status === 'late' ? 'text-danger' : n <= 2 ? 'text-soon' : 'text-muted'
  return <span className={`block text-[15px] ${cls}`}>{text}</span>
}
export const PayButton = ({ name, onClick }: { name: string; onClick: () => void }) => (
  <button className="mr-3 h-11 shrink-0 rounded-full bg-sunken px-4 text-[15px] font-semibold text-accent" aria-label={`Pagar ${name}`} onClick={onClick}>Pagar</button>
)

/** Seção que abre e fecha; o aparelho lembra a escolha. */
export function Fold({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) {
  const key = `nossos-gastos-secao-${id}`
  return (
    <details className="fold mt-5" data-testid={`sec-${id}`} open={localStorage.getItem(key) !== 'off'} onToggle={(e) => localStorage.setItem(key, e.currentTarget.open ? 'on' : 'off')}>
      <summary><span className="min-w-0 flex-1">{title}</span>{aside && <span className="money text-base font-semibold">{aside}</span>}<ChevronRight size={20} className="fold-mark shrink-0 text-muted transition-transform" aria-hidden /></summary>
      <div>{children}</div>
    </details>
  )
}

/** Data de hoje que se atualiza sozinha na virada do dia (e do mês). */
export function useToday(iso: () => string): string {
  const [today, setToday] = useState(iso)
  useEffect(() => {
    const check = () => setToday(iso())
    check()
    const t = setInterval(check, 15_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check) }
  }, [iso])
  return today
}

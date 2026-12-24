import { Car, HeartPulse, House, PartyPopper, Plane, PawPrint, GraduationCap, ShoppingBag, ShoppingCart, Tag, Utensils, Wifi, X, type LucideIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { formatBRL, formatDate, type Expense } from '../lib/logic.ts'
import type { Category, Member } from '../lib/store.ts'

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

/** Cor fixa de cada pessoa, pela ordem de entrada no grupo. */
export const memberColor = (members: Member[], id: string) => `var(--m${Math.max(0, members.findIndex((m) => m.id === id)) % 6})`
export const memberName = (members: Member[], id: string) => members.find((m) => m.id === id)?.name ?? 'Integrante'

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
    ? 'w-full h-dvh max-w-none max-h-none sm:h-fit sm:max-h-[92dvh] sm:max-w-md sm:m-auto sm:rounded-3xl'
    : 'w-full max-w-none sm:max-w-md mt-auto mb-0 sm:m-auto rounded-t-3xl sm:rounded-3xl max-h-[88dvh]'
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} className={`bg-bg overflow-y-auto ${shape}`}
      onMouseDown={(e) => { if (!full && e.target === e.currentTarget) onClose() }}>
      <div className="px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]" style={full ? { paddingTop: 'env(safe-area-inset-top)' } : undefined}>
        <header className="flex items-center justify-between pt-3 pb-1">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" className="icon-btn -mr-2 text-muted" onClick={onClose} aria-label="Fechar"><X size={22} /></button>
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
  children ? <p id={id} role="alert" className="text-sm text-danger py-1.5">{children}</p> : null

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
      <label className="grid gap-1.5 text-sm font-medium">{label}
        <input className="field" value={name} maxLength={40} required data-autofocus placeholder={placeholder} onChange={(e) => setName(e.target.value)} />
      </label>
      <ErrorText>{error}</ErrorText>
      <button className="btn btn-primary" disabled={busy || !name.trim()}>{action}</button>
    </form>
  )
}

export function ExpenseRow({ expense: e, categories, members, meId, onEdit }: {
  expense: Expense; categories: Category[]; members: Member[]; meId: string; onEdit?: (e: Expense) => void
}) {
  const category = categories.find((c) => c.id === e.category_id)
  const editable = onEdit && e.user_id === meId
  const body = (
    <>
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-sunken text-ink"><CategoryIcon name={category?.icon} size={19} /></span>
      <span className="min-w-0 flex-1 text-left">
        <span className="flex items-baseline justify-between gap-3">
          <span className="font-medium line-clamp-2 break-words">{e.description}</span>
          <span className="money font-semibold">{formatBRL(e.amount_cents)}</span>
        </span>
        <span className="mt-0.5 flex justify-between gap-3 text-sm text-muted">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="size-2 shrink-0 rounded-full" style={{ background: memberColor(members, e.user_id) }} />
            <span className="truncate">{memberName(members, e.user_id)}{category && ` · ${category.name}`}</span>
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

/** Data de hoje que se atualiza sozinha na virada do dia (e do mês). */
export function useToday(iso: () => string): string {
  const [today, setToday] = useState(iso)
  useEffect(() => {
    const check = () => setToday(iso())
    const t = setInterval(check, 15_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check) }
  }, [iso])
  return today
}

// Dívidas, recorrências e próximos compromissos. Regras puras: sem React nem rede.
import {
  addMonths, daysBetween, installmentCents, nextPayment,
  type Bill, type Debt, type Fixed, type Occurrence, type Part, type Settlement, type Subscription, type Unit,
} from './logic.ts'

export const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10)

// ---------------------------------------------------------------- Recorrência

export const REPEATS: { id: string; label: string; every: number; unit: Unit }[] = [
  { id: 'weekly', label: 'Semanal', every: 7, unit: 'day' }, { id: 'biweekly', label: 'Quinzenal', every: 15, unit: 'day' },
  { id: 'monthly', label: 'Mensal', every: 1, unit: 'month' }, { id: 'bimonthly', label: 'Bimestral', every: 2, unit: 'month' },
  { id: 'quarterly', label: 'Trimestral', every: 3, unit: 'month' }, { id: 'semiannual', label: 'Semestral', every: 6, unit: 'month' },
  { id: 'yearly', label: 'Anual', every: 12, unit: 'month' },
]
export const repeatLabel = (every: number, unit: Unit) =>
  REPEATS.find((r) => r.every === every && r.unit === unit)?.label
  ?? `A cada ${every} ${unit === 'day' ? (every === 1 ? 'dia' : 'dias') : every === 1 ? 'mês' : 'meses'}`
/** k-ésimo vencimento a partir do primeiro (k = 0), igual ao banco. */
export const dueAt = (first: string, every: number, unit: Unit, k: number) => (unit === 'day' ? addDays(first, every * k) : addMonths(first, every * k))
/** Quanto os gastos fixos ativos pesam por mês, em média. */
export const fixedPerMonth = (list: Fixed[]) =>
  Math.round(list.filter((f) => f.active).reduce((t, f) => t + (f.unit === 'month' ? f.amount_cents / f.every : (f.amount_cents * 365.25) / 12 / f.every), 0))

// ---------------------------------------------------------------- Dívidas

export type DebtStatus = 'new' | 'ongoing' | 'pending' | 'late' | 'settled'
/** number 0 é a entrada. */
export interface Parcel { number: number; due: string | null; amount: number; missing: number }
export interface DebtState {
  value: number // o que vale hoje: acordo, se houver, ou valor original
  paid: number
  discount: number
  rest: number
  percent: number // uma casa decimal
  count: number
  done: number // parcelas cobertas, sem contar a entrada
  parcels: Parcel[]
  next: Parcel | null
  status: DebtStatus
}

export const debtValue = (d: Debt) => (d.negotiated ? d.negotiated_cents ?? d.amount_cents : d.amount_cents ?? d.negotiated_cents) ?? 0

function parcelsOf(d: Debt, value: number): Omit<Parcel, 'missing'>[] {
  if (!d.negotiated) return []
  const entry = Math.min(d.down_payment_cents ?? 0, value)
  const list: Omit<Parcel, 'missing'>[] = entry ? [{ number: 0, due: d.down_payment_on ?? null, amount: entry }] : []
  const count = d.installments || (d.first_due_on ? 1 : 0)
  let left = value - entry
  for (let i = 1; i <= count; i++) {
    // parcela informada: a última acerta a diferença com o total do acordo
    const amount = d.installment_cents ? (i === count ? left : Math.min(left, d.installment_cents)) : installmentCents(value - entry, count, i)
    left -= amount
    list.push({ number: i, due: d.first_due_on ? dueAt(d.first_due_on, d.every ?? 1, d.unit ?? 'month', i - 1) : null, amount })
  }
  return list
}

/** Tudo sai dos valores pagos. O dinheiro cobre as parcelas em ordem, então vale para parcial e antecipado. */
export function debtState(d: Debt, payments: Settlement[], today: string): DebtState {
  const mine = payments.filter((p) => p.debt_id === d.id)
  const value = debtValue(d)
  const paid = (d.prior_paid_cents ?? 0) + mine.reduce((t, p) => t + p.amount_cents, 0)
  const discount = mine.reduce((t, p) => t + p.discount_cents, 0)
  const rest = Math.max(0, value - paid - discount)
  let cover = paid + discount
  const parcels = parcelsOf(d, value).map((p) => {
    const used = Math.min(cover, p.amount)
    cover -= used
    return { ...p, missing: p.amount - used }
  })
  const open = parcels.filter((p) => p.missing > 0)
  const due = value - discount
  const percent = !rest ? 100 : due > 0 ? Math.min(99.9, Math.round((paid / due) * 1000) / 10) : 0
  const status: DebtStatus = !rest ? 'settled'
    : open.some((p) => p.due && p.due < today) ? 'late'
      : open.some((p) => p.due && daysBetween(today, p.due) <= 7) ? 'pending'
        : paid + discount > 0 ? 'ongoing' : 'new'
  return { value, paid, discount, rest, percent, count: parcels.filter((p) => p.number).length, done: parcels.filter((p) => p.number && !p.missing).length, parcels, next: open[0] ?? null, status }
}

// ---------------------------------------------------------------- Compromissos

export type DueStatus = 'paid' | 'soon' | 'late'
export interface Due {
  key: string
  source: 'bill' | 'debt' | 'fixed' | 'sub'
  id: string // fatura, dívida, gasto fixo ou assinatura
  occurrence?: string
  name: string
  category: string
  amount: number
  due: string
  responsible: string | null // id de integrante
  holder?: string // titular do cartão
  card_id?: string | null
  onCard: boolean // vai cobrado no cartão: o dinheiro sai na fatura, não aqui
  status: DueStatus
}

/** Cada compromisso tem uma origem só: compras no cartão, à vista ou parceladas, aparecem apenas pela fatura. */
export function toDues({ bills, debts, fixed, occurrences, subs, payments, cards, today }: {
  bills: Bill[]; debts: Debt[]; fixed: Fixed[]; occurrences: Occurrence[]; subs: Subscription[]; payments: Settlement[]
  cards: { id: string; name: string; kind: string; holder: string }[]; today: string
}): Due[] {
  const out: Due[] = []
  const status = (paid: boolean, due: string): DueStatus => (paid ? 'paid' : due < today ? 'late' : 'soon')
  const isCredit = (id: string | null) => !!id && cards.some((c) => c.id === id && c.kind === 'credit')

  for (const b of bills) {
    if (!b.total || (!b.rest && !b.paid)) continue
    const card = cards.find((c) => c.id === b.card_id)
    out.push({ key: `bill:${b.id}`, source: 'bill', id: b.id, name: `Fatura ${card?.name ?? 'do cartão'}`, category: 'Fatura de cartão', amount: b.rest || b.total, due: b.due_on, responsible: null, holder: card?.holder, onCard: false, status: status(!b.rest, b.due_on) })
  }
  for (const d of debts) {
    for (const p of debtState(d, payments, today).parcels)
      if (p.due) out.push({ key: `debt:${d.id}:${p.number}`, source: 'debt', id: d.id, name: d.description, category: p.number ? `Dívida, parcela ${p.number}` : 'Dívida, entrada', amount: p.missing || p.amount, due: p.due, responsible: d.responsible_id ?? null, onCard: false, status: status(!p.missing, p.due) })
  }
  const paidOccurrence = new Map(payments.filter((p) => p.occurrence_id).map((p) => [p.occurrence_id, p]))
  for (const o of occurrences) {
    const f = fixed.find((x) => x.id === o.fixed_id)
    const p = paidOccurrence.get(o.id)
    if (o.canceled || (!f && !p)) continue
    out.push({ key: `fixed:${o.id}`, source: 'fixed', id: o.fixed_id, occurrence: o.id, name: f?.name ?? 'Gasto fixo excluído', category: f?.category ?? 'Gasto fixo', amount: p?.amount_cents ?? o.amount_cents, due: o.due_on, responsible: f?.responsible_id ?? null, card_id: f?.card_id, onCard: isCredit(p ? p.card_id : f?.card_id ?? null), status: status(!!p, o.due_on) })
  }
  for (const s of subs)
    out.push({ key: `sub:${s.id}:${nextPayment(s)}`, source: 'sub', id: s.id, name: s.service, category: 'Assinatura', amount: s.amount_cents, due: nextPayment(s), responsible: s.user_id, onCard: false, status: status(false, nextPayment(s)) })
  for (const p of payments) {
    const s = p.subscription_id && p.due_on && subs.find((x) => x.id === p.subscription_id)
    // aguardando envio, a assinatura ainda aponta para este vencimento: fica só o pago
    if (!s) continue
    const key = `sub:${s.id}:${p.due_on}`
    const i = out.findIndex((x) => x.key === key)
    if (i >= 0) out.splice(i, 1)
    out.push({ key, source: 'sub', id: s.id, name: s.service, category: 'Assinatura', amount: p.amount_cents, due: p.due_on!, responsible: s.user_id, onCard: isCredit(p.card_id), status: 'paid' })
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name, 'pt-BR'))
}

/** Hoje e os `days` dias corridos seguintes; atrasados à parte. Cobrança no cartão não soma: será paga na fatura. */
export function upcoming(dues: Due[], today: string, days = 2) {
  const limit = addDays(today, days)
  const list = dues.filter((d) => d.due >= today && d.due <= limit)
  const late = dues.filter((d) => d.status === 'late')
  const sum = (l: Due[]) => l.reduce((t, d) => t + (d.status === 'paid' || d.onCard ? 0 : d.amount), 0)
  return { list, late, total: sum(list), lateTotal: sum(late) }
}

/** Parcelas de compras que ainda vão entrar em faturas depois da atual. Já fazem parte do total das faturas. */
export function futureParts(parts: Part[], bills: Bill[], today: string): Part[] {
  const current = new Map<string, Bill>()
  for (const b of bills) if (b.buys_until >= today && (!current.has(b.card_id) || b.buys_until < current.get(b.card_id)!.buys_until)) current.set(b.card_id, b)
  const later = new Set(bills.filter((b) => b.buys_until >= today && b.rest > 0 && current.get(b.card_id)?.id !== b.id).map((b) => b.id))
  return parts.filter((p) => p.expense.installments > 1 && later.has(p.invoice_id))
}

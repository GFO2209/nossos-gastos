// Regras puras do app: dinheiro, datas, totais e fila offline. Sem React nem rede.

export type Role = 'admin' | 'member' | 'viewer'

export interface Expense {
  id: string
  group_id: string
  user_id: string
  amount_cents: number
  description: string
  category_id: string | null
  spent_on: string // AAAA-MM-DD
  created_at: string
  updated_at: string
  deleted_at: string | null
  pending?: boolean // ainda não confirmado pelo servidor
}

export type ExpenseInput = Pick<Expense, 'amount_cents' | 'description' | 'category_id' | 'spent_on'>

/** Alteração feita neste aparelho que ainda precisa chegar ao servidor. */
export interface Op {
  key?: number
  userId: string
  groupId: string
  expenseId: string
  kind: 'insert' | 'update' | 'delete'
  input?: ExpenseInput
  at: string
  error?: string // recusado pelo servidor; aguarda decisão da pessoa
}

// ---------------------------------------------------------------- Dinheiro

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const dec = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const MAX_CENTS = 9_999_999_999

export const formatBRL = (cents: number) => brl.format(cents / 100)
export const formatAmount = (cents: number) => dec.format(cents / 100)
/** Digitação no estilo dos apps de banco: os dígitos entram pelos centavos. */
export function digitsToCents(text: string): number {
  const digits = text.replace(/\D/g, '').replace(/^0+/, '').slice(0, 10)
  return digits ? Number(digits) : 0
}

// ---------------------------------------------------------------- Datas

const pad = (n: number) => String(n).padStart(2, '0')
/** Data local do aparelho (não UTC: às 22h no Brasil já é "amanhã" em UTC). */
export const isoDate = (d: Date = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const monthOf = (iso: string) => iso.slice(0, 7)

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
export const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`

export const formatDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

export function formatMoment(ts: string, now: Date = new Date()): string {
  const d = new Date(ts)
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (isoDate(d) === isoDate(now)) return `hoje às ${time}`
  if (isoDate(d) === isoDate(yesterday)) return `ontem às ${time}`
  return `${formatDate(isoDate(d))} às ${time}`
}

export function validateExpense(e: ExpenseInput, today = isoDate()): Partial<Record<'amount' | 'description' | 'date', string>> {
  const errors: ReturnType<typeof validateExpense> = {}
  if (!Number.isInteger(e.amount_cents) || e.amount_cents < 1) errors.amount = 'Digite o valor do gasto.'
  else if (e.amount_cents > MAX_CENTS) errors.amount = 'Valor alto demais.'
  if (!e.description.trim()) errors.description = 'Escreva com o que foi o gasto.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.spent_on) || e.spent_on < '2000-01-01') errors.date = 'Escolha uma data válida.'
  else if (e.spent_on > today) errors.date = 'A data não pode estar no futuro.'
  return errors
}

// ---------------------------------------------------------------- Sincronização

/** Junta linhas do servidor às locais. Cada id existe uma única vez; vence a versão mais nova. */
export function mergeRows(current: ReadonlyMap<string, Expense>, incoming: Expense[]): Map<string, Expense> {
  const next = new Map(current)
  for (const row of incoming) {
    const old = next.get(row.id)
    if (!old || Date.parse(row.updated_at) >= Date.parse(old.updated_at)) next.set(row.id, row)
  }
  return next
}

/** O que a tela mostra: dados do servidor + alterações locais ainda na fila. */
export function visibleExpenses(rows: ReadonlyMap<string, Expense>, ops: Op[]): Expense[] {
  const view = new Map(rows)
  for (const op of ops) {
    if (op.error) continue
    const row = view.get(op.expenseId)
    if (op.kind === 'insert') {
      if (!row && op.input)
        view.set(op.expenseId, {
          id: op.expenseId, group_id: op.groupId, user_id: op.userId, ...op.input,
          created_at: op.at, updated_at: op.at, deleted_at: null, pending: true,
        })
    } else if (op.kind === 'update') {
      if (row) view.set(op.expenseId, { ...row, ...op.input, pending: true })
    } else {
      view.delete(op.expenseId)
    }
  }
  return [...view.values()]
    .filter((e) => !e.deleted_at)
    .sort((a, b) =>
      a.spent_on !== b.spent_on
        ? (a.spent_on < b.spent_on ? 1 : -1)
        : Date.parse(b.created_at) - Date.parse(a.created_at) || (a.id < b.id ? 1 : -1))
}

export const sumCents = (list: Expense[]) => list.reduce((t, e) => t + e.amount_cents, 0)

export function totalsByUser(list: Expense[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const e of list) m.set(e.user_id, (m.get(e.user_id) ?? 0) + e.amount_cents)
  return m
}

export interface Filters { text: string; user: string; category: string; from: string; to: string }

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export function filterExpenses(list: Expense[], f: Filters): Expense[] {
  const text = plain(f.text.trim())
  return list.filter((e) =>
    (!text || plain(e.description).includes(text)) &&
    (!f.user || e.user_id === f.user) &&
    (!f.category || (f.category === 'none' ? !e.category_id : e.category_id === f.category)) &&
    (!f.from || e.spent_on >= f.from) &&
    (!f.to || e.spent_on <= f.to))
}

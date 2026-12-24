// Regras puras do app: dinheiro, datas, totais e fila offline. Sem React nem rede.

export type Role = 'admin' | 'member' | 'viewer'

/** Campos comuns a tudo que o grupo registra. */
export interface Row {
  id: string
  group_id: string
  user_id: string
  created_at: string
  updated_at: string
  deleted_at: string | null
  pending?: boolean // ainda não confirmado pelo servidor
}
export interface Expense extends Row {
  amount_cents: number
  description: string
  category_id: string | null
  card_id: string | null
  spent_on: string // AAAA-MM-DD
}
export interface Income extends Row { amount_cents: number; description: string; received_on: string }
export interface Debt extends Row { amount_cents: number; description: string; negotiated: boolean; terms: string }
export interface Item extends Row {
  list: 'wish' | 'essential'
  name: string
  photo_id: string | null
  added_on: string
  last_bought_on: string | null
  in_cart: boolean
}
export interface Tables { expenses: Expense; incomes: Income; debts: Debt; items: Item }
export type Table = keyof Tables
export const TABLES: Table[] = ['expenses', 'incomes', 'debts', 'items']

export type ExpenseInput = Pick<Expense, 'amount_cents' | 'description' | 'category_id' | 'card_id' | 'spent_on'>

/** Alteração feita neste aparelho que ainda precisa chegar ao servidor. */
export interface Op {
  key?: number
  userId: string
  groupId: string
  table: Table | 'photos'
  id: string // id da linha
  kind: 'insert' | 'update' | 'delete'
  values: Record<string, unknown>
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

export function validateExpense(e: Pick<ExpenseInput, 'amount_cents' | 'description' | 'spent_on'>, today = isoDate()): Partial<Record<'amount' | 'description' | 'date', string>> {
  const errors: ReturnType<typeof validateExpense> = {}
  if (!Number.isInteger(e.amount_cents) || e.amount_cents < 1) errors.amount = 'Digite o valor.'
  else if (e.amount_cents > MAX_CENTS) errors.amount = 'Valor alto demais.'
  if (!e.description.trim()) errors.description = 'Escreva uma descrição.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.spent_on) || e.spent_on < '2000-01-01') errors.date = 'Escolha uma data válida.'
  else if (e.spent_on > today) errors.date = 'A data não pode estar no futuro.'
  return errors
}

// ---------------------------------------------------------------- Sincronização

/** Junta linhas do servidor às locais. Cada id existe uma única vez; vence a versão mais nova. */
export function mergeRows<T extends Row>(current: ReadonlyMap<string, T>, incoming: T[]): Map<string, T> {
  const next = new Map(current)
  for (const row of incoming) {
    const old = next.get(row.id)
    if (!old || Date.parse(row.updated_at) >= Date.parse(old.updated_at)) next.set(row.id, row)
  }
  return next
}

const DEFAULTS: { [K in Table]: Partial<Tables[K]> } = {
  expenses: { category_id: null, card_id: null },
  incomes: {},
  debts: { negotiated: false, terms: '' },
  items: { photo_id: null, last_bought_on: null, in_cart: false },
}

/** O que a tela mostra: dados do servidor + alterações locais ainda na fila, sem os excluídos. */
export function applyOps<K extends Table>(table: K, rows: ReadonlyMap<string, Tables[K]>, ops: Op[]): Tables[K][] {
  const view = new Map(rows)
  for (const op of ops) {
    if (op.error || op.table !== table) continue
    const row = view.get(op.id)
    if (op.kind === 'insert') {
      if (!row)
        view.set(op.id, {
          ...DEFAULTS[table], id: op.id, group_id: op.groupId, user_id: op.userId, ...op.values,
          created_at: op.at, updated_at: op.at, deleted_at: null, pending: true,
        } as unknown as Tables[K])
    } else if (op.kind === 'update') {
      if (row) view.set(op.id, { ...row, ...op.values, pending: true })
    } else {
      view.delete(op.id)
    }
  }
  return [...view.values()].filter((r) => !r.deleted_at)
}

const byCreated = (a: Row, b: Row) => Date.parse(b.created_at) - Date.parse(a.created_at) || (a.id < b.id ? 1 : -1)
/** Do mais recente ao mais antigo, pela data informada. */
export const newestFirst = <T extends Row>(list: T[], date: (r: T) => string): T[] =>
  [...list].sort((a, b) => (date(a) !== date(b) ? (date(a) < date(b) ? 1 : -1) : byCreated(a, b)))
export const visibleExpenses = (rows: ReadonlyMap<string, Expense>, ops: Op[]) =>
  newestFirst(applyOps('expenses', rows, ops), (e) => e.spent_on)

/** Wishlist: quem espera há mais tempo aparece primeiro. */
export const oldestFirst = (list: Item[]) =>
  [...list].sort((a, b) => (a.added_on !== b.added_on ? (a.added_on < b.added_on ? -1 : 1) : -byCreated(a, b)))

/** Só o que mudou: duas pessoas podem editar campos diferentes sem uma desfazer a outra. */
export function changes<T extends object>(before: T, after: Partial<T>): Partial<T> {
  return Object.fromEntries(Object.entries(after).filter(([k, v]) => before[k as keyof T] !== v)) as Partial<T>
}

/** Separa por mês, mantendo a ordem recebida. */
export function byMonth<T>(list: T[], date: (r: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>()
  for (const r of list) {
    const k = monthOf(date(r))
    if (!m.has(k)) m.set(k, [])
    m.get(k)!.push(r)
  }
  return [...m]
}

/** "hoje", "ontem", "há 3 dias", "há 2 meses"… */
export function timeSince(iso: string, today = isoDate()): string {
  const days = Math.round((Date.parse(today) - Date.parse(iso)) / 864e5)
  if (days <= 0) return 'hoje'
  if (days === 1) return 'ontem'
  if (days < 31) return `há ${days} dias`
  const [y, m, d] = iso.split('-').map(Number)
  const [ty, tm, td] = today.split('-').map(Number)
  const months = Math.max(1, (ty - y) * 12 + tm - m - (td < d ? 1 : 0))
  if (months < 12) return months === 1 ? 'há 1 mês' : `há ${months} meses`
  const years = Math.floor(months / 12)
  return years === 1 ? 'há 1 ano' : `há ${years} anos`
}

export const sumCents = (list: { amount_cents: number }[]) => list.reduce((t, e) => t + e.amount_cents, 0)

export function totalsByUser(list: Expense[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const e of list) m.set(e.user_id, (m.get(e.user_id) ?? 0) + e.amount_cents)
  return m
}

export interface Filters { text: string; user: string; category: string; card: string; from: string; to: string }

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export function filterExpenses(list: Expense[], f: Filters): Expense[] {
  const text = plain(f.text.trim())
  return list.filter((e) =>
    (!text || plain(e.description).includes(text)) &&
    (!f.user || e.user_id === f.user) &&
    (!f.category || (f.category === 'none' ? !e.category_id : e.category_id === f.category)) &&
    (!f.card || (f.card === 'none' ? !e.card_id : e.card_id === f.card)) &&
    (!f.from || e.spent_on >= f.from) &&
    (!f.to || e.spent_on <= f.to))
}

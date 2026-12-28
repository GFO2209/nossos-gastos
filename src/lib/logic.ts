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
  installments: number
  paid_installments: number // já quitadas quando a compra entrou no app
  invoice_id: string | null // da primeira parcela; definido pelo servidor
  invoice_ids: (string | null)[] // de cada parcela, na ordem
  import_id?: string | null
  import_key?: string | null
}
export interface Income extends Row { amount_cents: number; description: string; received_on: string }
export type Unit = 'day' | 'month'
export interface Debt extends Row {
  amount_cents: number | null // valor original; pode ser desconhecido num acordo
  description: string; negotiated: boolean; terms: string
  bank: string // credor
  negotiated_cents: number | null // valor do acordo
  installments: number | null
  paid_installments: number // versão anterior do app; hoje valem os pagamentos registrados
  prior_paid_cents: number // já pago antes de registrar aqui
  down_payment_cents: number
  down_payment_on: string | null
  installment_cents: number | null // nulo: divisão igual
  first_due_on: string | null
  every: number
  unit: Unit
  responsible_id: string | null
}
export interface Fixed extends Row {
  name: string; description: string; amount_cents: number; category: string
  first_due_on: string; every: number; unit: Unit; starts_on: string; ends_on: string | null
  responsible_id: string | null; card_id: string | null; notes: string; active: boolean
}
/** Só leitura, menos `canceled`: os vencimentos são gerados no banco. */
export interface Occurrence extends Row { fixed_id: string; due_on: string; amount_cents: number; canceled: boolean }
/** Pagamento confirmado de dívida, gasto fixo ou assinatura. */
export interface Settlement extends Row {
  debt_id: string | null; occurrence_id: string | null; subscription_id: string | null
  due_on: string | null; amount_cents: number; discount_cents: number; paid_on: string
  payer_id: string | null; card_id: string | null; note: string
  launch: boolean; expense_id: string | null; repeat_ok: boolean
}
export interface ImportRow extends Row {
  card_id: string; invoice_id: string; file_name: string; file_hash: string; issuer: string; holder: string; total_cents: number | null
  created_count: number; skipped_count: number; moved_count: number; undone_by: string | null; undone_at: string | null
}
export interface Item extends Row {
  list: 'wish' | 'essential'
  name: string
  photo_id: string | null
  added_on: string
  last_bought_on: string | null
  in_cart: boolean
}
export type Period = 'monthly' | 'semiannual' | 'yearly'
export interface Subscription extends Row { service: string; period: Period; last_paid_on: string; amount_cents: number; next_due_on: string | null }
export interface Payment extends Row {
  invoice_id: string; amount_cents: number; paid_on: string
  kind: 'payment' | 'credit'; payer_id: string | null; card_id: string | null; note: string; import_id: string | null
}
/** Só leitura: datas e vínculos são calculados no banco. Não tem autor (user_id vem vazio). */
export interface Invoice extends Row {
  card_id: string
  ref_month: string
  closes_on: string
  buys_until: string // último dia de compra que entra nela
  due_original: string
  due_on: string // em dia útil
  due_reason: string
}
export interface Tables { expenses: Expense; incomes: Income; debts: Debt; items: Item; subscriptions: Subscription; invoices: Invoice; invoice_payments: Payment
  fixed_expenses: Fixed; fixed_occurrences: Occurrence; payments: Settlement; invoice_imports: ImportRow
}
export type Table = keyof Tables
export const TABLES: Table[] = ['expenses', 'incomes', 'debts', 'items', 'subscriptions', 'invoices', 'invoice_payments', 'fixed_expenses', 'fixed_occurrences', 'payments', 'invoice_imports']

export type ExpenseInput = Pick<Expense, 'amount_cents' | 'description' | 'category_id' | 'card_id' | 'spent_on'> & Partial<Pick<Expense, 'installments' | 'paid_installments'>>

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
/** Hoje no fuso do grupo: os dois aparelhos viram o dia juntos, mesmo em viagem. */
export const todayIn = (timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5)
/** Soma meses; dia 31 em mês curto vira o último dia do mês. */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + n, 0))
  return `${last.toISOString().slice(0, 8)}${pad(Math.min(d, last.getUTCDate()))}`
}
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
  expenses: { category_id: null, card_id: null, installments: 1, paid_installments: 0, invoice_id: null, invoice_ids: [] },
  incomes: {},
  debts: { negotiated: false, terms: '', bank: '', negotiated_cents: null, installments: null, paid_installments: 0, prior_paid_cents: 0,
    down_payment_cents: 0, down_payment_on: null, installment_cents: null, first_due_on: null, every: 1, unit: 'month', responsible_id: null },
  items: { photo_id: null, last_bought_on: null, in_cart: false },
  subscriptions: { next_due_on: null }, invoices: {}, invoice_payments: { kind: 'payment', payer_id: null, card_id: null, note: '' },
  fixed_expenses: { active: true }, fixed_occurrences: {}, invoice_imports: {},
  payments: { debt_id: null, occurrence_id: null, subscription_id: null, due_on: null, discount_cents: 0, payer_id: null, card_id: null, note: '', launch: false, expense_id: null },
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

// ---------------------------------------------------------------- Faturas

/**
 * Fatura em que o servidor vai pôr uma compra: a primeira que ainda aceita compras no dia.
 * Nulo quando ela ainda não existe neste aparelho (compra antiga): o servidor cria ao salvar.
 */
export function findInvoice<T extends Invoice>(invoices: T[], cardId: string | null, date: string): T | null {
  const list = invoices.filter((v) => v.card_id === cardId).sort((a, b) => (a.buys_until < b.buys_until ? -1 : 1))
  const i = list.findIndex((v) => v.buys_until >= date)
  if (i < 0) return null
  const before = list[i - 1]
  const complete = before && addMonths(before.ref_month, 1) === list[i].ref_month
  // fechamentos seguidos ficam sempre a mais de 20 dias um do outro
  return complete || daysBetween(date, list[i].buys_until) < 20 ? list[i] : null
}

/** Enquanto a compra espera envio, mostra a fatura prevista. */
export const withInvoice = (e: Expense, server: Expense | undefined, invoices: Invoice[]): Expense =>
  !e.pending || (server && (['card_id', 'spent_on', 'installments', 'paid_installments'] as const).every((k) => server[k] === e[k])) ? e
    : { ...e, ...predict(e, server && server.card_id === e.card_id && server.spent_on === e.spent_on ? server.invoice_id : null, invoices) }

function predict(e: Expense, firstId: string | null, invoices: Invoice[]): Pick<Expense, 'invoice_id' | 'invoice_ids'> {
  const first = invoices.find((v) => v.id === firstId) ?? findInvoice(invoices, e.card_id, e.spent_on)
  if (!first) return { invoice_id: null, invoice_ids: [] }
  const ids = Array.from({ length: e.installments }, (_, i) => {
    const month = addMonths(first.ref_month, i)
    return i < e.paid_installments ? null : invoices.find((v) => v.card_id === e.card_id && v.ref_month === month)?.id ?? null
  })
  return { invoice_id: first.id, invoice_ids: ids }
}

/** Valor da parcela i (a partir de 1). Os centavos que sobram ficam na primeira, como no banco. */
export const installmentCents = (total: number, n: number, i: number) => Math.floor(total / n) + (i === 1 ? total % n : 0)

export interface Part { expense: Expense; invoice_id: string; number: number; amount_cents: number }
export const toParts = (expenses: Expense[]): Part[] =>
  expenses.flatMap((expense) => {
    // cópia local anterior às parcelas só tem invoice_id
    const ids = expense.invoice_ids ?? [expense.invoice_id]
    return ids.flatMap((invoice_id, i) => (invoice_id
      ? [{ expense, invoice_id, number: i + 1, amount_cents: installmentCents(expense.amount_cents, expense.installments ?? 1, i + 1) }] : []))
  })

export type InvoiceStatus = 'open' | 'closed' | 'overdue' | 'paid'
export interface Bill extends Invoice { total: number; paid: number; rest: number; status: InvoiceStatus }

export function toBills(invoices: Invoice[], parts: Part[], payments: Payment[], today: string): Bill[] {
  const sum = <T extends { amount_cents: number; invoice_id: string | null }>(list: T[]) => {
    const m = new Map<string, number>()
    for (const r of list) if (r.invoice_id) m.set(r.invoice_id, (m.get(r.invoice_id) ?? 0) + r.amount_cents)
    return m
  }
  const spent = sum(parts), settled = sum(payments)
  return invoices.map((v) => {
    const total = spent.get(v.id) ?? 0, paid = settled.get(v.id) ?? 0
    const rest = Math.max(0, total - paid)
    const status: InvoiceStatus = paid > 0 && !rest ? 'paid' : today <= v.buys_until ? 'open' : today <= v.due_on ? 'closed' : rest ? 'overdue' : 'paid'
    return { ...v, total, paid, rest, status }
  }).sort((a, b) => (a.due_on !== b.due_on ? (a.due_on < b.due_on ? -1 : 1) : a.id < b.id ? -1 : 1))
}

/** Compromissos por data de vencimento. Vencidas entram: ainda precisam ser pagas. */
export function commitments(bills: Bill[], today: string) {
  const owed = bills.filter((b) => b.rest > 0)
  const limit = new Date(Date.parse(today) + 30 * 864e5).toISOString().slice(0, 10)
  return {
    owed,
    total: sumRest(owed),
    next: owed.find((b) => b.due_on >= today) ?? null,
    overdue: sumRest(owed.filter((b) => b.due_on < today)),
    in30: sumRest(owed.filter((b) => b.due_on <= limit)),
  }
}
/** Limite consumido: tudo que ainda falta pagar, inclusive as parcelas dos próximos meses. */
export const usedLimit = (bills: Bill[], cardId: string) => sumRest(bills.filter((b) => b.card_id === cardId))
const sumRest = (list: Bill[]) => list.reduce((t, b) => t + b.rest, 0)

// ---------------------------------------------------------------- Assinaturas

export const PERIODS: Record<Period, { label: string; months: number }> = {
  monthly: { label: 'Mensal', months: 1 }, semiannual: { label: 'Semestral', months: 6 }, yearly: { label: 'Anual', months: 12 },
}
export const nextPayment = (s: Subscription) => s.next_due_on ?? addMonths(s.last_paid_on, PERIODS[s.period].months)
export const perMonth = (list: Subscription[]) => Math.round(list.reduce((t, s) => t + s.amount_cents / PERIODS[s.period].months, 0))

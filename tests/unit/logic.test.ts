import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as l from '../../src/lib/logic.ts'

const row = (id: string, o: Partial<l.Expense> = {}): l.Expense => ({
  id, group_id: 'g', user_id: 'u', amount_cents: 100, description: id, category_id: null, card_id: null, invoice_id: null, invoice_ids: [], installments: 1, paid_installments: 0,
  spent_on: '2026-12-10', created_at: '2026-12-10T10:00:00Z', updated_at: '2026-12-10T10:00:00Z', deleted_at: null, ...o,
})
const op = (kind: l.Op['kind'], id: string, values: Record<string, unknown> = {}): l.Op => ({ userId: 'u', groupId: 'g', table: 'expenses', id, kind, values, at: '2026-12-11T10:00:00Z' })
const input = { amount_cents: 15000, description: 'Feira', category_id: null, card_id: null, spent_on: '2026-12-11' }
const map = (...r: l.Expense[]) => new Map(r.map((e) => [e.id, e]))

test('digitação do valor em centavos', () => {
  assert.equal(l.digitsToCents('150,00'), 15000)
  assert.equal(l.digitsToCents('15000'), 15000)
  assert.equal(l.digitsToCents('0,005'), 5)
  assert.equal(l.digitsToCents(''), 0)
  assert.equal(l.digitsToCents('99999999999999'), l.MAX_CENTS)
  assert.equal(l.formatBRL(185000).replace(/\s/g, ' '), 'R$ 1.850,00')
})
test('data usa o dia local, não UTC', () => {
  assert.equal(l.isoDate(new Date(2026, 11, 31, 23, 59)), '2026-12-31')
  assert.equal(l.monthLabel('2027-01'), 'Janeiro de 2027')
})
test('gasto na fila e já no servidor conta uma vez só', () => {
  assert.equal(l.sumCents(l.visibleExpenses(map(), [op('insert', 'a', input)])), 15000)
  assert.equal(l.sumCents(l.visibleExpenses(map(row('a', { amount_cents: 15000 })), [op('insert', 'a', input)])), 15000)
})
test('edição e exclusão offline mudam o total na hora', () => {
  assert.equal(l.sumCents(l.visibleExpenses(map(row('a'), row('b')), [op('update', 'a', input)])), 15100)
  assert.equal(l.sumCents(l.visibleExpenses(map(row('a'), row('b')), [op('delete', 'a')])), 100)
  assert.equal(l.sumCents(l.visibleExpenses(map(), [op('insert', 'a', input), op('delete', 'a')])), 0)
})
test('evento atrasado não desfaz versão mais nova', () => {
  const now = map(row('a', { amount_cents: 200, updated_at: '2026-12-10T12:00:00Z' }))
  assert.equal(l.mergeRows(now, [row('a')]).get('a')!.amount_cents, 200)
  assert.equal(l.sumCents(l.visibleExpenses(l.mergeRows(now, [row('a', { deleted_at: 'x', updated_at: '2026-12-10T13:00:00Z' })]), [])), 0)
})
test('validação e filtros', () => {
  assert.deepEqual(Object.keys(l.validateExpense({ ...input, amount_cents: 0, description: ' ', spent_on: '2026-12-12' }, '2026-12-11')), ['amount', 'description', 'date'])
  assert.deepEqual(l.validateExpense(input, '2026-12-11'), {})
  const list = [row('1', { description: 'Pão francês' }), row('2', { user_id: 'v', spent_on: '2026-11-30' })]
  const none = { text: '', user: '', category: '', card: '', from: '', to: '' }
  assert.equal(l.filterExpenses(list, { ...none, text: 'pao' }).length, 1)
  assert.equal(l.filterExpenses(list, { ...none, from: '2026-12-01' }).length, 1)
  assert.equal(l.filterExpenses(list, { ...none, user: 'v' })[0].id, '2')
})
test('wishlist do mais antigo ao mais recente', () => {
  const item = (id: string, added_on: string) => ({ ...row(id), list: 'wish', name: id, photo_id: null, added_on, last_bought_on: null, in_cart: false }) as unknown as l.Item
  assert.deepEqual(l.oldestFirst([item('b', '2026-05-01'), item('c', '2026-12-01'), item('a', '2025-01-01')]).map((i) => i.id), ['a', 'b', 'c'])
})
test('tempo decorrido', () => {
  const t = (d: string) => l.timeSince(d, '2026-12-24')
  assert.deepEqual(['2026-12-24', '2026-12-23', '2026-12-04', '2026-11-20', '2026-06-25', '2025-12-24', '2024-01-01'].map(t),
    ['hoje', 'ontem', 'há 20 dias', 'há 1 mês', 'há 5 meses', 'há 1 ano', 'há 2 anos'])
})
test('edição envia só o que mudou', () => {
  assert.deepEqual(l.changes({ a: 1, b: 2 }, { a: 1, b: 3 }), { b: 3 })
})

const inv = (id: string, ref_month: string, buys_until: string, due_on: string) =>
  ({ ...row(id), card_id: 'c', ref_month, buys_until, closes_on: buys_until, due_original: due_on, due_on, due_reason: '' }) as unknown as l.Invoice
const invoices = [inv('jan', '2027-01-01', '2027-01-02', '2027-01-11'), inv('fev', '2027-02-01', '2027-02-02', '2027-02-10'), inv('mar', '2027-03-01', '2027-03-02', '2027-03-10')]
test('soma de meses trata meses curtos e virada de ano', () => {
  assert.deepEqual([l.addMonths('2027-01-31', 1), l.addMonths('2028-01-31', 1), l.addMonths('2026-12-31', 6), l.addMonths('2028-02-29', 12), l.addMonths('2026-12-15', 1)],
    ['2027-02-28', '2028-02-29', '2027-06-30', '2029-02-28', '2027-01-15'])
})
test('fatura prevista para a compra', () => {
  const f = (d: string) => l.findInvoice(invoices, 'c', d)?.id ?? null
  assert.deepEqual(['2027-01-02', '2027-01-03', '2027-02-02', '2027-02-03', '2026-12-20', '2026-11-20'].map(f), ['jan', 'fev', 'fev', 'mar', 'jan', null])
  assert.equal(l.findInvoice(invoices, null, '2027-01-02'), null)
})
test('situação, pagamento parcial e compromissos', () => {
  const buy = [row('a', { amount_cents: 10000, invoice_ids: ['jan'] }), row('b', { amount_cents: 5000, invoice_ids: ['fev'] })]
  const pay = (n: number) => [{ ...row('p'), invoice_id: 'jan', amount_cents: n, paid_on: '2027-01-05' }] as unknown as l.Payment[]
  const at = (today: string, p: l.Payment[] = []) => l.toBills(invoices, l.toParts(buy), p, today)
  assert.deepEqual([at('2027-01-02'), at('2027-01-03'), at('2027-01-11'), at('2027-01-12'), at('2027-01-12', pay(10000))].map((b) => b[0].status), ['open', 'closed', 'closed', 'overdue', 'paid'])
  assert.deepEqual([at('2027-01-05', pay(4000))[0].rest, at('2027-01-05', pay(12000))[0].rest], [6000, 0])
  const c = l.commitments(at('2027-01-12', pay(4000)), '2027-01-12')
  assert.deepEqual([c.total, c.overdue, c.in30, c.next?.id], [11000, 6000, 11000, 'fev'])
  assert.equal(l.commitments(at('2027-01-10'), '2027-01-10').in30, 10000)
})
test('assinaturas', () => {
  const s = (period: l.Period, amount_cents: number) => ({ ...row('s'), service: 's', period, amount_cents, last_paid_on: '2026-08-31' }) as unknown as l.Subscription
  assert.deepEqual([s('monthly', 1), s('semiannual', 1), s('yearly', 1)].map(l.nextPayment), ['2026-09-30', '2027-02-28', '2027-08-31'])
  assert.equal(l.perMonth([s('monthly', 5000), s('semiannual', 6000), s('yearly', 12000)]), 7000)
})
test('parcelas somam o total e caem em faturas seguidas, também antes do envio', () => {
  for (const [total, n] of [[10000, 3], [10001, 12], [48, 48], [9999999999, 7]])
    assert.equal(Array.from({ length: n }, (_, i) => l.installmentCents(total, n, i + 1)).reduce((a, b) => a + b), total)
  const e = row('a', { amount_cents: 10000, card_id: 'c', spent_on: '2027-01-02', installments: 3, pending: true })
  const parts = (x: l.Expense, server?: l.Expense) => l.toParts([l.withInvoice(x, server, invoices)]).map((p) => [p.invoice_id, p.number, p.amount_cents])
  assert.deepEqual(parts(e), [['jan', 1, 3334], ['fev', 2, 3333], ['mar', 3, 3333]])
  assert.deepEqual(parts({ ...e, paid_installments: 2 }), [['mar', 3, 3333]])
  // mudar só o número de parcelas mantém a primeira fatura
  assert.deepEqual(parts({ ...e, installments: 2 }, { ...e, installments: 1, invoice_id: 'fev', invoice_ids: ['fev'] }).map((p) => p[0]), ['fev', 'mar'])
})
test('dívida negociada: valor do acordo, parcelas pagas e quanto falta', () => {
  const d = (o: Partial<l.Debt>) => l.debtProgress({ ...row('d'), amount_cents: 100000, negotiated: true, terms: '', bank: '', negotiated_cents: 60001, installments: 6, paid_installments: 0, ...o } as unknown as l.Debt)
  assert.deepEqual(d({}), { value: 60001, count: 6, done: 0, rest: 60001 })
  assert.equal(d({ paid_installments: 2 }).rest, 40000)
  assert.equal(d({ paid_installments: 6 }).rest, 0)
  assert.deepEqual(d({ negotiated: false, paid_installments: 2 }), { value: 100000, count: 0, done: 0, rest: 100000 })
  assert.equal(d({ negotiated_cents: null, installments: null }).rest, 100000)
})

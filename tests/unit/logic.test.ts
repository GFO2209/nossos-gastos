import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as l from '../../src/lib/logic.ts'

const row = (id: string, o: Partial<l.Expense> = {}): l.Expense => ({
  id, group_id: 'g', user_id: 'u', amount_cents: 100, description: id, category_id: null,
  spent_on: '2026-12-10', created_at: '2026-12-10T10:00:00Z', updated_at: '2026-12-10T10:00:00Z', deleted_at: null, ...o,
})
const op = (kind: l.Op['kind'], id: string, input?: l.ExpenseInput): l.Op => ({ userId: 'u', groupId: 'g', expenseId: id, kind, input, at: '2026-12-11T10:00:00Z' })
const input = { amount_cents: 15000, description: 'Feira', category_id: null, spent_on: '2026-12-11' }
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
  const none = { text: '', user: '', category: '', from: '', to: '' }
  assert.equal(l.filterExpenses(list, { ...none, text: 'pao' }).length, 1)
  assert.equal(l.filterExpenses(list, { ...none, from: '2026-12-01' }).length, 1)
  assert.equal(l.filterExpenses(list, { ...none, user: 'v' })[0].id, '2')
})

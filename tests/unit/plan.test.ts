import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as l from '../../src/lib/logic.ts'
import * as p from '../../src/lib/plan.ts'

const T = '2027-01-10'
const base = { group_id: 'g', user_id: 'u', created_at: '', updated_at: '', deleted_at: null }
const debt = (o: Partial<l.Debt> = {}) => ({ ...base, id: 'd', description: 'Banco', amount_cents: 1000000, negotiated: true, terms: '', bank: '', negotiated_cents: 800000, installments: null, paid_installments: 0,
  prior_paid_cents: 0, down_payment_cents: 0, down_payment_on: null, installment_cents: null, first_due_on: null, every: 1, unit: 'month', responsible_id: null, ...o }) as l.Debt
let n = 0
const pay = (o: Partial<l.Settlement>) => ({ ...base, id: `p${++n}`, debt_id: null, occurrence_id: null, subscription_id: null, due_on: null, amount_cents: 0, discount_cents: 0, paid_on: T, payer_id: null, card_id: null, note: '', launch: false, expense_id: null, repeat_ok: false, ...o }) as l.Settlement

test('percentual vem do valor pago: 3.000 de 8.000 são 37,5%', () => {
  const s = p.debtState(debt(), [pay({ debt_id: 'd', amount_cents: 300000 }), pay({ debt_id: 'outra', amount_cents: 1 })], T)
  assert.deepEqual([s.paid, s.rest, s.percent, s.status], [300000, 500000, 37.5, 'ongoing'])
})
test('situação da dívida, do início à quitação; restante nunca negativo', () => {
  const d = debt({ installments: 4, first_due_on: '2027-01-05' })
  const st = (x: l.Debt, ...l: l.Settlement[]) => p.debtState(x, l, T).status
  assert.equal(st(debt()), 'new')
  assert.equal(st(d), 'late')
  assert.equal(st(d, pay({ debt_id: 'd', amount_cents: 200000 })), 'ongoing')
  assert.equal(st(debt({ installments: 4, first_due_on: '2027-01-15' })), 'pending')
  const over = p.debtState(d, [pay({ debt_id: 'd', amount_cents: 900000 })], T)
  assert.deepEqual([over.rest, over.percent, over.status, over.done], [0, 100, 'settled', 4])
  assert.equal(p.debtState(debt(), [pay({ debt_id: 'd', amount_cents: 799999 })], T).percent, 99.9) // 100% só quitada
})
test('entrada, parcelas de valor diferente, pagamento parcial, antecipação e desconto', () => {
  const d = debt({ down_payment_cents: 100000, down_payment_on: '2026-12-01', installments: 3, installment_cents: 250000, first_due_on: '2027-01-31' })
  const s = p.debtState(d, [pay({ debt_id: 'd', amount_cents: 200000 })], T)
  assert.deepEqual(s.parcels.map((x) => [x.number, x.due, x.amount, x.missing]), [[0, '2026-12-01', 100000, 0], [1, '2027-01-31', 250000, 150000], [2, '2027-02-28', 250000, 250000], [3, '2027-03-31', 200000, 200000]])
  assert.deepEqual([s.done, s.next?.number, s.next?.missing], [0, 1, 150000])
  const early = p.debtState(d, [pay({ debt_id: 'd', amount_cents: 650000 }), pay({ debt_id: 'd', amount_cents: 50000, discount_cents: 100000 })], T)
  assert.deepEqual([early.rest, early.percent, early.status], [0, 100, 'settled'])
})
test('dívida sem negociação e com pagamento anterior ao app', () => {
  const s = p.debtState(debt({ negotiated: false, prior_paid_cents: 250000 }), [], T)
  assert.deepEqual([s.value, s.rest, s.percent, s.count], [1000000, 750000, 25, 0])
  assert.equal(p.debtState(debt({ amount_cents: null }), [], T).value, 800000)
})
test('recorrência igual à do banco', () => {
  assert.deepEqual([0, 1, 2, 3].map((k) => p.dueAt('2026-01-31', 1, 'month', k)), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
  assert.equal(p.dueAt('2026-12-25', 15, 'day', 1), '2027-01-09')
  assert.deepEqual([p.repeatLabel(15, 'day'), p.repeatLabel(10, 'day'), p.repeatLabel(1, 'month')], ['Quinzenal', 'A cada 10 dias', 'Mensal'])
})

const card = [{ id: 'c', name: 'Azul', kind: 'credit', holder: 'Ana' }, { id: 'x', name: 'PIX', kind: 'pix', holder: '' }]
const bill = (id: string, due_on: string, total: number, paid = 0, buys = due_on) => ({ ...base, id, card_id: 'c', ref_month: due_on.slice(0, 7) + '-01', closes_on: buys, buys_until: buys, due_original: due_on, due_on, due_reason: '', total, paid, rest: total - paid, status: 'closed' }) as unknown as l.Bill
const fx = (id: string, o: Partial<l.Fixed> = {}) => ({ ...base, id, name: id, description: '', amount_cents: 10000, category: 'Moradia', first_due_on: T, every: 1, unit: 'month', starts_on: T, ends_on: null, responsible_id: 'u', card_id: null, notes: '', active: true, ...o }) as l.Fixed
const oc = (id: string, fixed_id: string, due_on: string, o: Partial<l.Occurrence> = {}) => ({ ...base, id, fixed_id, due_on, amount_cents: 10000, canceled: false, ...o }) as l.Occurrence
const sub = (id: string, last_paid_on: string, next_due_on: string | null = null) => ({ ...base, id, service: id, period: 'monthly', last_paid_on, amount_cents: 3000, next_due_on }) as l.Subscription
const all = (o: Partial<Parameters<typeof p.toDues>[0]>) => p.toDues({ bills: [], debts: [], fixed: [], occurrences: [], subs: [], payments: [], cards: card, today: T, ...o })

test('próximos 2 dias: todas as origens, atrasados à parte, pagos fora do total', () => {
  const dues = all({
    bills: [bill('b1', '2027-01-12', 50000), bill('b2', '2027-01-13', 99), bill('b3', '2027-01-11', 7000, 7000), bill('vazia', '2027-01-11', 0)],
    debts: [debt({ installments: 8, first_due_on: '2027-01-11' })],
    fixed: [fx('Aluguel'), fx('Luz'), fx('Água')],
    occurrences: [oc('o1', 'Aluguel', T), oc('o2', 'Luz', '2027-01-09'), oc('o3', 'Água', T), oc('o4', 'Água', '2027-01-11', { canceled: true })],
    subs: [sub('Filmes', '2026-12-12')], payments: [pay({ occurrence_id: 'o3', amount_cents: 9500 })],
  })
  const u = p.upcoming(dues, T)
  assert.deepEqual(u.list.map((d) => [d.key.split(':')[0], d.due, d.amount, d.status]), [
    ['fixed', T, 9500, 'paid'], ['fixed', T, 10000, 'soon'], ['debt', '2027-01-11', 100000, 'soon'], ['bill', '2027-01-11', 7000, 'paid'], ['bill', '2027-01-12', 50000, 'soon'], ['sub', '2027-01-12', 3000, 'soon']])
  assert.equal(u.total, 10000 + 100000 + 50000 + 3000)
  assert.deepEqual([u.late.map((d) => d.name), u.lateTotal], [['Luz'], 10000])
  assert.equal(new Set(dues.map((d) => d.key)).size, dues.length)
})
test('gasto fixo no cartão de crédito não soma: sai na fatura', () => {
  const u = p.upcoming(all({ bills: [bill('b', T, 20000)], fixed: [fx('Academia', { card_id: 'c' })], occurrences: [oc('o', 'Academia', T)] }), T)
  assert.deepEqual([u.list.length, u.total], [2, 20000])
})
test('assinatura paga e ainda na fila aparece uma vez, como paga', () => {
  const s = sub('Filmes', '2026-12-10')
  const waiting = all({ subs: [s], payments: [pay({ subscription_id: 'Filmes', due_on: T, amount_cents: 3000 })] })
  assert.deepEqual(waiting.map((d) => [d.due, d.status]), [[T, 'paid']])
  const after = all({ subs: [{ ...s, last_paid_on: T, next_due_on: '2027-02-10' }], payments: [pay({ subscription_id: 'Filmes', due_on: T, amount_cents: 3000 })] })
  assert.deepEqual(after.map((d) => [d.due, d.status]), [[T, 'paid'], ['2027-02-10', 'soon']])
})
test('parcelas futuras: só as depois da fatura atual', () => {
  const bills = [bill('jan', '2027-01-20', 12000), bill('fev', '2027-02-20', 12000), bill('mar', '2027-03-20', 12000)]
  const e = { id: 'e', amount_cents: 36000, installments: 3, paid_installments: 0, invoice_ids: ['jan', 'fev', 'mar'] } as unknown as l.Expense
  assert.deepEqual(p.futureParts(l.toParts([e]), bills, T).map((x) => x.number), [2, 3])
  assert.equal(p.fixedPerMonth([fx('a'), fx('b', { every: 12, amount_cents: 120000 }), fx('c', { active: false })]), 20000)
})

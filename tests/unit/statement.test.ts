import assert from 'node:assert/strict'
import { test } from 'node:test'
import type * as l from '../../src/lib/logic.ts'
import * as s from '../../src/lib/statement.ts'

const T = '2026-12-28'
const text = (t: string) => s.parseText(t.trim().split('\n').map((x) => ({ text: x.trim() })), T)
const brief = (st: s.Statement) => st.lines.map((x) => [x.kind, x.date, x.description, x.amount_cents, x.number, x.of])

test('valores e datas em vários formatos', () => {
  assert.deepEqual(['R$ 1.234,56', '1234.5', '-12,00', '12,00-', '(3,10)', '1.200', 'R$ -5,00', 'x'].map(s.parseAmount), [123456, 123450, -1200, -1200, -310, 120000, -500, null])
  assert.equal(s.parseAmount(-19.9), -1990)
})
test('fatura em texto: cabeçalho, à vista, parcelada, crédito, pagamento', () => {
  const st = text(`
    Banco Itaú - Fatura do cartão final 4321
    Titular: MARIA DE TESTE
    Vencimento 10/12/2026   Fechamento 03/12/2026
    Total desta fatura R$ 1.234,56
    Limite total R$ 9.000,00
    Lançamentos
    05/11 MERCADO CENTRAL 250,30
    12/10 LOJA DE MOVEIS 03/10 120,00
    20/11 LIVRARIA Parcela 1 de 2 45,00
    15/11 ESTORNO LOJA X -30,00
    10/11 PAGAMENTO RECEBIDO -900,00
    Total dos lançamentos 385,30
    Compras parceladas - próximas faturas
    12/10 LOJA DE MOVEIS 04/10 120,00
    10/12 vencimento 5,00`)
  assert.deepEqual([st.issuer, st.last4, st.holder, st.due_on, st.closes_on, st.total_cents], ['Itaú', '4321', 'MARIA DE TESTE', '2026-12-10', '2026-12-03', 123456])
  assert.deepEqual(brief(st), [
    ['purchase', '2026-11-05', 'MERCADO CENTRAL', 25030, 1, 1], ['purchase', '2026-10-12', 'LOJA DE MOVEIS', 12000, 3, 10], ['purchase', '2026-11-20', 'LIVRARIA', 4500, 1, 2],
    ['credit', '2026-11-15', 'ESTORNO LOJA X', 3000, 1, 1], ['payment', '2026-11-10', 'PAGAMENTO RECEBIDO', 90000, 1, 1]])
})
test('virada de ano, mês por extenso e compra internacional', () => {
  const st = text(`
    Vencimento: 08 JAN 2027
    28 DEZ Padaria R$ 10,00
    03 JAN Farmácia 20,00
    15 FEV Geladeira - Parcela 11/12 R$ 200,00
    20 DEZ STORE US$ 10,00 55,30`)
  assert.equal(st.due_on, '2027-01-08')
  assert.deepEqual(brief(st).map((x) => [x[1], x[2], x[3]]), [['2026-12-28', 'Padaria', 1000], ['2027-01-03', 'Farmácia', 2000], ['2026-02-15', 'Geladeira', 20000], ['2026-12-20', 'STORE', 5530]])
})
test('data da parcela lançada no mês vira a data da compra, marcada para conferir', () => {
  const [x] = text('Vencimento 10/12/2026\n01/12 LOJA 03/10 120,00').lines
  assert.deepEqual([x.date, x.issues], ['2026-10-01', ['estimated']])
})
test('o que não foi lido fica pendente, nada é inventado', () => {
  const t = s.parseTable([['Data', 'Descrição', 'Valor'], ['', 'Loja', '10,00'], ['05/12/2026', '', '20,00'], ['06/12/2026', 'Bar', '']], T)
  assert.deepEqual(t.lines.map((x) => x.issues), [['date'], ['description'], ['amount']])
  assert.deepEqual([t.due_on, t.total_cents, t.issuer, t.holder], ['', null, '', ''])
  assert.deepEqual(text('05/12 LOJA PARC 3 99,90').lines[0].issues, ['installment'])
  assert.deepEqual(s.parseText([{ text: '05/12 LOJA 99,90', confidence: 40 }], T).lines[0].issues, ['ocr'])
})
test('CSV de bancos: ponto e vírgula, aspas, sinal invertido e coluna de parcela', () => {
  const a = s.parseTable(s.parseCsv('date,title,amount\n2026-12-01,"Loja, a boa - Parcela 2/3",50.10\n2026-12-02,Pagamento recebido,-100.00\n2026-12-03,Bar,7.00'), T)
  assert.deepEqual(brief(a), [['purchase', '2026-11-01', 'Loja, a boa', 5010, 2, 3], ['payment', '2026-12-02', 'Pagamento recebido', 10000, 1, 1], ['purchase', '2026-12-03', 'Bar', 700, 1, 1]])
  const b = s.parseTable(s.parseCsv('Data de Compra;Final do Cartão;Descrição;Parcela;Valor (em US$);Valor (em R$)\n01/08/2026;1234;TV;5/10;0;120,00\n02/12/2026;1234;Pão;Única;0;5,00'), T)
  assert.deepEqual([b.last4, brief(b)], ['1234', [['purchase', '2026-08-01', 'TV', 12000, 5, 10], ['purchase', '2026-12-02', 'Pão', 500, 1, 1]]])
  const c = s.parseTable(s.parseCsv('Data;Lançamento;Valor\n01/12/2026;Bar;-7,00\n02/12/2026;Café;-3,00\n03/12/2026;Estorno;2,00'), T)
  assert.deepEqual(brief(c).map((x) => [x[0], x[3]]), [['purchase', 700], ['purchase', 300], ['credit', 200]])
})
test('duas compras iguais no mesmo dia são duas; chave estável entre leituras', () => {
  const read = () => text('Vencimento 10/12/2026\n05/11 METRO 5,00\n05/11 METRO 5,00').lines
  assert.equal(new Set(read().map((x) => x.key)).size, 2)
  assert.deepEqual(read().map((x) => x.key), read().map((x) => x.key))
})
test('duas colunas no PDF', () => {
  const at = (x: number, y: number, t: string) => ({ x, y, w: t.length * 5, h: 8, text: t })
  const pieces = [1, 2, 3].flatMap((i) => [at(20, i * 20, `0${i}/11`), at(60, i * 20, `LOJA ${'ABC'[i - 1]}`), at(200, i * 20, `${i},00`), at(310, i * 20, `1${i}/11`), at(350, i * 20, `BAR ${'ABC'[i - 1]}`), at(500, i * 20, `${i}0,00`)])
  assert.deepEqual(s.toLines(pieces, 600).map((x) => x.text), ['01/11 LOJA A 1,00', '02/11 LOJA B 2,00', '03/11 LOJA C 3,00', '11/11 BAR A 10,00', '12/11 BAR B 20,00', '13/11 BAR C 30,00'])
})

const exp = (id: string, o: Partial<l.Expense>) => ({ id, card_id: 'c', installments: 1, paid_installments: 0, amount_cents: 1000, description: id, spent_on: '2026-11-05', invoice_id: 'dez', category_id: null, ...o }) as l.Expense
const bills = ['2026-10', '2026-11', '2026-12', '2027-01'].map((m, i) => ({ id: ['out', 'nov', 'dez', 'jan'][i], card_id: 'c', ref_month: `${m}-01`, rest: i === 1 ? 90000 : 0 })) as unknown as l.Bill[]
const match = (t: string, expenses: l.Expense[], payments: l.Payment[] = []) => {
  const lines = text(`Vencimento 10/12/2026\n${t}`).lines
  const m = s.matchLines(lines, { cardId: 'c', month: '2026-12-01', expenses, bills, payments })
  return lines.map((x) => m.get(x.id)!)
}
test('reconhece o que já está no app: à vista, parcelada em qualquer parcela e em outra fatura', () => {
  assert.deepEqual(match('05/11 MERCADO X 10,00', [exp('a', { description: 'Mercado' })]), [{ state: 'same', id: 'a', sure: true }])
  assert.deepEqual(match('05/11 MERCADO X 10,00', [exp('a', { invoice_id: 'nov' })])[0], { state: 'move', id: 'a', sure: true })
  assert.deepEqual(match('12/10 TV 03/10 120,00', [exp('tv', { amount_cents: 120000, installments: 10, spent_on: '2026-10-12', invoice_id: 'out' })]), [{ state: 'same', id: 'tv', sure: true }])
  assert.equal(match('05/11 BAR 10,00', [exp('a', { card_id: 'outro' })])[0].state, 'new')
  assert.equal(match('05/11 BAR 10,00', [exp('a', { amount_cents: 1001 })])[0].state, 'new')
  // na dúvida pergunta: mesmo valor, data próxima, nome diferente
  assert.deepEqual(match('08/11 BAR 10,00', [exp('padaria', {})]), [{ state: 'same', id: 'padaria', sure: false }])
})
test('uma compra do app cobre um lançamento só', () => {
  assert.deepEqual(match('05/11 METRO 10,00\n05/11 METRO 10,00', [exp('m', { description: 'Metro' })]).map((x) => x.state), ['same', 'new'])
})
test('pagamento da fatura anterior: novo, repetido ou sem saldo', () => {
  const row = '10/11 PAGAMENTO RECEBIDO -900,00'
  assert.equal(match(row, [])[0].state, 'new')
  assert.equal(match(row, [], [{ id: 'p', invoice_id: 'nov', amount_cents: 90000, paid_on: '2026-11-09', kind: 'payment' } as l.Payment])[0].state, 'same')
})
test('categoria: histórico do grupo antes das palavras conhecidas', () => {
  const cats = [{ id: '1', name: 'Mercado', archived: false }, { id: '2', name: 'Lazer', archived: false }]
  assert.equal(s.guessCategory('SUPERMERCADO BOM', [], cats), '1')
  assert.equal(s.guessCategory('SUPERMERCADO BOM', [exp('x', { description: 'Supermercado Bom', category_id: '2' })], cats), '2')
  assert.equal(s.guessCategory('ZZZ', [], cats), null)
})

// Importação de fatura em PDF, imagem, CSV e XLSX entre dois usuários. Bancos, lojas e nomes são inventados.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'
import { add, br, browser, close, couple, day, device, errors, is, main, ok, shot, SHOTS, SLOW, tab, total, URL } from './helpers.mjs'

const shift = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()))).toISOString().slice(0, 10) }
const due = day(9), closes = day(2)
const html = (rows, total) => `<body style="font:15px Arial;margin:30px;width:640px;background:#fff;color:#000"><h2>Banco Inventado</h2><p>Titular: PAULO DE TESTE</p><p>Cartão final 4321</p><p>Vencimento ${br(due)}</p><p>Fechamento ${br(closes)}</p><p>Total desta fatura R$ ${total}</p>
  <h3>Lançamentos</h3><table style="width:600px;border-spacing:0 7px">${rows.map((r) => `<tr>${r.map((c, i) => `<td ${i === 2 ? 'align=right' : ''}>${c}</td>`).join('')}</tr>`).join('')}</table></body>`
const ROWS = [[br(day(-3)), 'PADARIA MODELO', '25,00'], [br(shift(day(-3), -2)), 'LOJA DE MOVEIS 03/10', '120,00'], [br(day(-2)), 'MERCADO EXEMPLO', '300,00'], [br(day(-4)), 'ESTORNO LOJA MODELO', '-15,00']]
const maker = await (await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 720, height: 700 } })).newPage()
await maker.setContent(html(ROWS, '430,00')); const pdf = await maker.pdf()
await maker.setContent(html([[br(day(-1)), 'FARMACIA IMAGEM', '48,90'], [br(day(-1)), 'POSTO IMAGEM', '150,00']], '198,90')); const png = await maker.screenshot()
const cell = (v) => (typeof v === 'number' ? `<c><v>${v}</v></c>` : `<c t="inlineStr"><is><t>${v}</t></is></c>`)
const xlsx = Buffer.from(zipSync(Object.fromEntries(Object.entries({
  '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  'xl/workbook.xml': '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Fatura" sheetId="1" r:id="r1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml': `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${[['Data', 'Descrição', 'Valor'], [br(day(-1)), 'Papelaria planilha', 33.5], [br(day(-1)), 'Livraria planilha', 1066.4]].map((r) => `<row>${r.map(cell).join('')}</row>`).join('')}</sheetData></worksheet>`,
}).map(([k, v]) => [k, strToU8('<?xml version="1.0" encoding="UTF-8"?>' + v)]))))

const open = async (p, name, buffer, mimeType = '') => {
  if (!await p.getByRole('dialog', { name: 'Importar fatura' }).isVisible()) await main(p, 'Importar fatura')
  await p.getByLabel('Arquivo da fatura').setInputFiles({ name, mimeType, buffer })
}
const review = (p) => p.getByRole('dialog', { name: 'Conferir fatura' })
const confirm = async (p) => { await main(p, 'Confirmar importação'); await review(p).waitFor({ state: 'hidden', timeout: 20_000 * SLOW }) }
const entry = (p, name) => p.getByRole('list', { name: 'Lançamentos da fatura' }).locator('li', { hasText: name })

try {
  const [a, b] = await couple()
  await tab(a, 'Cartões'); await a.getByRole('radio', { name: 'Cartões' }).click(); await main(a, 'Adicionar cartão'); await a.getByLabel('Nome do cartão').fill('Verdinho')
  await a.getByLabel('Vence no dia').selectOption(String(+due.slice(8))); await a.getByLabel('Limite total').pressSequentially('500000'); await main(a, 'Salvar cartão'); await a.getByRole('button', { name: 'Editar Verdinho' }).waitFor()
  await main(a, 'Adicionar cartão'); await a.getByLabel('Nome do cartão').fill('Outro'); await a.getByLabel('Vence no dia').selectOption('5'); await main(a, 'Salvar cartão'); await a.getByRole('button', { name: 'Editar Outro' }).waitFor()
  await a.getByRole('radio', { name: 'Faturas' }).click()
  // já lançada à mão pela outra pessoa: não pode entrar de novo
  await b.waitForTimeout(1500 * SLOW); await add(b, '30000', 'Mercado', { cat: 'Verdinho', date: day(-2) }); await is(a, 'committed', 'R$ 300,00')

  await open(a, 'fatura.pdf', pdf); await review(a).waitFor({ timeout: 20_000 * SLOW })
  await a.getByText('Cartão não identificado. Escolha qual é.').waitFor(); await main(a, 'Confirmar importação'); await a.getByText('Escolha o cartão desta fatura.').waitFor()
  await a.getByRole('combobox', { name: 'Cartão', exact: true }).selectOption({ label: 'Verdinho' })
  assert.deepEqual([await a.getByLabel('Vencimento', { exact: true }).inputValue(), await a.getByLabel('Fechamento').inputValue()], [due, closes])
  for (const [id, want] of [['imp-count', '4'], ['imp-net', 'R$ 430,00'], ['imp-divided', '1'], ['imp-future', 'R$ 840,00'], ['imp-repeated', '1'], ['imp-new', '3'], ['imp-limit', 'R$ 985,00']]) await is(a, id, want, 2000)
  await entry(a, 'MERCADO EXEMPLO').getByText('Já está no app').waitFor(); assert.equal(await a.getByText(/^Divergência/).count(), 0); await shot(a, 'i01-conferir')
  await a.getByRole('list', { name: 'Lançamentos da fatura' }).scrollIntoViewIfNeeded(); await entry(a, 'PADARIA').getByRole('button').first().click(); await a.getByLabel('Estabelecimento').fill('Padaria da esquina'); await shot(a, 'i02-editar')
  assert.equal(await b.getByTestId('count').textContent(), '1 despesa registrada') // nada gravado antes de confirmar
  await a.getByRole('button', { name: 'Confirmar importação' }).dblclick(); await review(a).waitFor({ state: 'hidden', timeout: 20_000 * SLOW })
  // 120 + 25 + 300 - 15 nesta; 7 x 120 nas próximas
  await is(a, 'committed', 'R$ 1.270,00'); await is(b, 'owed', 'R$ 1.270,00'); await is(b, 'ind-future', 'R$ 840,00'); await is(b, 'ind-limit', 'R$ 3.730,00')
  await b.getByText(/^R\$.1\.270,00 de R\$.5\.000,00$/).waitFor()
  await tab(b, 'Cartões'); await b.getByRole('button', { name: new RegExp(`^Fatura Verdinho, vence em ${br(due)}, R\\$.445,00`) }).click(); await b.getByText('Parcela 3 de 10').waitFor(); await b.getByText('Padaria da esquina').waitFor(); await is(b, 'bill-rest', 'R$ 430,00'); await shot(b, 'i03-fatura'); await close(b, 'Verdinho')
  await b.getByText('Próximas faturas').click(); await b.getByTestId('later').getByRole('button', { name: /^Fatura Verdinho.*120,00/ }).nth(6).waitFor()
  ok('9, 10, 13 e 14. PDF com compra à vista, 3/10 de R$ 120 (R$ 840 futuros), estorno e limite nos dois aparelhos')
  ok('compra já lançada à mão não entra de novo; nada é gravado antes de confirmar')

  await tab(b, 'Cartões'); await open(b, 'fatura.pdf', pdf); await review(b).waitFor({ timeout: 20_000 * SLOW })
  assert.equal(await b.getByRole('combobox', { name: 'Cartão', exact: true }).locator('option:checked').textContent(), 'Verdinho') // aprendeu o final do cartão
  await b.getByText(/^Este mesmo arquivo já foi importada por Paulo/).waitFor().catch(() => b.getByText(/^Este mesmo arquivo/).waitFor()); await is(b, 'imp-new', '0'); await is(b, 'imp-limit', 'R$ 0,00'); await is(b, 'imp-repeated', '4'); await shot(b, 'i04-repetida')
  await confirm(b); await b.waitForTimeout(1200 * SLOW); await is(b, 'committed', 'R$ 1.270,00'); await is(a, 'committed', 'R$ 1.270,00')
  ok('11 e 12. reimportar a mesma fatura não duplica nem compromete o limite outra vez')

  // mês seguinte: a parcela 4/10 é a mesma compra
  const csv2 = `Data;Descrição;Parcela;Valor\n${br(shift(day(-3), -2))};LOJA DE MOVEIS;4/10;120,00`
  await open(a, 'proxima.csv', Buffer.from(csv2)); await review(a).waitFor(); await a.getByRole('combobox', { name: 'Cartão', exact: true }).selectOption({ label: 'Verdinho' }); await a.getByLabel('Vencimento', { exact: true }).fill(shift(due, 1))
  await is(a, 'imp-repeated', '1'); await is(a, 'imp-new', '0'); await confirm(a); await a.waitForTimeout(1200 * SLOW); await is(a, 'committed', 'R$ 1.270,00')
  ok('parcela 4/10 na fatura seguinte reconhece a compra original')

  const bad = `Data;Descrição;Valor\n;Loja sem data;10,00\n${br(day(-1))};;20,00\n${br(day(-1))};Loja sem valor;\n${br(day(-1))};Curso parc 3;99,90`
  await open(a, 'incompleta.csv', Buffer.from(bad)); await review(a).waitFor(); await is(a, 'imp-doubts', '4'); await a.getByText('Data não identificada').waitFor(); await a.getByText('Valor não identificado').waitFor(); await a.getByText('Parcela não identificada').waitFor(); await a.getByText(/^O total da fatura não foi identificado/).waitFor()
  await a.getByRole('combobox', { name: 'Cartão', exact: true }).selectOption({ label: 'Verdinho' }); await main(a, 'Confirmar importação'); await a.getByText('Informe o vencimento da fatura.').waitFor(); await a.getByLabel('Vencimento', { exact: true }).fill(due); await a.getByLabel('Total da fatura').fill('50000')
  await a.getByText(/^Divergência: a soma/).waitFor(); await main(a, 'Confirmar importação'); await a.getByText(/^Faltam dados em 3 lançamentos/).waitFor(); await shot(a, 'i05-incompleta')
  await a.getByLabel('Estabelecimento').waitFor(); await a.getByLabel('Data da compra').fill(day(-1)); await a.getByRole('button', { name: 'Conferir Loja sem data' }).click()
  for (const n of ['lançamento sem nome', 'Loja sem valor']) { await a.getByRole('button', { name: `Conferir ${n}` }).click(); await main(a, 'Tirar da importação') }
  await confirm(a); await is(b, 'committed', 'R$ 1.379,90')
  ok('18. fatura incompleta: aponta o que falta, não inventa e só grava depois de corrigida')

  await a.getByText('Importações').click(); await a.getByRole('list', { name: 'Importações' }).locator('li').first().waitFor(); await shot(a, 'i06-registro')
  await a.getByRole('button', { name: 'Desfazer importação de incompleta.csv' }).click(); await main(a, 'Desfazer'); await is(b, 'committed', 'R$ 1.270,00')
  await a.getByRole('button', { name: 'Desfazer importação de fatura.pdf' }).last().click(); await main(a, 'Desfazer'); await is(b, 'committed', 'R$ 300,00'); await is(a, 'committed', 'R$ 300,00'); await tab(b, 'Gastos'); await b.getByText('Mercado').waitFor(); await total(b, 'R$ 300,00')
  ok('desfazer retira só o que a importação criou; a compra lançada à mão fica')

  await tab(b, 'Cartões'); await open(b, 'foto.png', png, 'image/png'); await review(b).waitFor({ timeout: 45_000 * SLOW })
  await is(b, 'imp-count', '2'); await is(b, 'imp-net', 'R$ 198,90'); await b.getByText(/^O texto veio de uma imagem/).waitFor(); assert.equal(await b.getByLabel('Vencimento', { exact: true }).inputValue(), due); await shot(b, 'i07-imagem')
  if (!await b.getByRole('combobox', { name: 'Cartão', exact: true }).inputValue()) await b.getByRole('combobox', { name: 'Cartão', exact: true }).selectOption({ label: 'Verdinho' })
  await confirm(b); await is(a, 'committed', 'R$ 498,90')
  ok('imagem lida por OCR no próprio aparelho, com aviso para conferir')

  await open(a, 'fatura.xlsx', xlsx); await review(a).waitFor({ timeout: 15_000 * SLOW }); await is(a, 'imp-net', 'R$ 1.099,90'); await a.getByRole('dialog').getByRole('button', { name: 'Escolher outro arquivo' }).click()
  await open(a, 'senha.pdf', readFileSync(new globalThis.URL('fixtures/senha.pdf', import.meta.url))); await a.getByLabel('Senha do PDF').fill('999'); await main(a, 'Abrir'); await a.getByText(/^Senha incorreta/).waitFor(); await a.getByLabel('Senha do PDF').fill('12345'); await main(a, 'Abrir'); await review(a).waitFor(); await is(a, 'imp-net', 'R$ 35,00')
  await main(a, 'Escolher outro arquivo'); await open(a, 'x.bin', Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])); await a.getByText(/^Arquivo não reconhecido/).waitFor(); await open(a, 'vazio.csv', Buffer.from('a;b\n1;2')); await a.getByText(/^Não encontramos lançamentos/).waitFor(); await close(a, 'Importar fatura')
  ok('XLSX, PDF com senha, arquivo desconhecido e arquivo sem lançamentos')

  const tiny = await device('320px', { viewport: { width: 320, height: 600 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, storageState: await a.context().storageState() })
  await tiny.goto(URL); await is(tiny, 'owed', 'R$ 498,90'); await tab(tiny, 'Cartões'); await shot(tiny, 'i08-320'); await open(tiny, 'fatura.pdf', pdf); await review(tiny).waitFor({ timeout: 20_000 * SLOW }); await shot(tiny, 'i09-320-conferir')
  await tiny.getByRole('button', { name: /^Conferir LOJA/ }).click(); await shot(tiny, 'i10-320-editar')
  assert.deepEqual(errors, []); ok('cabe em 320 px e sem erro de JavaScript'); console.log('FIM importar')
} catch (e) {
  if (SHOTS) for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}/falha-i${i}.png` })
  throw e
} finally { await browser.close() }

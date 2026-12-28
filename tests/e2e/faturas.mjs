// Cartões de crédito, faturas, pagamentos, feriados, assinaturas e banco da dívida entre dois usuários.
import assert from 'node:assert/strict'
import { add, browser, device, devices, errors, ok, shot, SHOTS, signup, tab, total, URL } from './helpers.mjs'

const main = (p, name) => p.getByRole('button', { name, exact: true }).click()
const read = async (l) => (await l.textContent()).replace(/\s/g, ' ')
const is = async (p, id, want, ms = 30_000) => {
  for (const t0 = Date.now(); ; await p.waitForTimeout(50)) {
    const got = await p.getByTestId(id).count() ? await read(p.getByTestId(id)) : '(ausente)'
    if (got === want) return
    if (Date.now() - t0 > ms) throw new Error(`${id}: esperado ${want}, na tela ${got}`)
  }
}
const card = async (p, name, due, days) => {
  await main(p, 'Adicionar cartão')
  await p.getByLabel('Nome do cartão').fill(name)
  await p.getByLabel('Vence no dia').selectOption(String(due)); await p.getByLabel('Fecha antes').selectOption(String(days))
  await p.getByRole('list', { name: 'Próximas datas' }).locator('li').nth(2).waitFor()
}
const daysAgo = (n) => new Date(Date.now() - n * 864e5 - 3 * 36e5).toISOString().slice(0, 10)

try {
  const a = await device('Paulo'), b = await device('Lia', devices['iPhone SE'])
  await a.goto(URL); await signup(a, 'Paulo'); await a.getByLabel('Nome do grupo').fill('Casa'); await main(a, 'Criar grupo'); await total(a, 'R$ 0,00')
  await tab(a, 'Configurações')
  await b.goto(`${URL}?convite=${await a.getByTestId('invite').textContent()}`); await signup(b, 'Lia'); await main(b, 'Entrar no grupo'); await total(b, 'R$ 0,00')

  await main(a, 'Informar estado e cidade')
  await a.getByRole('combobox', { name: 'Estado', exact: true }).selectOption('CE'); await a.getByLabel('Cidade').fill('Fortaleza'); await main(a, 'Salvar local')
  const holidays = a.getByRole('list', { name: 'Feriados considerados' })
  for (const n of ['Nossa Senhora da Assunção', 'Data Magna do Ceará', 'Corpus Christi']) await holidays.getByText(n).waitFor()
  await a.getByLabel('Nome do feriado').fill('Padroeira'); await a.getByLabel('Dia', { exact: true }).fill('2027-05-13'); await main(a, 'Adicionar feriado')
  await holidays.getByText('Padroeira').waitFor(); await shot(a, 'f01-feriados')
  await a.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click()
  await a.getByRole('button', { name: 'Fortaleza, Ceará' }).waitFor()
  ok('estado e cidade trazem os feriados; feriado local cadastrado entra na lista')

  await tab(a, 'Cartões'); await a.getByRole('radio', { name: 'Cartões' }).click()
  await card(a, 'Roxinho', 10, 7); await a.getByRole('button', { name: 'Roxo' }).click()
  await a.getByLabel('Limite total').pressSequentially('500000'); await a.getByLabel('Bandeira').selectOption('Mastercard'); await a.getByLabel('Titular').fill('Paulo')
  await shot(a, 'f02-cartao'); await main(a, 'Salvar cartão')
  await a.getByRole('button', { name: 'Editar Roxinho' }).waitFor()
  await card(a, 'Laranjinha', 20, 10); await main(a, 'Salvar cartão'); await a.getByRole('button', { name: 'Editar Laranjinha' }).waitFor()
  await a.getByRole('button', { name: 'Editar Roxinho' }).getByText('Vence dia 10 · fecha 7 dias antes').waitFor()
  await a.getByRole('button', { name: 'Editar Laranjinha' }).getByText('Vence dia 20 · fecha 10 dias antes').waitFor()
  await shot(a, 'f03-cartoes')
  ok('dois cartões, cada um com sua regra e prévia das datas')

  await b.waitForTimeout(1500 * Number(process.env.SLOW ?? 1))
  await b.getByRole('button', { name: 'Adicionar gasto' }).click(); await b.keyboard.type('10000'); await b.getByLabel('Descrição').fill('Mercado')
  for (const n of ['Dinheiro', 'PIX', 'Débito', 'Roxinho', 'Laranjinha']) await b.getByRole('button', { name: n, exact: true }).waitFor()
  await main(b, 'Roxinho'); const hint = await b.getByText(/^Entra na fatura que vence em \d/).textContent()
  await shot(b, 'f04-gasto'); await main(b, 'Salvar despesa')
  await a.getByRole('radio', { name: 'Faturas' }).click(); await is(a, 'committed', 'R$ 100,00')
  await a.getByTestId('current').getByRole('button', { name: /^Fatura Roxinho/ }).filter({ hasText: /100,00/ }).or(a.getByTestId('later').getByRole('button', { name: /^Fatura Roxinho.*100,00/ })).first().waitFor({ state: 'attached' })
  await shot(a, 'f05-faturas')
  const due = /\d\d\/\d\d\/\d{4}/.exec(hint)[0]
  await a.getByRole('button', { name: new RegExp(`^Fatura Roxinho, vence em ${due}, R\\$.100,00`) }).click()
  await a.getByRole('list', { name: 'Despesas da fatura' }).getByText('Mercado').waitFor()
  ok('a compra cai sozinha na fatura prevista no formulário, nos dois aparelhos')

  await main(a, 'Registrar pagamento'); await a.getByLabel('Valor').fill('4000'); await a.getByText(/ficam faltando R\$.60,00/).waitFor(); await main(a, 'Salvar pagamento')
  await is(a, 'bill-rest', 'R$ 60,00'); await shot(a, 'f06-fatura')
  await is(b, 'owed', 'R$ 60,00'); await total(b, 'R$ 100,00'); await is(b, 'on-credit', 'R$ 100,00'); await is(b, 'in30', 'R$ 60,00')
  await main(a, 'Registrar pagamento'); await main(a, 'Salvar pagamento'); await a.getByRole('dialog').getByText('Paga', { exact: true }).waitFor()
  await is(b, 'owed', 'R$ 0,00'); await total(b, 'R$ 100,00')
  await a.getByRole('button', { name: /^Excluir pagamento de R\$.60,00/ }).click(); await main(a, 'Excluir'); await is(a, 'bill-rest', 'R$ 60,00')
  await a.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click()
  ok('pagamento parcial e total, sem virar gasto novo')

  await is(b, 'owed', 'R$ 60,00')
  await b.evaluate(() => navigator.serviceWorker.ready.then(() => 0)); await b.waitForTimeout(800)
  await b.context().setOffline(true)
  await add(b, '3000', 'Farmácia', { cat: 'Laranjinha' }); await is(b, 'owed', 'R$ 90,00')
  await tab(b, 'Cartões'); await is(b, 'committed', 'R$ 90,00'); await shot(b, 'f07-offline')
  await b.context().setOffline(false); await is(a, 'committed', 'R$ 90,00')
  ok('compra sem internet já aparece na fatura e sincroniza depois')

  await add(a, '2500', 'Antiga', { cat: 'Roxinho', date: daysAgo(75) }); await is(b, 'committed', 'R$ 115,00')
  await b.getByTestId('to-pay').getByRole('button', { name: /Vencida$/ }).waitFor(); await shot(b, 'f08-vencida')
  await tab(b, 'Gastos'); await b.getByText('Já vencido').waitFor(); await shot(b, 'f09-inicio')
  ok('compra antiga cria a fatura daquele período, já vencida')

  await a.getByRole('radio', { name: 'Cartões' }).click(); await a.getByRole('button', { name: 'Editar Roxinho' }).click()
  await a.getByLabel('Vence no dia').selectOption('15'); await main(a, 'Salvar cartão'); await a.getByText(/Vence dia 15/).waitFor()
  await a.getByRole('button', { name: 'Editar Roxinho' }).click(); await main(a, 'Histórico de alterações')
  await a.getByRole('list', { name: 'Alterações' }).getByText('Dia do vencimento: 10 → 15').waitFor(); await shot(a, 'f10-historico')
  await a.getByRole('dialog', { name: 'Histórico de alterações' }).getByRole('button', { name: 'Fechar' }).click()
  await main(a, 'Refazer faturas já fechadas'); await main(a, 'Refazer'); await a.getByRole('dialog', { name: /^Refazer/ }).waitFor({ state: 'hidden' })
  await main(a, 'Fechar'); await is(b, 'owed', 'R$ 115,00')
  ok('mudança de vencimento fica no histórico; refazer pede confirmação e não perde valores')

  // parcelas: 115 em aberto + 300 em 3x; depois 2x, e uma compra antiga com parcelas já pagas
  await tab(b, 'Gastos'); const month = await read(b.getByTestId('total'))
  await b.getByRole('button', { name: 'Adicionar gasto' }).click(); await b.keyboard.type('30001'); await b.getByLabel('Descrição').fill('Fogão'); await main(b, 'Laranjinha')
  await b.getByLabel('Parcelas').selectOption('3'); await b.getByText(/^Primeira parcela na fatura que vence em/).waitFor(); await shot(b, 'f19-parcelas'); await main(b, 'Salvar despesa')
  assert.equal(month, 'R$ 130,00'); await total(b, 'R$ 430,01');
  await tab(a, 'Cartões'); await a.getByRole('radio', { name: 'Faturas' }).click(); await is(a, 'committed', 'R$ 415,01')
  await a.getByTestId('current').getByRole('button', { name: /^Fatura Laranjinha.*130,01/ }).waitFor()
  await a.getByText('Próximas faturas').click(); await shot(a, 'f20-proximas')
  await a.getByTestId('later').getByRole('button', { name: /^Fatura Laranjinha.*100,00/ }).nth(1).click()
  await a.getByRole('list', { name: 'Despesas da fatura' }).getByText('Parcela 3 de 3').waitFor(); await shot(a, 'f21-parcela'); await main(a, 'Fechar')
  await b.getByText('3x de R$ 100,00').waitFor()
  await b.getByRole('button', { name: /^Editar Fogão/ }).click(); await b.getByLabel('Parcelas').selectOption('2'); await main(b, 'Salvar alterações')
  await a.getByTestId('current').getByRole('button', { name: /^Fatura Laranjinha.*180,01/ }).waitFor(); await is(a, 'committed', 'R$ 415,01')
  await b.getByRole('button', { name: 'Adicionar gasto' }).click(); await b.keyboard.type('100000'); await b.getByLabel('Descrição').fill('Geladeira'); await main(b, 'Laranjinha')
  await b.getByLabel('Data', { exact: true }).fill(daysAgo(75)); await b.getByLabel('Parcelas', { exact: false }).first().selectOption('10'); await b.getByLabel('Parcelas que já foram pagas').selectOption('8'); await main(b, 'Salvar despesa')
  await is(a, 'committed', 'R$ 615,01')
  for (const n of ['Fogão', 'Geladeira']) {
    if (n === 'Geladeira') await tab(b, 'Histórico')
    await b.getByRole('button', { name: new RegExp(`^Editar ${n}`) }).click(); await main(b, 'Excluir gasto'); await main(b, 'Excluir')
  }
  await is(a, 'committed', 'R$ 115,00')
  ok('parcelas em faturas seguidas, sem mudar o total do mês; editar, já pagas e excluir')

  await tab(a, 'Listas'); await a.getByRole('button', { name: /^Assinaturas/ }).click()
  await main(a, 'Nova assinatura'); await a.keyboard.type('12000'); await a.getByLabel('Serviço').fill('Antivírus'); await a.getByRole('radio', { name: 'Anual' }).click(); await shot(a, 'f11-assinatura'); await main(a, 'Salvar assinatura')
  await main(a, 'Nova assinatura'); await a.keyboard.type('5000'); await a.getByLabel('Serviço').fill('Streaming'); await a.getByLabel('Último pagamento').fill(daysAgo(40)); await main(a, 'Salvar assinatura')
  await tab(b, 'Listas'); await shot(b, 'f12-listas'); await b.getByRole('button', { name: /^Assinaturas/ }).click(); await is(b, 'subs-total', 'R$ 60,00')
  await b.getByText(/^Era para/).waitFor(); await shot(b, 'f13-assinaturas')
  await b.getByRole('button', { name: /^Editar Streaming/ }).click(); await b.getByLabel('Último pagamento').fill(daysAgo(0)); await main(b, 'Salvar alterações')
  await a.getByText(/^Era para/).waitFor({ state: 'hidden' })
  ok('assinaturas com recorrência, próxima cobrança e custo por mês')

  await tab(a, 'Dívidas'); await main(a, 'Adicionar dívida'); await a.keyboard.type('90000'); await a.getByLabel('Dívida', { exact: true }).fill('Empréstimo'); await a.getByLabel('Credor').fill('Caixa'); await shot(a, 'f14-divida'); await main(a, 'Salvar dívida')
  await tab(b, 'Dívidas'); await b.getByText('Caixa', { exact: true }).waitFor(); await b.getByRole('button', { name: /^Abrir Empréstimo/ }).click()
  await b.getByRole('dialog').getByText('Caixa').waitFor(); await main(b, 'Fechar')
  ok('banco da dívida')

  // limite: 5.000,00 no Roxinho, 85,00 em aberto; Laranjinha sem limite
  await tab(b, 'Gastos')
  const bar = b.getByRole('progressbar', { name: 'Limite usado de Roxinho' })
  await b.getByText(/^R\$.85,00 de R\$.5\.000,00$/).waitFor(); assert.equal(await bar.getAttribute('aria-valuenow'), '2')
  await add(b, '241500', 'Sofá', { cat: 'Roxinho' }); await b.getByText(/^R\$.2\.500,00 de R\$.5\.000,00$/).waitFor()
  await b.waitForTimeout(700)
  const half = await bar.evaluate((e) => e.firstElementChild.getBoundingClientRect().width / e.getBoundingClientRect().width)
  assert.ok(Math.abs(half - 0.5) < 0.01); await bar.scrollIntoViewIfNeeded(); await b.waitForTimeout(3600); await b.evaluate(() => scrollTo(0, 330)); await shot(b, 'f22-limite')
  await add(b, '300000', 'Cama', { cat: 'Roxinho' }); await b.getByRole('list', { name: 'Limite dos cartões' }).getByText('110%').waitFor(); await b.waitForTimeout(700)
  assert.equal(await bar.evaluate((e) => e.firstElementChild.getBoundingClientRect().width === e.getBoundingClientRect().width), true)
  await tab(b, 'Configurações'); await b.getByRole('switch', { name: /^Valores do limite/ }).scrollIntoViewIfNeeded(); await shot(b, 'f23-opcao'); await b.getByRole('switch', { name: /^Valores do limite/ }).click()
  await tab(b, 'Gastos'); await bar.waitFor(); assert.equal(await b.getByText(/ de R\$.5\.000,00$/).count(), 0)
  await b.reload(); await bar.waitFor(); assert.equal(await b.getByText(/ de R\$.5\.000,00$/).count(), 0)
  await b.evaluate(() => scrollTo(0, 330)); await shot(b, 'f24-sem-valores')
  for (const n of ['Sofá', 'Cama']) { await b.getByRole('button', { name: new RegExp(`^Editar ${n}`) }).click(); await main(b, 'Excluir gasto'); await main(b, 'Excluir'); await b.getByRole('button', { name: new RegExp(`^Editar ${n}`) }).waitFor({ state: 'hidden' }) }
  await main(b, 'Informar limite de Laranjinha'); await b.getByRole('button', { name: 'Editar Laranjinha' }).waitFor()
  ok('barra do limite acompanha os gastos; valores aparecem ou somem pela configuração')

  const tiny = await device('320px', { viewport: { width: 320, height: 600 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, storageState: await b.context().storageState() })
  await tiny.goto(URL); await is(tiny, 'owed', 'R$ 115,00'); await shot(tiny, 'f15-320')
  await tab(tiny, 'Cartões'); await is(tiny, 'committed', 'R$ 115,00'); await shot(tiny, 'f16-320-faturas'); await tiny.getByRole('radio', { name: 'Cartões' }).click(); await shot(tiny, 'f17-320-cartoes')
  await tab(a, 'Configurações'); await a.getByRole('radio', { name: 'Escuro' }).click(); await tab(a, 'Cartões'); await a.getByRole('radio', { name: 'Faturas' }).click(); await a.waitForTimeout(3600); await shot(a, 'f18-escuro')
  assert.deepEqual(errors, []); ok('cabe em 320 px e sem erro de JavaScript')
} catch (e) {
  if (SHOTS) for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}/falha-f${i}.png` })
  throw e
} finally { await browser.close() }

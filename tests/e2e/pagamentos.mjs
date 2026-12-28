// Dívidas renegociadas, gastos fixos, confirmação única de pagamento e próximos 2 dias entre dois usuários.
import assert from 'node:assert/strict'
import { add, br, browser, close, couple, day, device, errors, is, main, ok, shot, SHOTS, SLOW, tab, total, URL } from './helpers.mjs'

const pause = (p, ms) => p.waitForTimeout(ms * SLOW)
const pay = (p, name) => p.getByRole('button', { name: new RegExp(`^Pagar ${name}`) }).first().click()
const list = (p, name) => p.getByRole('list', { name })

try {
  const [a, b] = await couple()

  // ---------- dívida: 10.000 por 8.000
  await tab(a, 'Dívidas'); await main(a, 'Adicionar dívida'); await a.keyboard.type('1000000')
  await a.getByLabel('Dívida', { exact: true }).fill('Banco'); await a.getByRole('radio', { name: 'Negociada', exact: true }).click()
  await a.getByLabel('Valor da negociação').fill('800000'); await a.getByLabel('Entrada', { exact: true }).fill('100000'); await a.getByLabel('Data da entrada').fill(day(-20))
  await a.getByLabel('Parcelas', { exact: true }).fill('7'); await a.getByLabel('Primeiro vencimento').fill(day(1)); await shot(a, 'p01-divida'); await main(a, 'Salvar dívida')
  await tab(b, 'Dívidas'); await b.getByRole('button', { name: /^Abrir Banco.*Atrasada$/ }).click(); await is(b, 'debt-rest', 'R$ 8.000,00'); await is(b, 'debt-percent', '0%')
  await a.getByRole('button', { name: /^Abrir Banco/ }).click(); await main(a, 'Registrar pagamento')
  assert.match(await a.getByLabel('Valor', { exact: true }).inputValue(), /1\.000,00/) // sugere a entrada
  await a.getByLabel('Valor', { exact: true }).fill('300000'); await a.getByLabel('Pago com').selectOption({ label: 'PIX' }); await a.getByLabel('Observação').fill('no aplicativo do banco')
  await a.getByText(/ficam faltando R\$.5\.000,00/).waitFor(); await shot(a, 'p02-pagar')
  await a.getByRole('button', { name: 'Confirmar pagamento' }).dblclick()
  for (const p of [a, b]) { await is(p, 'debt-rest', 'R$ 5.000,00'); await is(p, 'debt-percent', '37,5%'); await is(p, 'debt-paid', 'R$ 3.000,00'); await is(p, 'debt-status', 'Em andamento') }
  assert.equal(await list(b, 'Histórico de pagamentos').locator('li').count(), 1)
  await b.getByText('Pago por Paulo · PIX').waitFor(); await b.getByText('no aplicativo do banco').waitFor(); await shot(b, 'p03-ficha')
  ok('1 e 2. pagamento parcial de 3.000 em 8.000: resta 5.000, 37,5%, nos dois aparelhos; toque duplo registra um só')

  await main(b, 'Registrar pagamento'); await b.getByLabel('Valor', { exact: true }).fill('300000'); await main(b, 'Confirmar pagamento')
  await b.getByRole('alert').getByText(/Já existe um pagamento/).waitFor(); await shot(b, 'p04-repetido'); await close(b, 'Registrar pagamento')
  ok('pagamento igual no mesmo dia pede confirmação')

  await b.getByRole('button', { name: /^Editar pagamento de/ }).click(); await b.getByLabel('Valor', { exact: true }).fill('200000'); await main(b, 'Salvar alterações'); await is(a, 'debt-rest', 'R$ 6.000,00'); await is(a, 'debt-percent', '25%')
  await a.getByRole('button', { name: /^Editar pagamento de/ }).click(); await main(a, 'Estornar pagamento'); await main(a, 'Estornar'); await is(b, 'debt-rest', 'R$ 8.000,00')
  await b.getByText(/^Estornado/).waitFor(); await main(b, 'Alterações')
  const log = list(b, 'Alterações'); await log.getByText('Estornou o pagamento').waitFor(); await log.getByText(/^Valor: R\$.3\.000,00 → R\$.2\.000,00$/).waitFor(); await log.getByText(/^Paulo, /).waitFor(); await log.getByText(/^Lia, /).waitFor()
  await shot(b, 'p05-alteracoes'); await close(b, 'Alterações')
  ok('17. edição e estorno voltam o saldo e ficam no histórico, com autor')

  await main(b, 'Registrar pagamento'); await b.getByLabel('Valor', { exact: true }).fill('700000'); await b.getByLabel('Desconto obtido').fill('100000'); await b.getByText('Quita a dívida.').waitFor()
  await b.getByLabel('Em Gastos do mês').selectOption('new'); await main(b, 'Confirmar pagamento')
  for (const p of [a, b]) { await is(p, 'debt-status', 'Quitada'); await is(p, 'debt-rest', 'R$ 0,00'); await is(p, 'debt-percent', '100%') }
  assert.equal(await a.getByRole('button', { name: 'Registrar pagamento' }).count(), 0)
  await close(a, 'Banco'); await close(b, 'Banco'); await a.getByTestId('settled').getByText('Banco').waitFor(); await is(a, 'debt-total', 'R$ 0,00')
  await tab(a, 'Gastos'); await total(a, 'R$ 7.000,00'); await a.getByText('Dívida: Banco').waitFor()
  ok('3. quitação automática com desconto; o gasto ligado entra uma vez no mês')

  // ---------- gasto fixo mensal, vencendo hoje
  await tab(a, 'Listas'); for (const n of ['Wishlist', 'Essencial', 'Assinaturas', 'Gastos fixos']) await a.getByRole('button', { name: new RegExp(`^${n}`) }).waitFor()
  await shot(a, 'p06-listas'); await a.getByRole('button', { name: /^Gastos fixos/ }).click()
  const fixo = async (cents, name, due, extra) => { await main(a, 'Novo gasto fixo'); await a.keyboard.type(cents); await a.getByLabel('Nome', { exact: true }).fill(name); await a.getByLabel(/^Primeiro vencimento/).fill(due); await extra?.(); await main(a, 'Salvar gasto fixo'); await a.getByRole('button', { name: new RegExp(`^Abrir ${name}`) }).waitFor() }
  await fixo('150000', 'Aluguel', day(0), () => shot(a, 'p07-fixo')); await fixo('20000', 'Energia', day(2), () => a.getByLabel('Categoria').selectOption('Energia'))
  await fixo('9900', 'Internet', day(3)); await fixo('5000', 'Condomínio', day(-3))
  await is(a, 'fixed-total', 'R$ 1.849,00'); await a.getByText('Vence hoje').waitFor(); await shot(a, 'p08-fixos')
  await tab(b, 'Gastos'); await is(b, 'next-total', 'R$ 1.700,00'); await is(b, 'late-total', 'R$ 50,00')
  const next = list(b, 'Próximos 2 dias')
  assert.equal(await next.locator('li').count(), 3) // aluguel, energia e a parcela de amanhã, já paga
  assert.equal(await next.getByText('Internet').count(), 0)
  await b.getByTestId('sec-proximos').scrollIntoViewIfNeeded(); await shot(b, 'p09-proximos')
  ok('4 e 7. gasto fixo mensal; hoje e os 2 dias seguintes no início do outro aparelho, atrasado à parte')

  await pay(b, 'Aluguel'); await b.getByLabel('Valor', { exact: true }).fill('151000'); await b.getByText(/^O previsto era R\$.1\.500,00/).waitFor(); await main(b, 'Confirmar pagamento')
  await is(b, 'next-total', 'R$ 200,00'); await next.locator('li', { hasText: 'Aluguel' }).getByText(/^Pago/).waitFor(); assert.equal(await b.getByRole('button', { name: 'Pagar Aluguel' }).count(), 0)
  await total(b, 'R$ 8.510,00'); await is(a, 'fixed-total', 'R$ 1.849,00')
  await a.getByRole('button', { name: /^Abrir Aluguel/ }).click(); await list(a, 'Histórico de pagamentos').getByText(/Pago por Paulo/).waitFor(); await a.getByText('Registrado por Lia').waitFor()
  assert.equal(await list(a, 'Vencimentos em aberto').locator('li').count() >= 1, true); await list(a, 'Vencimentos em aberto').getByText(/^Vence em/).first().waitFor(); await shot(a, 'p10-fixo-ficha')
  ok('5, 6 e 8. confirmação lança um gasto, sai dos pendentes e a próxima ocorrência já existe')

  await a.getByRole('button', { name: /^Editar pagamento/ }).click(); await main(a, 'Estornar pagamento'); await main(a, 'Estornar'); await is(b, 'next-total', 'R$ 1.700,00'); await total(b, 'R$ 7.000,00'); await close(a, 'Aluguel')
  ok('estorno do gasto fixo devolve o pendente e retira o gasto do mês')

  // ---------- os dois confirmam o mesmo vencimento ao mesmo tempo
  await tab(a, 'Gastos'); await is(a, 'next-total', 'R$ 1.700,00'); await pay(a, 'Aluguel'); await pay(b, 'Aluguel')
  await Promise.all([a, b].map((p) => main(p, 'Confirmar pagamento')))
  const loser = await Promise.race([a, b].map((p) => p.getByRole('alert').getByText(/já foi pago/).waitFor({ timeout: 25_000 }).then(() => p))); await shot(loser, 'p11-conflito')
  for (const p of [a, b]) { await total(p, 'R$ 8.500,00', 30_000); await is(p, 'next-total', 'R$ 200,00') }
  await main(loser, 'Descartar'); await pause(a, 1000)
  for (const p of [a, b]) assert.equal(await list(p, 'Próximos 2 dias').locator('li', { hasText: 'Aluguel' }).count(), 1)
  ok('16. duas confirmações simultâneas: vale uma, a outra é avisada')

  // ---------- sem internet, com toque repetido
  await b.evaluate(() => navigator.serviceWorker.ready.then(() => 0)); await pause(b, 800); await b.context().setOffline(true)
  await pay(b, 'Energia'); await b.getByRole('button', { name: 'Confirmar pagamento' }).dblclick(); await is(b, 'next-total', 'R$ 0,00'); await b.reload(); await is(b, 'next-total', 'R$ 0,00')
  await b.context().setOffline(false); await total(a, 'R$ 8.700,00', 30_000); await is(a, 'next-total', 'R$ 0,00'); await total(b, 'R$ 8.700,00', 30_000)
  ok('pagamento sem internet é enviado uma vez só quando a conexão volta')

  // ---------- gasto já lançado à mão não é lançado de novo
  await add(b, '5000', 'Condomínio do prédio'); await total(a, 'R$ 8.750,00'); await a.getByRole('button', { name: /^Pagar Condomínio/ }).click()
  await a.getByText('Liga ao gasto que já existe, sem lançar outro.').waitFor(); await shot(a, 'p12-ligar'); await main(a, 'Confirmar pagamento')
  await a.getByTestId('sec-atrasados').waitFor({ state: 'hidden' }); await pause(a, 1500); await total(a, 'R$ 8.750,00'); await total(b, 'R$ 8.750,00')
  ok('compromisso com gasto já lançado se liga a ele, sem duplicar')

  // ---------- gasto criado por pagamento se edita pelo pagamento
  await tab(b, 'Histórico'); await b.getByRole('button', { name: /^Editar Energia/ }).click(); await b.getByRole('dialog', { name: 'Editar pagamento' }).waitFor(); await close(b, 'Editar pagamento')
  // ---------- pausar, cancelar e excluir
  await tab(a, 'Listas'); await a.getByRole('button', { name: /^Gastos fixos/ }).click(); await a.getByRole('button', { name: /^Abrir Internet/ }).click()
  await a.getByRole('button', { name: `Cancelar vencimento de ${br(day(3))}` }).click(); await main(a, 'Cancelar vencimento'); await a.getByText(`Cancelados: ${br(day(3))}`).waitFor()
  await main(a, 'Pausar'); await main(a, 'Reativar'); await a.getByRole('button', { name: 'Pausar' }).waitFor(); await list(a, 'Vencimentos em aberto').locator('li').first().waitFor(); assert.equal(await list(a, 'Vencimentos em aberto').getByText(br(day(3))).count(), 0); await close(a, 'Internet')
  await a.getByRole('button', { name: /^Abrir Energia/ }).click(); await main(a, 'Editar gasto fixo'); await main(a, 'Excluir gasto fixo'); await main(a, 'Excluir'); await a.getByRole('button', { name: /^Abrir Energia/ }).waitFor({ state: 'hidden' })
  await pause(a, 1500); await total(a, 'R$ 8.750,00').catch(() => {}); await tab(a, 'Gastos'); await total(a, 'R$ 8.750,00'); await a.getByText('Energia').first().waitFor()
  ok('cancelar um vencimento, pausar, reativar e excluir sem apagar o que foi pago')

  // ---------- assinatura
  await tab(a, 'Listas'); await a.getByRole('button', { name: /^Assinaturas/ }).click(); await main(a, 'Nova assinatura'); await a.keyboard.type('3990'); await a.getByLabel('Serviço').fill('Filmes'); await a.getByLabel('Último pagamento').fill(day(-45)); await main(a, 'Salvar assinatura')
  await tab(b, 'Gastos'); await is(b, 'late-total', 'R$ 39,90'); await pay(b, 'Filmes'); await main(b, 'Confirmar pagamento'); await total(a.locator('body').page(), 'R$ 8.789,90').catch(() => {})
  await total(b, 'R$ 8.789,90'); await a.getByRole('button', { name: /^Editar Filmes/ }).click(); await a.getByRole('dialog').getByRole('list', { name: 'Histórico de pagamentos' }).locator('li').waitFor(); await main(a, 'Fechar')
  ok('assinatura paga pela mesma confirmação, seguindo o próprio ciclo')

  await tab(a, 'Entrada'); await main(a, 'Adicionar entrada'); await a.keyboard.type('1000000'); await a.getByLabel('Descrição').fill('Salário'); await main(a, 'Salvar entrada')
  await is(b, 'ind-income', 'R$ 10.000,00'); await is(b, 'ind-balance', 'R$ 1.210,10'); await is(b, 'ind-settled', 'R$ 7.000,00'); await is(b, 'ind-debts', 'R$ 0,00')
  await b.evaluate(() => scrollTo(0, 0)); await shot(b, 'p13-inicio'); await b.evaluate(() => scrollTo(0, 420)); await shot(b, 'p14-inicio2')
  await b.getByTestId('sec-indicadores').locator('summary').click(); await b.getByTestId('ind-income').waitFor({ state: 'hidden' }); await pause(b, 200); await b.reload(); await is(b, 'next-total', 'R$ 0,00'); assert.equal(await b.getByTestId('ind-income').isVisible(), false)
  ok('indicadores do mês e seções que lembram se foram recolhidas')

  const tiny = await device('320px', { viewport: { width: 320, height: 600 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, storageState: await a.context().storageState() })
  await tiny.goto(URL); await total(tiny, 'R$ 8.789,90', 20_000); await shot(tiny, 'p15-320'); await tab(tiny, 'Dívidas'); await tiny.getByRole('button', { name: /^Abrir Banco/ }).click(); await shot(tiny, 'p16-320-divida'); await close(tiny, 'Banco')
  await tab(tiny, 'Listas'); await tiny.getByRole('button', { name: /^Gastos fixos/ }).click(); await shot(tiny, 'p17-320-fixos'); await main(tiny, 'Novo gasto fixo'); await shot(tiny, 'p18-320-form')
  assert.deepEqual(errors, []); ok('cabe em 320 px e sem erro de JavaScript'); console.log('FIM pagamentos')
} catch (e) {
  if (SHOTS) for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}/falha-p${i}.png` })
  throw e
} finally { await browser.close() }

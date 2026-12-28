// Cartões, entradas, dívidas e listas entre dois usuários.
import assert from 'node:assert/strict'
import { add, browser, device, devices, errors, ok, shot, SHOTS, signup, tab, total, URL } from './helpers.mjs'

const main = (p, name) => p.getByRole('button', { name, exact: true }).click()
const text = async (l) => (await l.textContent()).replace(/\s/g, ' ')
const until = async (p, fn, what, ms = 20_000) => {
  for (const t0 = Date.now(); !(await fn()); await p.waitForTimeout(50)) if (Date.now() - t0 > ms) throw new Error(`não aconteceu: ${what}`)
}
/** Foto de verdade, grande e retangular, gerada no navegador. */
const picture = async (p, color) => Buffer.from(await p.evaluate((c) => {
  const e = document.createElement('canvas'); e.width = 3000; e.height = 2000
  const x = e.getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 3000, 2000); x.fillStyle = '#fff'; x.beginPath(); x.arc(1500, 1000, 600, 0, 7); x.fill()
  return e.toDataURL('image/png').split(',')[1]
}, color), 'base64')
const addItem = async (p, name, color) => {
  await main(p, 'Adicionar item')
  await p.getByLabel('Nome', { exact: true }).fill(name)
  if (color) {
    await p.locator('input[type=file]').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: await picture(p, color) })
    await p.getByRole('button', { name: 'Trocar foto' }).waitFor()
  }
  await main(p, 'Adicionar')
}

try {
  const a = await device('Paulo')
  const b = await device('Lia', devices['iPhone SE'])
  await a.goto(URL); await signup(a, 'Paulo')
  await a.getByLabel('Nome do grupo').fill('Casa')
  await main(a, 'Criar grupo')
  await total(a, 'R$ 0,00')
  await tab(a, 'Configurações')
  for (const n of ['Cartão Azul', 'Cartão Verde', 'Cartão Velho']) {
    await main(a, 'Adicionar forma de pagamento'); await a.getByLabel('Nome', { exact: true }).fill(n); await main(a, 'Salvar'); await a.getByRole('button', { name: n }).waitFor()
  }
  await a.getByRole('button', { name: 'Cartão Verde' }).click(); await a.getByLabel('Nome', { exact: true }).fill('Cartão Rosa'); await main(a, 'Salvar')
  await a.getByRole('button', { name: 'Cartão Rosa' }).waitFor()
  await b.goto(`${URL}?convite=${await a.getByTestId('invite').textContent()}`); await signup(b, 'Lia')
  await main(b, 'Entrar no grupo'); await total(b, 'R$ 0,00')
  await a.getByRole('button', { name: /^Lia/ }).waitFor()
  await tab(a, 'Gastos'); await a.waitForTimeout(2500)

  await add(a, '5000', 'Tênis', { cat: 'Cartão Velho' }); await total(b, 'R$ 50,00')
  await tab(a, 'Configurações'); await a.getByRole('button', { name: 'Cartão Velho' }).click(); await main(a, 'Remover'); await a.getByRole('dialog', { name: /^Remover/ }).getByRole('button', { name: 'Remover', exact: true }).click()
  await a.getByRole('button', { name: 'Cartão Velho' }).waitFor({ state: 'hidden' })
  await b.waitForTimeout(1500)
  await b.getByRole('button', { name: 'Adicionar gasto' }).click()
  assert.equal(await b.getByRole('button', { name: 'Cartão Velho' }).count(), 0)
  await b.keyboard.type('8990'); await b.getByLabel('Descrição').fill('Farmácia'); await b.getByRole('button', { name: 'Cartão Rosa' }).click()
  const pix = await b.getByRole('button', { name: 'PIX' }).boundingBox()
  assert.ok(pix.x >= 0 && pix.x + pix.width <= 320, 'PIX visível sem rolar para o lado')
  await shot(b, 'x01-gasto-cartao')
  await main(b, 'Salvar despesa'); await total(b, 'R$ 139,90')
  await b.getByText('Paulo · Cartão Velho').waitFor(); await b.getByText('Lia · Cartão Rosa').waitFor()
  await tab(b, 'Histórico'); await b.getByRole('combobox', { name: 'Pago com' }).selectOption({ label: 'Cartão Rosa' }); await b.getByText('em 1 despesa').waitFor()
  await shot(b, 'x02-historico')
  ok('cartões: criar, renomear, remover sem perder o histórico, escolher no gasto e filtrar')

  await tab(a, 'Entrada'); await main(a, 'Adicionar entrada')
  await a.keyboard.type('300000'); await a.getByLabel('Descrição').fill('Salário'); await main(a, 'Salvar entrada')
  await tab(b, 'Entrada')
  await until(b, async () => (await text(b.getByTestId('income-total'))) === 'R$ 3.000,00', 'entrada no outro aparelho')
  assert.equal(await text(b.getByTestId('balance')), 'R$ 2.860,10')
  assert.equal(await b.getByRole('button', { name: /^Editar Salário/ }).count(), 0)
  await shot(b, 'x03-entrada')
  ok('entrada sincroniza, mostra o saldo do mês e só o autor edita')

  await tab(a, 'Dívidas')
  await main(a, 'Adicionar dívida'); await a.keyboard.type('250000'); await a.getByLabel('Dívida', { exact: true }).fill('Empréstimo'); await main(a, 'Salvar dívida')
  await main(a, 'Adicionar dívida'); await a.keyboard.type('120000'); await a.getByLabel('Dívida', { exact: true }).fill('Loja'); await main(a, 'Salvar dívida')
  await tab(b, 'Dívidas')
  await b.getByTestId('open').getByText('Empréstimo').waitFor(); await b.getByTestId('open').getByText('Loja').waitFor()
  const editLoja = async () => { await b.getByRole('button', { name: /^Abrir Loja/ }).click(); await main(b, 'Editar dívida') }
  await editLoja(); await b.getByRole('radio', { name: 'Negociada', exact: true }).click()
  await b.getByLabel(/Como ficou/).fill('12x de R$ 100, todo dia 10'); await shot(b, 'x04-divida'); await main(b, 'Salvar alterações')
  await b.getByRole('dialog', { name: 'Loja' }).getByRole('button', { name: 'Fechar' }).click()
  await a.getByTestId('negotiated').getByText('12x de R$ 100, todo dia 10').waitFor()
  assert.equal(await a.getByTestId('open').getByText('Loja').count(), 0)
  assert.equal(await text(a.getByTestId('debt-total')), 'R$ 3.700,00')
  // acordo: de R$ 1.200,00 por R$ 900,00 em 9 vezes, 3 já pagas antes de usar o app
  await editLoja(); await b.getByLabel('Valor da negociação').fill('90000'); await b.getByLabel('Parcelas', { exact: true }).fill('9'); await b.getByLabel('Já pagas').fill('3')
  await b.getByText(/^3 de 9 pagas, 9x de R\$.100,00/).waitFor(); await b.getByLabel('Já pagas').scrollIntoViewIfNeeded(); await shot(b, 'x12-acordo'); await main(b, 'Salvar alterações')
  await b.getByRole('dialog', { name: 'Loja' }).getByRole('button', { name: 'Fechar' }).click()
  const deal = a.getByTestId('negotiated')
  await deal.getByText('3 de 9 parcelas pagas').waitFor(); await deal.getByText(/^Falta R\$.600,00$/).waitFor(); await deal.getByText(/^era R\$.1\.200,00$/).waitFor()
  assert.equal(await text(a.getByTestId('debt-total')), 'R$ 3.100,00')
  await a.waitForTimeout(600); await shot(a, 'x05-dividas')
  ok('dívida negociada nos dois aparelhos, com valor do acordo, parcelas pagas e quanto falta')

  await tab(a, 'Listas'); await shot(a, 'x06-listas')
  await a.getByRole('button', { name: /^Wishlist/ }).click()
  await addItem(a, 'Air fryer', '#c0392b'); await addItem(a, 'Sofá')
  await tab(b, 'Listas'); await b.getByRole('button', { name: /^Wishlist/ }).click()
  await b.getByRole('list', { name: 'Wishlist' }).locator('li', { hasText: 'Air fryer' }).locator('img').waitFor({ timeout: 25_000 })
  await b.getByText('Sofá').waitFor({ timeout: 25_000 })
  assert.deepEqual(await b.getByRole('list', { name: 'Wishlist' }).locator('li').evaluateAll((l) => l.map((x) => /Air fryer|Sofá/.exec(x.textContent)[0])), ['Air fryer', 'Sofá'])
  await b.getByText(/^Desde \d\d\/\d\d\/\d{4} · hoje$/).first().waitFor()
  const px = await b.locator('li img').first().evaluate((i) => [i.naturalWidth, i.naturalHeight, i.src.length])
  assert.ok(px[0] === 480 && px[1] === 480 && px[2] < 300_000)
  await b.getByRole('button', { name: 'Editar Air fryer' }).click()
  await b.getByText('Na wishlist desde').waitFor(); assert.equal(await b.locator('input[type=date]').count(), 0)
  await main(b, 'Fechar'); await shot(a, 'x07-wishlist')
  ok('wishlist com foto reduzida, data fixa e mais antigos primeiro')
  await b.goBack(); await b.getByRole('heading', { name: 'Listas' }).waitFor()
  ok('voltar do aparelho sai da lista, não do app')

  await b.getByRole('button', { name: /^Essencial/ }).click()
  await a.getByRole('main').getByRole('button', { name: 'Listas' }).click(); await a.getByRole('button', { name: /^Essencial/ }).click()
  await addItem(a, 'Café', '#6b3e1d'); await addItem(a, 'Arroz'); await addItem(a, 'Sabão')
  await b.getByText('Sabão').waitFor()
  await b.getByRole('button', { name: 'Pôr Café no carrinho' }).click(); await b.getByRole('button', { name: 'Pôr Arroz no carrinho' }).click()
  await main(a, 'Ver carrinho (2)')
  await shot(a, 'x08-carrinho'); await main(a, 'Fechar')
  // mercado sem sinal
  await b.evaluate(() => navigator.serviceWorker.ready.then(() => 0)); await b.waitForTimeout(800)
  await b.context().setOffline(true)
  await b.getByRole('button', { name: 'Pôr Sabão no carrinho' }).click()
  await main(b, 'Ver carrinho (3)')
  await b.getByRole('dialog').getByRole('button', { name: 'Tirar Arroz do carrinho' }).click()
  await main(b, 'Finalizar compra')
  await b.waitForTimeout(400)
  await b.reload(); await tab(b, 'Listas'); await b.getByRole('button', { name: /^Essencial/ }).click()
  assert.equal(await b.getByText(/^Comprado em .* · hoje$/).count(), 2)
  await b.locator('li', { hasText: 'Café' }).locator('img').waitFor() // foto sem internet
  await b.context().setOffline(false)
  await until(a, async () => (await a.getByText(/^Comprado em .* · hoje$/).count()) === 2, 'compra finalizada no outro aparelho', 30_000)
  await a.getByText('Ainda não comprado').waitFor()
  await a.getByRole('button', { name: /Ver carrinho/ }).waitFor({ state: 'hidden' })
  await shot(a, 'x09-essencial')
  ok('carrinho compartilhado, finalizado sem internet e sincronizado depois')

  await a.getByRole('button', { name: 'Editar Café' }).click(); await a.getByLabel('Nome', { exact: true }).fill('Café em grãos'); await main(a, 'Tirar foto'); await main(a, 'Salvar alterações')
  await b.getByText('Café em grãos').waitFor()
  assert.equal(await b.locator('li', { hasText: 'Café' }).locator('img').count(), 0)
  await a.getByRole('button', { name: 'Editar Arroz' }).click(); await main(a, 'Excluir da lista'); await main(a, 'Excluir')
  await b.getByText('Arroz').waitFor({ state: 'hidden' })
  ok('lista essencial editável')

  await a.getByRole('button', { name: 'Adicionar gasto' }).click(); await a.getByRole('heading', { name: 'Novo gasto' }).waitFor(); await main(a, 'Fechar')
  ok('adicionar gasto continua disponível dentro das outras abas')
  await tab(a, 'Configurações'); await a.getByRole('radio', { name: 'Claro' }).click()
  await tab(a, 'Gastos'); await a.waitForTimeout(3600); await shot(a, 'x10-claro')
  const tiny = await device('320px', { viewport: { width: 320, height: 600 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, storageState: await b.context().storageState() })
  await tiny.goto(URL); await total(tiny, 'R$ 139,90'); await shot(tiny, 'x11-320')
  assert.deepEqual(errors, []); ok('cabe em 320 px e sem erro de JavaScript')
} catch (e) {
  if (SHOTS) for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}/falha-x${i}.png` })
  throw e
} finally { await browser.close() }

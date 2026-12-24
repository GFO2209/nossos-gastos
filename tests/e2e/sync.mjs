// Dois usuários, dois navegadores isolados, sincronizando pelo Supabase de verdade.
// Uso: APP_URL=http://localhost:4173 npm run test:e2e
import assert from 'node:assert/strict'
import { add, browser, device, devices, errors, ok, PASS, shot, SHOTS, signup, stamp, tab, total, URL } from './helpers.mjs'

try {
  const a = await device('Paulo')
  const b = await device('Lia', devices['iPhone 14'])
  await a.goto(URL)
  await shot(a, '01-entrar')
  await signup(a, 'Paulo')
  await a.getByLabel('Nome do grupo').fill('Casa')
  await a.getByRole('button', { name: 'Criar grupo' }).click()
  await total(a, 'R$ 0,00')
  await tab(a, 'Configurações')
  const code = await a.getByTestId('invite').textContent()
  await shot(a, '02-config')
  await b.goto(`${URL}?convite=${code}`)
  await signup(b, 'Lia')
  await b.getByRole('button', { name: 'Entrar no grupo' }).click()
  await total(b, 'R$ 0,00')
  await a.getByText('Lia').waitFor()
  await tab(a, 'Gastos')
  ok('cadastro, grupo e convite; o administrador vê a nova integrante sem recarregar')
  await a.waitForTimeout(3000) // Realtime conectado

  await add(a, '15000', 'Feira do supermercado', { cat: 'Alimentação' })
  await total(a, 'R$ 150,00', 1000)
  ok(`R$ 150,00 de Paulo chegou para Lia em ${await total(b, 'R$ 150,00', 5000)} ms`)
  await add(b, '65000', 'Conta de luz', { cat: 'Moradia' })
  ok(`R$ 650,00 de Lia chegou para Paulo em ${await total(a, 'R$ 800,00', 5000)} ms`)
  await shot(a, '03-inicio')

  await a.getByRole('button', { name: /^Editar Feira/ }).click()
  await a.getByLabel('Valor').press('End')
  for (let i = 0; i < 5; i++) await a.keyboard.press('Backspace')
  await a.keyboard.type('20050')
  await shot(a, '04-editar')
  await a.getByRole('button', { name: 'Salvar alterações' }).click()
  await total(b, 'R$ 850,50', 5000)
  ok('edição atualiza o outro aparelho')
  assert.equal(await b.getByRole('button', { name: /^Editar Feira/ }).count(), 0)
  ok('ninguém edita gasto de outra pessoa')

  await a.getByRole('button', { name: /^Editar Feira/ }).click()
  await a.getByRole('button', { name: 'Excluir gasto' }).click()
  await shot(a, '05-excluir')
  await a.getByRole('button', { name: 'Cancelar' }).click()
  await a.getByRole('button', { name: 'Salvar alterações' }).waitFor()
  await a.getByRole('button', { name: 'Excluir gasto' }).click()
  await a.getByRole('button', { name: 'Excluir', exact: true }).click()
  await total(b, 'R$ 650,00', 5000)
  ok('exclusão pede confirmação e atualiza o outro aparelho')

  // ---------- sem internet
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => 0))
  await a.reload()
  await total(a, 'R$ 650,00')
  await a.waitForTimeout(800)
  await a.context().setOffline(true)
  await add(a, '1000', 'Pão offline')
  await add(a, '2500', 'Farmácia offline', { cat: 'Saúde' })
  await total(a, 'R$ 685,00', 1000)
  await a.reload() // o app abre do cache e a fila sobrevive
  await total(a, 'R$ 685,00')
  await a.getByText('2 alterações serão enviadas').waitFor()
  await shot(a, '06-offline')
  await total(b, 'R$ 650,00')
  await a.context().setOffline(false)
  await total(b, 'R$ 685,00', 15000)
  await total(a, 'R$ 685,00')
  await a.getByText('Aguardando envio').first().waitFor({ state: 'hidden' })
  ok('lançamentos sem internet são guardados, abertos após recarregar e enviados uma vez só')

  // resposta perdida: o servidor grava, o aparelho não fica sabendo e reenvia
  await a.evaluate(() => {
    const real = window.fetch
    window.posts = 0
    window.fetch = async (u, o) => {
      const r = await real(u, o)
      if (o?.method === 'POST' && /rest\/v1\/expenses/.test(String(u)) && window.posts++ === 0) throw new TypeError('Failed to fetch')
      return r
    }
  })
  await add(a, '500', 'Resposta perdida')
  await total(b, 'R$ 690,00', 5000)
  await a.waitForFunction(() => window.posts >= 2, null, { timeout: 30_000 }) // reenviou
  await a.waitForTimeout(1500)
  await a.getByText('Aguardando envio').first().waitFor({ state: 'hidden', timeout: 25_000 })
  await total(a, 'R$ 690,00'); await total(b, 'R$ 690,00')
  ok('reenvio depois de resposta perdida não duplica')

  // ---------- meses
  const d = new Date(); d.setDate(0)
  const prev = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-15`
  await add(a, '12345', 'Gasto do mês passado', { date: prev })
  await a.waitForTimeout(1500)
  await total(a, 'R$ 690,00'); await total(b, 'R$ 690,00')
  await tab(b, 'Histórico')
  const closed = b.locator(`[data-month="${prev.slice(0, 7)}"]`)
  await closed.getByText('Fechado').waitFor()
  assert.match((await closed.locator('header').textContent()).replace(/\s/g, ' '), /R\$ 123,45/)
  await shot(b, '07-historico')
  ok('mês anterior tem total próprio e não entra no atual')
  await b.getByLabel('Buscar por descrição').fill('farmacia')
  await b.getByText('em 1 despesa').waitFor()
  await b.getByRole('button', { name: 'Limpar' }).click()
  await b.getByRole('combobox', { name: 'Integrante' }).selectOption({ label: 'Lia' })
  await b.getByText('R$ 650,00').first().waitFor()
  await b.getByRole('combobox', { name: 'Categoria' }).selectOption({ label: 'Saúde' })
  await b.getByText('Nenhum gasto encontrado').waitFor()
  await b.getByRole('button', { name: 'Limpar' }).click()
  ok('busca e filtros')

  // virada do mês com o app aberto
  const c = await device('Paulo (virada)')
  await c.goto(URL)
  await c.getByLabel('E-mail').fill(`paulo.${stamp}@example.com`)
  await c.getByLabel('Senha').fill(PASS)
  await c.getByRole('button', { name: 'Entrar', exact: true }).click()
  await total(c, 'R$ 690,00')
  const n = new Date()
  await c.evaluate((ms) => { const D = Date; const off = ms - D.now(); window.Date = class extends D { constructor(...x) { x.length ? super(...x) : super(D.now() + off) } } }, new Date(n.getFullYear(), n.getMonth() + 1, 1, 12).getTime())
  await total(c, 'R$ 0,00', 20_000)
  await shot(c, '08-mes-novo')
  await c.context().close()
  ok('na virada do mês o total zera sozinho; mesma conta em outro aparelho vê os mesmos dados')

  // ---------- permissões
  await tab(a, 'Configurações')
  await a.getByRole('button', { name: /^Lia/ }).click()
  await a.getByRole('radio', { name: /Somente leitura/ }).click()
  await b.getByRole('button', { name: 'Adicionar gasto' }).waitFor({ state: 'hidden' })
  ok('somente leitura tira o botão de lançar na hora')
  await a.getByRole('radio', { name: 'Escuro' }).click()
  await tab(a, 'Gastos')
  await shot(a, '09-escuro')
  await tab(a, 'Configurações')
  await a.getByRole('button', { name: /^Lia/ }).click()
  await a.getByRole('button', { name: 'Remover do grupo' }).click()
  await a.getByRole('button', { name: 'Remover', exact: true }).click()
  await b.getByText('Comece com um grupo').waitFor()
  await b.getByLabel('Código ou link').fill(code)
  await b.getByRole('button', { name: 'Usar convite' }).click()
  await b.getByText('Convite inválido').waitFor()
  await tab(a, 'Gastos')
  await total(a, 'R$ 690,00')
  ok('removida perde o acesso, o código antigo não serve e o total não muda')

  // ---------- computador
  const w = await device('desktop', { viewport: { width: 1280, height: 860 } })
  await w.goto(URL)
  await w.getByLabel('E-mail').fill(`paulo.${stamp}@example.com`)
  await w.getByLabel('Senha').fill(PASS)
  await w.getByRole('button', { name: 'Entrar', exact: true }).click()
  await total(w, 'R$ 690,00')
  await shot(w, '10-desktop')
  await w.getByRole('button', { name: 'Adicionar gasto' }).click()
  await shot(w, '11-desktop-form')
  assert.deepEqual(errors, [])
  ok('nenhum erro de JavaScript')
} catch (e) {
  if (SHOTS) for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}/falha-${i}.png` })
  throw e
} finally {
  await browser.close()
}

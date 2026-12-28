// Ajudantes dos testes ponta a ponta. Criam contas @example.com no projeto apontado.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const { chromium, devices } = createRequire(import.meta.url)('playwright')

export { devices }
export const URL = (process.env.APP_URL ?? 'http://localhost:4173') + '/'
export const SHOTS = process.env.SHOTS
export const stamp = Date.now().toString(36) + process.pid.toString(36) // suítes em paralelo não repetem e-mail
export const PASS = 'senha-de-teste-123'
export const browser = await chromium.launch()
export const errors = []

export async function device(name, opts = devices['Pixel 7']) {
  const ctx = await browser.newContext({ ...opts, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', permissions: ['clipboard-read', 'clipboard-write'] })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  p.setDefaultTimeout(6_000 * Number(process.env.SLOW ?? 1))
  return p
}
export const shot = async (p, n) => {
  await p.waitForTimeout(350)
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && innerWidth <= screen.width), `${n}: conteúdo mais largo que a tela`)
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` })
}
export const signup = async (p, nome) => {
  if (await p.getByRole('button', { name: 'Criar uma conta' }).isVisible()) await p.getByRole('button', { name: 'Criar uma conta' }).click()
  await p.getByLabel('Seu nome').fill(nome)
  await p.getByLabel('E-mail').fill(`${nome.toLowerCase()}.${stamp}@example.com`)
  await p.getByLabel('Senha').fill(PASS)
  await p.getByRole('button', { name: 'Criar conta' }).click()
}
export const add = async (p, digits, desc, { cat, date } = {}) => {
  await p.getByRole('button', { name: 'Adicionar gasto' }).first().click()
  await p.keyboard.type(digits) // o campo de valor já vem focado
  await p.getByLabel('Descrição').fill(desc)
  if (cat) await p.getByRole('dialog').getByRole('button', { name: cat }).click()
  if (date) await p.getByLabel('Data', { exact: true }).fill(date)
  await p.getByRole('button', { name: 'Salvar despesa' }).click()
}
export const tab = (p, n) => p.getByRole('navigation').getByRole('button', { name: n, exact: true }).click()
// SLOW=4 onde o WebSocket é bloqueado e só a verificação periódica (10 s) sincroniza
export const SLOW = Number(process.env.SLOW ?? 1)
export const total = async (p, want, ms = 8000) => {
  ms *= SLOW
  const t0 = Date.now()
  const get = async () => (await p.getByTestId('total').textContent()).replace(/\s/g, ' ')
  while ((await get()) !== want) {
    if (Date.now() - t0 > ms) throw new Error(`total esperado ${want}, na tela ${await get()}`)
    await p.waitForTimeout(25)
  }
  return Date.now() - t0
}
export const main = (p, name) => p.getByRole('button', { name, exact: true }).click()
export const read = async (l) => (await l.textContent()).replace(/\s/g, ' ')
/** Espera um indicador da tela chegar ao valor. */
export const is = async (p, id, want, ms = 30_000) => {
  for (const t0 = Date.now(); ; await p.waitForTimeout(50)) {
    const got = await p.getByTestId(id).count() ? await read(p.getByTestId(id)) : '(ausente)'
    if (got === want) return
    if (Date.now() - t0 > ms) throw new Error(`${id}: esperado ${want}, na tela ${got}`)
  }
}
/** Dia do grupo, n dias depois de hoje (ou antes, se negativo). */
export const day = (n) => new Date(Date.now() + n * 864e5 - 3 * 36e5).toISOString().slice(0, 10)
export const br = (iso) => iso.split('-').reverse().join('/')
/** Duas pessoas no mesmo grupo. */
export async function couple() {
  const a = await device('Paulo'), b = await device('Lia', devices['iPhone SE'])
  await a.goto(URL); await signup(a, 'Paulo'); await a.getByLabel('Nome do grupo').fill('Casa'); await main(a, 'Criar grupo'); await total(a, 'R$ 0,00')
  await tab(a, 'Configurações')
  await b.goto(`${URL}?convite=${await a.getByTestId('invite').textContent()}`); await signup(b, 'Lia'); await main(b, 'Entrar no grupo'); await total(b, 'R$ 0,00')
  await tab(a, 'Gastos')
  return [a, b]
}
export const close = (p, title) => p.getByRole('dialog', { name: title }).getByRole('button', { name: 'Fechar' }).click()
export const ok = (t) => console.log('ok  ', t)

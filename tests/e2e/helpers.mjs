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
export const ok = (t) => console.log('ok  ', t)

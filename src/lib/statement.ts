// Leitura de faturas de cartão: texto ou tabela -> lançamentos, e comparação com o que já existe.
// Nada aqui grava dados. O que não foi lido com certeza vira pendência para a pessoa conferir.
import { addMonths, daysBetween, installmentCents, type Bill, type Expense, type Payment } from './logic.ts'
import { addDays } from './plan.ts'

export type LineKind = 'purchase' | 'credit' | 'payment'
export type Issue = 'date' | 'amount' | 'description' | 'installment' | 'estimated' | 'ocr'
export interface Line {
  id: string
  key: string // identidade do que está na fatura; não muda se a pessoa corrigir o texto
  kind: LineKind
  date: string
  description: string
  amount_cents: number // da parcela
  number: number
  of: number
  issues: Issue[]
}
export interface Statement {
  issuer: string; holder: string; last4: string
  due_on: string; closes_on: string; total_cents: number | null
  lines: Line[]
}
export interface TextLine { text: string; confidence?: number } // confidence: só OCR, de 0 a 100

// ---------------------------------------------------------------- Pedaços de texto

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const DATE = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{4}|[/.-]\d{2})?(?!\d)|\d{1,2}\s*(?:de\s+)?(?:${MONTHS.join('|')})[a-zç]*\.?(?:\s*(?:de\s+|/)?\d{4})?)`
const AMOUNT = String.raw`(?:[-−–+]\s*)?(?:R\$\s*)?(?:[-−–+]\s*)?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}(?!\d)(?:\s*[-−–](?=\s|$))?`
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const tokens = (s: string) => new Set(plain(s).split(' ').filter((w) => w.length > 2 && !/^\d+$/.test(w)))

export function parseAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : null
  const s = String(value ?? '').replace(/\s|R\$/g, '').replace(/[−–]/g, '-')
  if (!/\d/.test(s)) return null
  const negative = s.includes('-') || /^\(.*\)$/.test(s)
  const digits = s.replace(/[^\d.,]/g, '')
  const decimal = /[.,]\d{1,2}$/.exec(digits)
  const whole = (decimal ? digits.slice(0, decimal.index) : digits).replace(/\D/g, '')
  const cents = Number(whole || 0) * 100 + (decimal ? Number(decimal[0].slice(1).padEnd(2, '0')) : 0)
  return negative ? -cents : cents
}

interface LooseDate { y: number | null; m: number; d: number }
function readDate(value: unknown): LooseDate | null {
  if (value instanceof Date) return Number.isNaN(+value) ? null : { y: value.getUTCFullYear(), m: value.getUTCMonth() + 1, d: value.getUTCDate() }
  const s = String(value ?? '').trim().toLowerCase()
  let r = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (r) return valid({ y: +r[1], m: +r[2], d: +r[3] })
  r = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?/.exec(s)
  if (r) return valid({ y: r[3] ? +r[3] + (r[3].length === 2 ? 2000 : 0) : null, m: +r[2], d: +r[1] })
  r = new RegExp(String.raw`^(\d{1,2})\s*(?:de\s+)?(${MONTHS.join('|')})[a-zç]*\.?(?:\s*(?:de\s+|/)?(\d{4}))?`).exec(s)
  return r ? valid({ y: r[3] ? +r[3] : null, m: MONTHS.indexOf(r[2]) + 1, d: +r[1] }) : null
}
const valid = (x: LooseDate) => {
  const t = new Date(Date.UTC(x.y ?? 2028, x.m - 1, x.d)) // 2028 é bissexto: aceita 29/02 sem ano
  return t.getUTCMonth() === x.m - 1 && t.getUTCDate() === x.d ? x : null
}
const iso = (y: number, x: LooseDate) => new Date(Date.UTC(y, x.m - 1, Math.min(x.d, new Date(Date.UTC(y, x.m, 0)).getUTCDate()))).toISOString().slice(0, 10)

/** Sem ano na fatura: o mais recente antes do fechamento; numa parcela, o que combina com o número dela. */
function resolveDate(x: LooseDate, ref: string, number: number): { date: string; estimated: boolean } {
  let date = x.y ? iso(x.y, x) : ''
  if (!date) {
    const target = Date.parse(addMonths(ref, 1 - number))
    const years = Array.from({ length: 6 }, (_, i) => iso(+ref.slice(0, 4) - i, x)).filter((d) => d <= addDays(ref, 3))
    date = number > 1 ? years.sort((a, b) => Math.abs(Date.parse(a) - target) - Math.abs(Date.parse(b) - target))[0] : years[0]
  }
  // vários bancos mostram a data em que a parcela foi lançada, não a da compra
  if (number > 1 && daysBetween(date, ref) <= 28) return { date: addMonths(date, 1 - number), estimated: true }
  return { date, estimated: false }
}

const PARCEL = /(?:[-–(]\s*)?(?:parc(?:ela|\.)?\s*)?(?<!\d)(\d{1,2})\s*(?:\/|\bde\b)\s*(\d{1,2})(?!\d)\)?/gi
function readParcel(text: string): { number: number; of: number; description: string; lost: boolean } {
  let found: RegExpExecArray | null = null
  for (const m of text.matchAll(PARCEL)) if (+m[1] >= 1 && +m[1] <= +m[2] && +m[2] >= 2 && +m[2] <= 48) found = m as RegExpExecArray
  const clean = (s: string) => s.replace(/\s{2,}/g, ' ').replace(/^[\s\-–•·*:|]+|[\s\-–•·:|(]+$/g, '').trim()
  if (found) return { number: +found[1], of: +found[2], description: clean(text.slice(0, found.index) + ' ' + text.slice(found.index + found[0].length)), lost: false }
  return { number: 1, of: 1, description: clean(text), lost: /\bparc(ela|\.)?\s*\d/i.test(text) }
}

const PAYMENT = /^(pagamento|pagto|pgto|pag )|pagamento (recebido|efetuado|de fatura|online|on line)|obrigad[oa] pelo pagamento/
const CREDIT = /estorno|credito (de|em|ref)|cancelamento|devolucao|cashback|reembolso/
const NOISE = /saldo (anterior|financiado|devedor|em aberto|restante)|total (da|de|do|desta|dos|geral|a pagar|nacional|internacional|para)|sub ?total|^total\b|limite|pagamento minimo|valor (total|da fatura|minimo)|vencimento|melhor (data|dia)|proxim[ao]s? (fatura|fechamento)|encargos? maxim|taxa de juros|fatura anterior/
const FUTURE = /(proximas? faturas?|lancamentos? futuros?|parcelas? futuras?|compras parceladas (a vencer|futuras)|demais faturas)/
const SECTION = /^(lancamentos?|transac(ao|oes)|compras?|despesas?|pagamentos?|movimentac(ao|oes)|cartao|detalhamento|resumo)\b/

function makeLine(raw: { description: string; amount: number | null; date: LooseDate | null; parcel?: string }, ref: string, confidence?: number): Omit<Line, 'id' | 'key'> {
  const p = raw.parcel && /\d/.test(raw.parcel) ? { ...readParcel(raw.parcel), description: raw.description.trim() } : readParcel(raw.description)
  const issues: Issue[] = []
  let date = ''
  if (raw.date) {
    const r = resolveDate(raw.date, ref, p.number)
    date = r.date
    if (r.estimated) issues.push('estimated')
  } else issues.push('date')
  if (!raw.amount) issues.push('amount')
  if (!p.description) issues.push('description')
  if (p.lost) issues.push('installment')
  if (confidence !== undefined && confidence < 80) issues.push('ocr')
  const name = plain(p.description), amount = raw.amount ?? 0
  const kind: LineKind = PAYMENT.test(name) ? 'payment' : amount < 0 || CREDIT.test(name) ? 'credit' : 'purchase'
  return { kind, date, description: p.description.slice(0, 120), amount_cents: Math.abs(amount), number: kind === 'purchase' ? p.number : 1, of: kind === 'purchase' ? p.of : 1, issues }
}

/** Compras idênticas na mesma fatura recebem ordem, para não serem confundidas com repetição. */
function withKeys(lines: Omit<Line, 'id' | 'key'>[]): Line[] {
  const seen = new Map<string, number>()
  return lines.map((l) => {
    const base = [l.kind, l.date, plain(l.description), l.amount_cents, l.of].join('|')
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return { ...l, key: `${base}|${n}`, id: `${base}|${l.number}|${n}` }
  })
}

// ---------------------------------------------------------------- Cabeçalho

const ISSUERS = ['Nubank', 'Itaú', 'Itaucard', 'Bradesco', 'Santander', 'Banco do Brasil', 'Ourocard', 'Caixa', 'C6 Bank', 'Banco Inter', 'Mercado Pago', 'PicPay', 'Neon', 'Banco PAN', 'XP', 'BTG', 'Will Bank', 'Sicredi', 'Sicoob', 'Safra', 'Porto', 'Riachuelo', 'Renner', 'Credicard', 'Digio', 'Next', 'PagBank']

function readHeader(texts: string[], today: string): Omit<Statement, 'lines'> {
  const flat = texts.map((t) => t.normalize('NFC'))
  const find = (label: RegExp, value: string, skip?: RegExp) => {
    for (let i = 0; i < flat.length; i++) {
      const at = label.exec(flat[i])
      if (!at || skip?.test(plain(flat[i].slice(Math.max(0, at.index - 14), at.index + at[0].length)))) continue
      // o valor pode estar na mesma linha ou, em cabeçalhos em colunas, na de baixo
      const same = new RegExp(value, 'i').exec(flat[i].slice(at.index + at[0].length))
      if (same) return same[0]
      for (const below of [flat[i + 1], flat[i + 2]]) {
        const hit = below && new RegExp(value, 'i').exec(below)
        if (hit) return hit[0]
      }
    }
    return ''
  }
  const near = (text: string, ref: string) => {
    const d = readDate(text)
    if (!d) return ''
    if (d.y) return iso(d.y, d)
    const y = +ref.slice(0, 4)
    return [y - 1, y, y + 1].map((n) => iso(n, d)).sort((a, b) => Math.abs(daysBetween(ref, a)) - Math.abs(daysBetween(ref, b)))[0]
  }
  const due_on = near(find(/vencimento|vence(?: em)?|pague at[ée]/i, DATE, /proxim/), today)
  const closes_on = near(find(/fechamento|data de corte|fechad[ao] em|emiss[ãa]o/i, DATE, /proxim|previs/), due_on || today)
  const total = find(/total (?:desta|da|a pagar)[^\d]*|valor (?:total|da fatura)|total:?\s*(?=R\$)/i, AMOUNT, /proxim|anterior|minimo|limite/)
  const all = flat.join('\n')
  const known = plain(all)
  return {
    due_on, closes_on: closes_on && due_on && closes_on >= due_on ? '' : closes_on,
    total_cents: total ? parseAmount(total) : null,
    last4: /(?:final|terminad[oa] em|cart[ãa]o[^\d\n]{0,20}|[•*xX.]{3,}\s*)\s*(\d{4})(?![\d/.,-])/i.exec(all)?.[1] ?? '',
    holder: (/(?:[Tt]itular|TITULAR|[Nn]ome no cart[ãa]o)\s*:?\s*([\p{Lu}][\p{L} ]{4,60})/u.exec(all)?.[1] ?? '').trim(),
    issuer: ISSUERS.find((n) => ` ${known} `.includes(` ${plain(n)} `)) ?? '',
  }
}

// ---------------------------------------------------------------- Texto (PDF e OCR)

export function parseText(rows: TextLine[], today: string): Statement {
  const head = readHeader(rows.map((r) => r.text), today)
  const ref = head.closes_on || (head.due_on ? addDays(head.due_on, -7) : today)
  const lines: Omit<Line, 'id' | 'key'>[] = []
  let future = false
  for (const row of rows) {
    const text = row.text.replace(/\u00a0/g, ' ').replace(/\s{2,}/g, ' ').trim()
    const name = plain(text)
    // "compras parceladas - próximas faturas" repete as mesmas compras: contar de novo duplicaria
    if (FUTURE.test(name)) { if (!new RegExp(`^${DATE}`, 'i').test(text)) future = true; continue }
    if (future && SECTION.test(name) && !new RegExp(AMOUNT).test(text)) future = false
    if (future) continue
    // duas colunas na mesma altura viram uma linha com dois lançamentos
    for (const part of text.split(new RegExp(String.raw`(?<=,\d{2}\s?[-−–]?)\s+(?=${DATE}\s+\S)`, 'i'))) {
      const start = new RegExp(`^(?:[^\\d\\n]{0,3})(${DATE})\\s+(.+)$`, 'i').exec(part)
      if (!start) continue
      const amounts = [...start[2].matchAll(new RegExp(AMOUNT, 'g'))]
      if (!amounts.length) continue
      const last = amounts[amounts.length - 1] // compra internacional traz dólar e real
      const description = start[2].slice(0, amounts[0].index).replace(/\b(US\$|USD|EUR|BRL|R\$)\s*$/i, '')
      if (NOISE.test(plain(description))) continue
      lines.push(makeLine({ description, amount: parseAmount(last[0]), date: readDate(start[1]) }, ref, row.confidence))
    }
  }
  return { ...head, lines: withKeys(lines) }
}

/** Junta pedaços posicionados em linhas; página com duas colunas de lançamentos é lida uma coluna por vez. */
export interface Piece { x: number; y: number; w: number; h: number; text: string; confidence?: number }
export function toLines(pieces: Piece[], width: number): TextLine[] {
  const starts = pieces.filter((p) => new RegExp(`^${DATE}`, 'i').test(p.text.trim())).map((p) => p.x)
  const right = starts.filter((x) => x > width * 0.42).sort((a, b) => a - b)
  const left = starts.filter((x) => x < width * 0.3)
  // só separa se as duas colunas tiverem várias datas alinhadas
  const aligned = right.length >= 3 && left.length >= 3 && right[Math.floor(right.length / 2)] - right[0] < width * 0.04
  const cut = aligned ? right[0] - 2 : Infinity
  return [pieces.filter((p) => p.x < cut), pieces.filter((p) => p.x >= cut)].flatMap((column) => {
    const rows: Piece[][] = []
    for (const p of [...column].filter((q) => q.text.trim()).sort((a, b) => a.y - b.y)) {
      const row = rows.find((r) => Math.abs(r[0].y - p.y) < Math.max(r[0].h, p.h) * 0.5)
      if (row) row.push(p); else rows.push([p])
    }
    return rows.map((r) => {
      r.sort((a, b) => a.x - b.x)
      const scores = r.flatMap((p) => p.confidence ?? [])
      return {
        text: r.reduce((t, p, i) => t + (i && p.x - (r[i - 1].x + r[i - 1].w) > p.h * 0.12 ? ' ' : '') + p.text, ''),
        ...(scores.length ? { confidence: Math.min(...scores) } : {}),
      }
    })
  })
}

// ---------------------------------------------------------------- Tabelas (CSV e XLSX)

export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/).slice(0, 15).join('\n')
  const sep = [';', '\t', ','].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = [[]]
  let cell = '', quoted = false
  const push = () => { rows[rows.length - 1].push(cell.trim()); cell = '' }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false; else cell += c }
    else if (c === '"') quoted = true
    else if (c === sep) push()
    else if (c === '\n') { push(); rows.push([]) }
    else if (c !== '\r') cell += c
  }
  push()
  return rows.filter((r) => r.some(Boolean))
}

const COLUMNS = {
  date: /^(data|date|data (da |de )?(compra|transacao|lancamento|movimento)|dt.*)$/,
  description: /^(descricao|title|titulo|lancamento|estabelecimento|historico|description|descricao da transacao|loja|movimentacao)$/,
  amount: /^(valor|amount|valor (em )?(r|rs|brl|reais)|valor da (compra|parcela|transacao)|valor r)$/,
  parcel: /^(parcelas?|tipo|tipo de compra|installments?|n parcela)$/,
  last4: /^(final do cartao|cartao|final)$/,
}
export function parseTable(rows: unknown[][], today: string): Statement {
  const cell = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? ''))
  let at = -1
  let col: Record<keyof typeof COLUMNS, number> = { date: -1, description: -1, amount: -1, parcel: -1, last4: -1 }
  for (let i = 0; i < rows.length && at < 0; i++) {
    const names = rows[i].map((v) => plain(cell(v)))
    const found = Object.fromEntries(Object.entries(COLUMNS).map(([k, re]) => {
      const hits = names.flatMap((n, j) => (re.test(n) ? [j] : []))
      return [k, hits.length ? hits[k === 'amount' ? hits.length - 1 : 0] : -1] // com dólar e real, o real vem por último
    })) as typeof col
    if (found.date >= 0 && found.amount >= 0 && found.description >= 0) { at = i; col = found }
  }
  if (at < 0) return parseText(rows.map((r) => ({ text: r.map((v) => (typeof v === 'number' ? v.toFixed(2).replace('.', ',') : v instanceof Date ? cell(v) : cell(v))).join(' ') })), today)
  const head = readHeader(rows.slice(0, at).map((r) => r.map(cell).join(' ')), today)
  const body = rows.slice(at + 1).filter((r) => cell(r[col.date]) || cell(r[col.amount]))
  const dates = body.flatMap((r) => { const d = readDate(r[col.date]); return d?.y ? [iso(d.y, d)] : [] }).sort()
  const ref = head.closes_on || (head.due_on ? addDays(head.due_on, -7) : dates[dates.length - 1] || today)
  const amounts = body.map((r) => parseAmount(r[col.amount]) ?? 0)
  // alguns bancos exportam compras como valores negativos
  const flip = amounts.filter((n) => n < 0).length > amounts.filter((n) => n > 0).length ? -1 : 1
  const lines = body.flatMap((r, i) => {
    const description = cell(r[col.description])
    if (NOISE.test(plain(description)) && !readDate(r[col.date])) return []
    return [makeLine({ description, amount: amounts[i] * flip || null, date: readDate(r[col.date]), parcel: col.parcel >= 0 ? cell(r[col.parcel]) : undefined }, ref)]
  })
  const last4 = head.last4 || (col.last4 >= 0 ? /(\d{4})\s*$/.exec(cell(rows[at + 1]?.[col.last4]))?.[1] ?? '' : '')
  return { ...head, last4, lines: withKeys(lines) }
}

// ---------------------------------------------------------------- Comparação com o app

export type Match =
  | { state: 'new' }
  | { state: 'same'; id: string; sure: boolean } // já está no app, na fatura certa
  | { state: 'move'; id: string; sure: boolean } // já está no app, em outra fatura
  | { state: 'skip'; reason: string }

export function likeness(a: string, b: string): number {
  const x = tokens(a), y = tokens(b)
  if (!x.size || !y.size) return 0
  let n = 0
  for (const w of x) if ([...y].some((v) => v === w || (w.length > 4 && v.length > 4 && (v.startsWith(w) || w.startsWith(v))))) n++
  return n / Math.min(x.size, y.size)
}

/** Para cada lançamento, no máximo uma compra do app, e cada compra do app serve a um só lançamento. */
export function matchLines(lines: Line[], { cardId, month, expenses, bills, payments }: {
  cardId: string; month: string /* AAAA-MM-01 da fatura */; expenses: Expense[]; bills: Bill[]; payments: Payment[]
}): Map<string, Match> {
  const out = new Map<string, Match>()
  const mine = expenses.filter((e) => e.card_id === cardId)
  const monthOfBill = new Map(bills.map((b) => [b.id, b.ref_month]))
  const pairs: { line: Line; expense: Expense; score: number; sure: boolean }[] = []
  for (const line of lines) {
    if (line.kind !== 'purchase' || !line.amount_cents) continue
    for (const e of mine) {
      if ((e.installments ?? 1) !== line.of) continue
      if (e.import_key && e.import_key === line.key) { pairs.push({ line, expense: e, score: 100, sure: true }); continue }
      const gap = Math.abs(installmentCents(e.amount_cents, line.of, line.number) - line.amount_cents)
      if (gap > (line.of > 1 ? line.of : 0)) continue
      const days = line.date ? Math.abs(daysBetween(e.spent_on, line.date)) : 99
      const like = likeness(e.description, line.description)
      if (line.of === 1 ? days > 4 : false) continue
      const sure = line.of === 1 ? days <= 1 || like >= 0.5 : days <= 10 || like >= 0.5
      pairs.push({ line, expense: e, sure, score: like * 10 - Math.min(days, 60) / 10 - gap / 100 + (sure ? 5 : 0) })
    }
  }
  const used = new Set<string>()
  for (const p of pairs.sort((a, b) => b.score - a.score)) {
    if (used.has(p.expense.id) || out.has(p.line.id)) continue
    used.add(p.expense.id)
    const anchor = addMonths(month, 1 - p.line.number)
    const now = p.expense.invoice_id ? monthOfBill.get(p.expense.invoice_id) : null
    out.set(p.line.id, { state: now === anchor ? 'same' : 'move', id: p.expense.id, sure: p.sure })
  }
  const previous = bills.find((b) => b.card_id === cardId && b.ref_month === addMonths(month, -1))
  const cardBills = new Set(bills.filter((b) => b.card_id === cardId).map((b) => b.id))
  const paidUsed = new Set<string>()
  for (const line of lines) {
    if (out.has(line.id)) continue
    if (line.kind === 'purchase') { out.set(line.id, { state: 'new' }); continue }
    const found = payments.find((p) => !paidUsed.has(p.id) && cardBills.has(p.invoice_id) && p.amount_cents === line.amount_cents && (p.kind ?? 'payment') === line.kind && Math.abs(daysBetween(p.paid_on, line.date || p.paid_on)) <= 7)
    if (found) { paidUsed.add(found.id); out.set(line.id, { state: 'same', id: found.id, sure: true }) }
    else if (line.kind === 'payment' && !previous?.rest) out.set(line.id, { state: 'skip', reason: 'A fatura anterior não tem valor em aberto no app.' })
    else out.set(line.id, { state: 'new' })
  }
  return out
}

/** Categoria: primeiro o que o grupo já usou para o mesmo lugar, depois palavras conhecidas. */
const WORDS: [RegExp, RegExp][] = [
  [/super|mercad|atacad|hortifrut|padaria|panific|acougue|assai|carrefour|pao de acucar|sams club|mateus|cometa/, /mercad|aliment|feira/],
  [/ifood|rappi|restaur|lanch|burger|pizza|bar |cafe|sushi|mc ?donald|subway|sorvet|churrasc/, /ifood|restaur|delivery|lanche|aliment/],
  [/posto|combust|shell|ipiranga|petrobras|gasolin/, /gasolin|combust|transporte|carro/],
  [/uber|99 ?app|99 ?pop|99 ?tecn|taxi|metro|onibus|estaciona|pedagio|sem parar/, /uber|transporte|carro/],
  [/farma|drog|pague menos|hospital|clinic|medic|odonto|dent|laborat|saude|unimed|hapvida/, /saude|farmac/],
  [/netflix|spotify|disney|prime video|hbo|max |globoplay|cinema|ingresso|steam|playstation|xbox|show/, /lazer|assinatura|streaming/],
  [/energia|enel|cagece|agua|condomin|aluguel|internet|claro|vivo|tim |oi fibra|gas /, /moradia|casa|contas/],
  [/escola|colegio|faculd|univers|curso|livrar|udemy/, /educa|estudo/],
  [/amazon|mercado ?livre|magalu|magazine|shopee|shein|americanas|renner|riachuelo|zara|c a |casas bahia|aliexpress/, /compra/],
]
export function guessCategory(description: string, expenses: Expense[], categories: { id: string; name: string; archived: boolean }[]): string | null {
  const active = categories.filter((c) => !c.archived)
  const name = plain(description)
  const before = expenses.filter((e) => e.category_id && active.some((c) => c.id === e.category_id))
  const known = before.find((e) => plain(e.description) === name) ?? before.find((e) => likeness(e.description, description) === 1)
  if (known) return known.category_id
  for (const [store, category] of WORDS) if (store.test(`${name} `)) return active.find((c) => category.test(plain(c.name)))?.id ?? null
  return null
}

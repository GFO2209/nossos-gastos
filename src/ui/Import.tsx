// Importar fatura: escolher o arquivo, conferir tudo, confirmar. Nada é gravado antes da confirmação.
import { AlertTriangle, CheckCircle2, ChevronDown, FileUp, Trash2, Undo2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { daysBetween, formatBRL, formatDate, formatMoment, type Bill, type Expense, type ImportRow, type Part, type Payment } from '../lib/logic.ts'
import { ACCEPT, ReadError, readStatement, type ReadResult } from '../lib/read-file.ts'
import { guessCategory, matchLines, plain, type Issue, type Line, type LineKind, type Match } from '../lib/statement.ts'
import { importInvoice, notify, undoImport, type Card, type Group, type State } from '../lib/store.ts'
import { Confirm, Dialog, Empty, ErrorText, memberName, useAction } from './common.tsx'
import { Labeled, MoneyInput } from './fields.tsx'

const ISSUES: Record<Issue, string> = {
  date: 'Data não identificada', amount: 'Valor não identificado', description: 'Estabelecimento não identificado', installment: 'Parcela não identificada',
  estimated: 'Data da compra calculada pela parcela', ocr: 'Leitura da imagem incerta',
}
const KINDS: Record<LineKind, string> = { purchase: 'Compra', credit: 'Crédito ou estorno', payment: 'Pagamento recebido' }
interface Row { line: Line; category: string | null; use: 'auto' | 'new' | 'skip'; seen: boolean }

/** O que ainda impede gravar esta linha. */
const blockers = (l: Line, today: string): Issue[] => [
  ...(!l.date || l.date > today || l.date < '2000-01-01' ? ['date' as const] : []), ...(l.amount_cents < 1 ? ['amount' as const] : []), ...(!l.description.trim() ? ['description' as const] : []),
  ...(l.number < 1 || l.number > l.of || l.of > 48 ? ['installment' as const] : []),
]

export function ImportDialog({ s, group, bills, parts, expenses, payments, today, onClose }: {
  s: State; group: Group; bills: Bill[]; parts: Part[]; expenses: Expense[]; payments: Payment[]; today: string; onClose: () => void
}) {
  const cards = s.cards.filter((c) => c.kind === 'credit' && !c.archived)
  const input = useRef<HTMLInputElement>(null)
  const id = useRef(crypto.randomUUID()) // o mesmo em toda tentativa de confirmar
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const [asking, setAsking] = useState(false)
  const [progress, setProgress] = useState('')
  const [problem, setProblem] = useState('')
  const [read, setRead] = useState<ReadResult | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [cardId, setCardId] = useState('')
  const [due, setDue] = useState('')
  const [closes, setCloses] = useState('')
  const [total, setTotal] = useState(0)
  const [openRow, setOpenRow] = useState<string | null>(null)
  const { busy, error, run, setError } = useAction()

  const start = async (f: File, pass?: string) => {
    setFile(f); setProblem(''); setProgress('Abrindo o arquivo…')
    try {
      const r = await readStatement(f, today, setProgress, pass)
      const { statement: st } = r
      const byDigits = st.last4 ? cards.filter((c) => c.last4 === st.last4) : []
      const issuer = plain(st.issuer)
      const byName = issuer ? cards.filter((c) => plain(c.name).includes(issuer) || issuer.includes(plain(c.name))) : []
      const holder = plain(st.holder).split(' ')[0]
      const byHolder = holder ? cards.filter((c) => plain(`${c.holder} ${c.name}`).split(' ').includes(holder)) : []
      // só escolhe sozinho se restar um cartão; na dúvida, pergunta
      const found = [byDigits, byName, byHolder].find((l) => l.length === 1)?.[0] ?? (cards.length === 1 ? cards[0] : undefined)
      setCardId(found?.id ?? ''); setDue(st.due_on); setCloses(st.closes_on); setTotal(st.total_cents ?? 0)
      setRows(st.lines.map((line) => ({ line, category: line.kind === 'purchase' ? guessCategory(line.description, expenses, s.categories) : null, use: 'auto', seen: false })))
      id.current = crypto.randomUUID()
      setRead(r); setAsking(false)
    } catch (e) {
      if (e instanceof ReadError) { setAsking(e.password); setProblem(e.message) }
      else { console.error(e); setProblem(navigator.onLine ? 'Falha ao processar o arquivo. Feche e abra o aplicativo e tente de novo.' : 'Sem internet. O leitor de faturas precisa ser baixado na primeira vez.') }
    }
    setProgress('')
  }

  // vencimento em dia útil pode passar para o mês seguinte: vale o mês de referência da fatura que já existe
  const month = due ? (bills.find((b) => b.card_id === cardId && (b.due_on === due || b.due_original === due))?.ref_month ?? `${due.slice(0, 7)}-01`) : ''
  const matches = useMemo(() => (cardId && month ? matchLines(rows.map((r) => r.line), { cardId, month, expenses: expenses.filter((e) => !e.pending), bills, payments }) : new Map<string, Match>()), [rows, cardId, month, expenses, bills, payments])
  const stateOf = (r: Row): Match => r.use === 'skip' ? { state: 'skip', reason: 'Você escolheu não importar.' } : r.use === 'new' ? { state: 'new' } : matches.get(r.line.id) ?? { state: 'new' }
  const view = rows.map((r) => ({ r, m: stateOf(r), stop: blockers(r.line, today) }))
  const doubtful = (x: (typeof view)[number]) => x.m.state !== 'skip' && !x.r.seen && (x.stop.length > 0 || x.r.line.issues.some((i) => i !== 'date' && i !== 'amount' && i !== 'description') || ((x.m.state === 'same' || x.m.state === 'move') && !x.m.sure))
  const blocked = view.filter((x) => (x.m.state === 'new' || x.m.state === 'move') && x.stop.length > 0)

  const buys = rows.filter((r) => r.line.kind === 'purchase' && r.use !== 'skip')
  const net = rows.filter((r) => r.use !== 'skip' && r.line.kind !== 'payment').reduce((t, r) => t + (r.line.kind === 'credit' ? -1 : 1) * r.line.amount_cents, 0)
  const divided = buys.filter((r) => r.line.of > 1)
  const futureCount = divided.reduce((t, r) => t + r.line.of - r.line.number, 0)
  const futureCents = divided.reduce((t, r) => t + (r.line.of - r.line.number) * r.line.amount_cents, 0)
  const newOnes = view.filter((x) => x.m.state === 'new')
  // limite: só o que ainda não estava no aplicativo
  const newLimit = newOnes.filter((x) => x.r.line.kind === 'purchase').reduce((t, x) => t + x.r.line.amount_cents * (x.r.line.of - x.r.line.number + 1), 0)
  const repeated = view.filter((x) => x.m.state === 'same' || x.m.state === 'move').length
  const bill = bills.find((b) => b.card_id === cardId && b.ref_month === month)
  const known = new Set(view.flatMap((x) => (x.m.state === 'same' || x.m.state === 'move' ? [x.m.id] : [])))
  const missing = bill ? parts.filter((p) => p.invoice_id === bill.id && !known.has(p.expense.id)) : []
  const before = [...s.rows.invoice_imports.values()].filter((i) => !i.undone_at && ((read && i.file_hash === read.hash) || (bill && i.invoice_id === bill.id)))
  const gap = total ? total - net : 0

  const edit = (key: string, patch: Partial<Line>, more: Partial<Row> = {}) => setRows((l) => l.map((r) => (r.line.id === key ? { ...r, ...more, line: { ...r.line, ...patch } } : r)))
  const confirm = () => run(async () => {
    if (!cardId) return 'Escolha o cartão desta fatura.'
    if (!due) return 'Informe o vencimento da fatura.'
    if (blocked.length) { setOpenRow(blocked[0].r.line.id); return `Faltam dados em ${blocked.length === 1 ? '1 lançamento' : `${blocked.length} lançamentos`}. Corrija ou escolha não importar.` }
    if (!navigator.onLine) return 'Sem internet. A conferência fica aberta: tente de novo quando a conexão voltar.'
    const st = read!.statement
    const r = await importInvoice({
      id: id.current, card_id: cardId, due_on: due, closes_on: closes || null, total_cents: total || null, file_name: file!.name, file_hash: read!.hash, issuer: st.issuer, holder: st.holder, last4: st.last4,
      lines: view.filter((x) => x.m.state !== 'skip' && !(x.m.state === 'same' && x.r.line.kind !== 'purchase')).map(({ r: { line: l, category, use }, m }) => ({
        kind: l.kind, key: use === 'new' ? `${l.key}|${id.current}` : l.key, description: l.description.trim(), date: l.date, amount_cents: l.amount_cents, number: l.number, of: l.of, category_id: category,
        expense_id: m.state === 'same' || m.state === 'move' ? m.id : null,
      })),
    })
    if (r.error !== undefined) return `A importação não foi feita e nada mudou. ${r.error}`
    notify(r.data.created ? `Fatura importada: ${r.data.created} ${r.data.created === 1 ? 'novo' : 'novos'}` : 'Nada novo: tudo já estava no app')
    onClose()
    return null
  })

  if (!read) return (
    <Dialog title="Importar fatura" onClose={onClose} full>
      <div className="grid gap-4 pt-2">
        <p className="text-muted">Escolha a fatura em PDF, foto, CSV ou XLSX. Ela é lida neste aparelho e você confere tudo antes de salvar.</p>
        <input ref={input} type="file" accept={ACCEPT} className="hidden" aria-label="Arquivo da fatura" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setPassword(''); setAsking(false); start(f) } }} />
        <button className="card grid justify-items-center gap-3 px-5 py-10 text-accent disabled:opacity-60" disabled={!!progress} onClick={() => input.current?.click()}>
          <FileUp size={40} strokeWidth={1.6} aria-hidden /><span className="font-semibold">Escolher arquivo</span>
        </button>
        {progress && <p role="status" className="text-center text-muted">{progress}</p>}
        <ErrorText>{problem}</ErrorText>
        {asking && file && !progress && (
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (password) start(file, password) }}>
            <Labeled label="Senha do PDF"><input type="password" className="field" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></Labeled>
            <p className="px-1 text-[15px] text-muted">A senha é usada só agora e não é guardada nem enviada.</p>
            <button className="btn btn-primary" disabled={!password}>Abrir</button>
          </form>
        )}
      </div>
    </Dialog>
  )

  const stat = (label: string, value: string, id: string) => <div className="flex justify-between gap-3 px-4 py-1.5 first:pt-3 last:pb-3"><dt className="text-muted">{label}</dt><dd className="money font-semibold" data-testid={id}>{value}</dd></div>
  const warn = (key: string, text: string) => <p key={key} role="status" className="flex gap-2.5 rounded-2xl bg-warn-bg px-4 py-3 text-[15px] text-warn-ink"><AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden /><span className="min-w-0">{text}</span></p>
  const doubts = view.filter(doubtful)
  return (
    <Dialog title="Conferir fatura" onClose={onClose} full>
      <div className="grid grid-cols-1 gap-4 pt-2">
        <p className="truncate text-[15px] text-muted">{file?.name}{read.statement.issuer && ` · ${read.statement.issuer}`}{read.statement.holder && ` · ${read.statement.holder}`}</p>
        <Labeled label="Cartão" error={!cardId ? 'Cartão não identificado. Escolha qual é.' : undefined}>
          <select className="field" value={cardId} onChange={(e) => setCardId(e.target.value)}><option value="">Escolher</option>{cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </Labeled>
        <div className="grid grid-cols-2 gap-3">
          <Labeled label="Vencimento" error={!due ? 'Não identificado.' : undefined}><input type="date" className="field px-3" value={due} onChange={(e) => setDue(e.target.value)} /></Labeled>
          <Labeled label="Fechamento"><input type="date" className="field px-3" value={closes} onChange={(e) => setCloses(e.target.value)} /></Labeled>
        </div>
        <Labeled label="Total da fatura"><MoneyInput cents={total} placeholder="Não identificado" onChange={setTotal} /></Labeled>
        <dl className="card" aria-label="Resumo da importação">
          {stat('Lançamentos', String(rows.length), 'imp-count')}
          {stat('Soma dos lançamentos', formatBRL(net), 'imp-net')}
          {stat('Compras parceladas', String(divided.length), 'imp-divided')}
          {stat(`Parcelas futuras (${futureCount})`, formatBRL(futureCents), 'imp-future')}
          {stat('Já estão no app', String(repeated), 'imp-repeated')}
          {stat('Novos', String(newOnes.length), 'imp-new')}
          {stat('A mais no limite usado', formatBRL(newLimit), 'imp-limit')}
          {stat('Para conferir', String(doubts.length), 'imp-doubts')}
        </dl>
        {before.map((i) => warn(i.id, `${i.file_hash === read.hash ? 'Este mesmo arquivo' : 'Esta fatura'} já foi importada por ${memberName(s.members, i.user_id)} em ${formatMoment(i.created_at)}. O que já está no app não entra de novo.`))}
        {gap !== 0 && warn('gap', `Divergência: a soma dos lançamentos é ${formatBRL(Math.abs(gap))} ${gap > 0 ? 'menor' : 'maior'} que o total da fatura. Pode faltar uma página, um lançamento ou haver saldo anterior e encargos.`)}
        {!total && warn('total', 'O total da fatura não foi identificado. Digite-o acima para conferir a soma.')}
        {cardId && closes && due && daysBetween(closes, due) > 25 && warn('close', 'O fechamento está longe do vencimento. Confira as duas datas.')}
        {read.ocr && warn('ocr', 'O texto veio de uma imagem e pode ter erros. Compare os valores com a fatura.')}
        {missing.length > 0 && (
          <details className="fold card overflow-hidden">
            <summary className="text-base! font-medium!"><span className="flex-1 py-2">{missing.length === 1 ? '1 compra está' : `${missing.length} compras estão`} no app e não neste arquivo</span></summary>
            <ul className="px-4 pb-3 text-[15px] text-muted">{missing.map((p) => <li key={`${p.expense.id}${p.number}`} className="flex justify-between gap-3 py-1"><span className="min-w-0 truncate">{p.expense.description}</span><span className="money">{formatBRL(p.amount_cents)}</span></li>)}<li className="pt-1">Nada muda nelas. Confira se foram lançadas no cartão ou na data certa.</li></ul>
          </details>
        )}
        <section>
          <h3 className="px-4 pb-2 text-lg font-bold tracking-tight">Lançamentos</h3>
          <ul className="card overflow-hidden" aria-label="Lançamentos da fatura">
            {[...view].sort((a, b) => Number(doubtful(b)) - Number(doubtful(a))).map((x) => (
              <Entry key={x.r.line.id} s={s} row={x.r} match={x.m} auto={matches.get(x.r.line.id)} expenses={expenses} stop={x.stop} doubtful={doubtful(x)} today={today} open={openRow === x.r.line.id}
                onToggle={() => setOpenRow(openRow === x.r.line.id ? null : x.r.line.id)} onEdit={(p, more) => edit(x.r.line.id, p, more)} />
            ))}
          </ul>
        </section>
        <ErrorText>{error}</ErrorText>
        <button className="btn btn-primary h-14" disabled={busy || group.role === 'viewer'} onClick={() => { setError(null); confirm() }}>{busy ? 'Importando…' : 'Confirmar importação'}</button>
        <button className="btn -mt-2 text-accent" disabled={busy} onClick={() => setRead(null)}>Escolher outro arquivo</button>
      </div>
    </Dialog>
  )
}

function Entry({ s, row: r, match: m, auto, expenses, stop, doubtful, today, open, onToggle, onEdit }: {
  s: State; row: Row; match: Match; auto?: Match; expenses: Expense[]; stop: Issue[]; doubtful: boolean; today: string; open: boolean; onToggle: () => void; onEdit: (p: Partial<Line>, more?: Partial<Row>) => void
}) {
  const l = r.line
  const twin = auto && (auto.state === 'same' || auto.state === 'move') ? expenses.find((e) => e.id === auto.id) : undefined
  const issues = [...new Set([...stop, ...l.issues.filter((i) => i === 'estimated' || i === 'ocr' || i === 'installment')])]
  const label = m.state === 'new' ? { text: 'Novo', cls: 'text-accent' } : m.state === 'skip' ? { text: 'Não importar', cls: 'text-muted' } : { text: m.sure ? 'Já está no app' : 'Parece já estar no app', cls: m.sure ? 'text-good' : 'text-soon' }
  return (
    <li className="border-b border-line last:border-0">
      <button type="button" className="flex w-full items-start gap-3 px-4 py-3 text-left active:bg-sunken" aria-expanded={open} aria-label={`Conferir ${l.description || 'lançamento sem nome'}`} onClick={onToggle}>
        <span className="min-w-0 flex-1">
          <span className={`flex items-baseline justify-between gap-3 ${m.state === 'skip' ? 'text-muted line-through' : ''}`}><span className="min-w-0 font-medium break-words">{l.description || 'Sem nome'}</span><span className={`money font-semibold ${l.kind !== 'purchase' ? 'text-good' : ''}`}>{l.kind !== 'purchase' && '− '}{formatBRL(l.amount_cents)}</span></span>
          <span className="block text-[15px] text-muted">{l.date ? formatDate(l.date) : 'Sem data'}{l.of > 1 && ` · Parcela ${l.number} de ${l.of}`}{l.kind !== 'purchase' && ` · ${KINDS[l.kind]}`}</span>
          <span className={`block text-[15px] ${label.cls}`}>{label.text}{m.state === 'move' && ', muda de fatura'}{m.state === 'skip' && r.use === 'auto' && `: ${m.reason}`}</span>
          {doubtful && issues.map((i) => <span key={i} className="flex items-center gap-1.5 text-[15px] text-soon"><AlertTriangle size={14} className="shrink-0" aria-hidden /> {ISSUES[i]}</span>)}
        </span>
        <ChevronDown size={18} className={`mt-1 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div className="grid grid-cols-1 gap-3 bg-bg/40 px-4 pt-1 pb-4 [&_.field]:bg-sunken">
          {twin && <p className="text-[15px] text-muted">No app: {twin.description}, {formatBRL(twin.amount_cents)}{(twin.installments ?? 1) > 1 && ` em ${twin.installments}x`}, {formatDate(twin.spent_on)}.</p>}
          <Labeled label="Estabelecimento" error={stop.includes('description') ? 'Escreva o nome.' : undefined}><input className="field" maxLength={120} value={l.description} onChange={(e) => onEdit({ description: e.target.value })} /></Labeled>
          <div className="grid grid-cols-2 gap-3">
            <Labeled label={l.of > 1 ? 'Valor da parcela' : 'Valor lançado'} error={stop.includes('amount') ? 'Digite o valor.' : undefined}><MoneyInput cents={l.amount_cents} onChange={(amount_cents) => onEdit({ amount_cents })} /></Labeled>
            <Labeled label="Data da compra" error={stop.includes('date') ? 'Até hoje.' : undefined}><input type="date" className="field px-3" value={l.date} max={today} onChange={(e) => onEdit({ date: e.target.value })} /></Labeled>
          </div>
          <Labeled label="Tipo"><select className="field" value={l.kind} onChange={(e) => onEdit({ kind: e.target.value as LineKind, ...(e.target.value !== 'purchase' ? { number: 1, of: 1 } : {}) })}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Labeled>
          {l.kind === 'purchase' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Labeled label="Parcela atual" error={stop.includes('installment') ? 'Confira.' : undefined}><input className="field" inputMode="numeric" value={l.number || ''} onChange={(e) => onEdit({ number: Number(e.target.value.replace(/\D/g, '').slice(0, 2)) })} /></Labeled>
                <Labeled label="Total de parcelas"><input className="field" inputMode="numeric" value={l.of || ''} onChange={(e) => onEdit({ of: Number(e.target.value.replace(/\D/g, '').slice(0, 2)) })} /></Labeled>
              </div>
              {l.of > 1 && l.number >= 1 && l.number <= l.of && <p className="text-[15px] text-muted">Compra de {formatBRL(l.amount_cents * l.of)}: {l.number} {l.number === 1 ? 'cobrada' : 'cobradas'}, {l.of - l.number} por vir ({formatBRL(l.amount_cents * (l.of - l.number))}).</p>}
              <Labeled label="Categoria da compra"><select className="field" value={r.category ?? ''} onChange={(e) => onEdit({}, { category: e.target.value || null })}><option value="">Sem categoria</option>{s.categories.filter((c) => !c.archived).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Labeled>
            </>
          )}
          <Labeled label="O que fazer"><select className="field" value={r.use} onChange={(e) => onEdit({}, { use: e.target.value as Row['use'] })}>
            <option value="auto">{auto?.state === 'same' || auto?.state === 'move' ? 'É a mesma que já está no app' : auto?.state === 'skip' ? 'Seguir a sugestão' : 'Importar'}</option>
            {(auto?.state === 'same' || auto?.state === 'move' || auto?.state === 'skip') && <option value="new">Importar como outra</option>}
            <option value="skip">Não importar</option>
          </select></Labeled>
          {doubtful && !stop.length && <button type="button" className="btn btn-soft" onClick={() => { onEdit({}, { seen: true }); onToggle() }}><CheckCircle2 size={18} aria-hidden /> Está certo</button>}
          {r.use !== 'skip' && <button type="button" className="btn -my-1 text-danger" onClick={() => { onEdit({}, { use: 'skip' }); onToggle() }}><Trash2 size={17} aria-hidden /> Tirar da importação</button>}
        </div>
      )}
    </li>
  )
}

/** Registro do que foi importado, com origem e desfazer. */
export function ImportLog({ s, imports, canWrite, bills }: { s: State; imports: ImportRow[]; canWrite: boolean; bills: Bill[] }) {
  const [undoing, setUndoing] = useState<ImportRow | null>(null)
  if (!imports.length) return <Empty>Nenhuma fatura importada ainda.</Empty>
  return (
    <>
      <ul className="card overflow-hidden" aria-label="Importações">
        {imports.map((i) => {
          const bill = bills.find((b) => b.id === i.invoice_id)
          return (
            <li key={i.id} className="flex items-center border-b border-line last:border-0">
              <div className="min-w-0 flex-1 px-4 py-3">
                <p className={`truncate font-medium ${i.undone_at ? 'text-muted line-through' : ''}`}>{i.file_name || 'Fatura'}</p>
                <p className="text-[15px] text-muted">{s.cards.find((c) => c.id === i.card_id)?.name}{bill && `, vence em ${formatDate(bill.due_on)}`}</p>
                <p className="text-[15px] text-muted">{memberName(s.members, i.user_id)}, {formatMoment(i.created_at)}</p>
                <p className="text-[15px]">{i.undone_at ? `Desfeita${i.undone_by ? ` por ${memberName(s.members, i.undone_by)}` : ''}` : `${i.created_count} criados, ${i.skipped_count + i.moved_count} já existiam`}</p>
              </div>
              {canWrite && !i.undone_at && <button className="icon-btn mr-2 text-danger" aria-label={`Desfazer importação de ${i.file_name || 'fatura'}`} onClick={() => setUndoing(i)}><Undo2 size={19} /></button>}
            </li>
          )
        })}
      </ul>
      {undoing && <Confirm title="Desfazer esta importação?" action="Desfazer" onClose={() => setUndoing(null)}
        text={`Saem só os ${undoing.created_count} lançamentos criados por ela, mesmo os que foram editados depois. O que já existia antes continua.`}
        onConfirm={async () => { const e = await undoImport(undoing.id); if (!e) notify('Importação desfeita'); return e }} />}
    </>
  )
}
export const importable = (cards: Card[]) => cards.some((c) => c.kind === 'credit' && !c.archived && c.due_day)

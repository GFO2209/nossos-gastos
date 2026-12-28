// Regras do banco vistas de fora do app: tenta burlar tudo direto pela API.
// Uso: SUPABASE_URL=... SUPABASE_KEY=... [REALTIME=1] node tests/e2e/security.mjs
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const { SUPABASE_URL: url, SUPABASE_KEY: key, REALTIME } = process.env
const stamp = Date.now().toString(36)
const client = () => createClient(url, key, { auth: { persistSession: false, storageKey: randomUUID() } })
const user = async (name) => {
  const c = client()
  const { data, error } = await c.auth.signUp({ email: `teste-${name}-${stamp}@example.com`, password: 'senha-de-teste-123', options: { data: { name } } })
  if (error) throw error
  assert.ok(data.session, 'cadastro deveria entrar direto')
  return Object.assign(c, { uid: data.user.id })
}
const good = async (p) => { const r = await p; if (r.error) throw new Error(r.error.message); return r.data }
const denied = async (p, what) => { const r = await p; assert.ok(r.error || (Array.isArray(r.data) && !r.data.length), `deveria negar: ${what}`); console.log('ok   negado:', what) }
const today = new Date(Date.now() - 864e5).toISOString().slice(0, 10)

const [ana, beto, intruso] = [await user('ana'), await user('beto'), await user('intruso')]
const gid = await good(ana.rpc('create_group', { group_name: 'Teste' }))
const [{ invite_code: code }] = await good(ana.from('groups').select('invite_code'))
await good(beto.rpc('join_group', { code: code.toLowerCase() }))
const other = await good(intruso.rpc('create_group', { group_name: 'Outro' }))
const [otherCat] = await good(intruso.from('categories').select('id').limit(1))
const exp = (o = {}) => ({ id: randomUUID(), group_id: gid, amount_cents: 15000, description: 'Feira', spent_on: today, ...o })

const seen = []
if (REALTIME) await new Promise((res, rej) => {
  intruso.channel('x').on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, (p) => seen.push(p))
    .on('system', {}, (p) => p.extension === 'postgres_changes' && p.status === 'ok' && res()).subscribe((s) => /ERROR|TIMED/.test(s) && rej(new Error(s)))
})

const e = exp()
const [saved] = await good(ana.from('expenses').insert(e).select())
assert.equal(saved.user_id, ana.uid); console.log('ok   autoria vem da sessão')
assert.equal((await good(beto.from('expenses').select('*'))).length, 1); console.log('ok   integrante vê o gasto')
assert.equal((await ana.from('expenses').insert(e)).error.code, '23505'); console.log('ok   mesmo id não entra duas vezes')

for (const t of ['groups', 'group_members', 'categories', 'expenses'])
  await denied(intruso.from(t).select('*').eq(t === 'groups' ? 'id' : 'group_id', gid), `estranho lê ${t}`)
await denied(intruso.from('profiles').select('*').eq('id', ana.uid), 'estranho lê perfil')
await denied(intruso.from('expenses').insert(exp()), 'estranho lança no grupo')
await denied(intruso.from('expenses').update({ amount_cents: 1 }).eq('id', e.id).select(), 'estranho edita gasto')
await denied(intruso.from('group_members').insert({ group_id: gid, user_id: intruso.uid }), 'estranho se adiciona')
await denied(intruso.rpc('join_group', { code: 'AAAAAAAA' }), 'código inventado')
await denied(client().from('expenses').select('*'), 'sem login')
await denied(client().rpc('create_group', { group_name: 'x' }), 'criar grupo sem login')
await denied(beto.from('expenses').update({ amount_cents: 1 }).eq('id', e.id).select(), 'integrante edita gasto alheio')
await denied(beto.from('expenses').delete().eq('id', e.id).select(), 'apagar linha do banco')
await denied(beto.from('expenses').insert(exp({ user_id: ana.uid })), 'lançar em nome de outro')
await denied(beto.from('group_members').update({ role: 'admin' }).eq('user_id', beto.uid).select(), 'autopromoção direta')
await denied(beto.rpc('set_member_role', { gid, member: beto.uid, new_role: 'admin' }), 'autopromoção pela função')
await denied(beto.rpc('remove_member', { gid, member: ana.uid }), 'integrante remove administrador')
await denied(ana.rpc('set_member_role', { gid, member: ana.uid, new_role: 'member' }), 'grupo sem administrador')
await denied(ana.rpc('leave_group', { gid }), 'único administrador sai')
await denied(ana.from('expenses').insert(exp({ amount_cents: 0 })), 'valor zero')
await denied(ana.from('expenses').insert(exp({ amount_cents: -100 })), 'valor negativo')
await denied(ana.from('expenses').insert(exp({ description: '   ' })), 'descrição vazia')
await denied(ana.from('expenses').insert(exp({ spent_on: '2099-01-01' })), 'data futura')
await denied(ana.from('expenses').insert(exp({ category_id: otherCat.id })), 'categoria de outro grupo')

// ---------- cartões, entradas, dívidas, listas e fotos
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
const id = randomUUID
const [card] = await good(ana.from('cards').insert({ group_id: gid, name: 'Cartão A' }).select())
const income = { id: id(), group_id: gid, amount_cents: 100, description: 'Salário', received_on: today }
const debt = { id: id(), group_id: gid, amount_cents: 100, description: 'Banco' }
const photo = { id: id(), group_id: gid, data: JPEG }
const item = { id: id(), group_id: gid, list: 'wish', name: 'Sofá', photo_id: photo.id }
await good(ana.from('incomes').insert(income)); await good(ana.from('debts').insert(debt))
await good(ana.from('photos').insert(photo)); await good(ana.from('items').insert(item))
for (const t of ['cards', 'incomes', 'debts', 'items', 'photos']) {
  assert.equal((await good(beto.from(t).select('id'))).length, t === 'cards' ? 4 : 1) // três já vêm com o grupo
  await denied(intruso.from(t).select('*').eq('group_id', gid), `estranho lê ${t}`)
  await denied(client().from(t).select('*'), `sem login lê ${t}`)
  await denied(ana.from(t).delete().eq('group_id', gid).select(), `apagar linha de ${t}`)
}
await denied(intruso.from('cards').insert({ group_id: gid, name: 'x' }), 'estranho cria cartão')
await denied(intruso.from('incomes').insert({ ...income, id: id() }), 'estranho lança entrada')
await denied(intruso.from('debts').insert({ ...debt, id: id() }), 'estranho lança dívida')
await denied(intruso.from('items').insert({ ...item, id: id(), photo_id: null }), 'estranho põe item')
await denied(intruso.from('photos').insert({ ...photo, id: id() }), 'estranho envia foto')
await denied(intruso.from('debts').update({ amount_cents: 1 }).eq('id', debt.id).select(), 'estranho edita dívida')
await denied(intruso.from('items').insert({ ...item, id: id(), group_id: other }), 'usar foto de outro grupo')
await denied(intruso.from('expenses').insert(exp({ group_id: other, card_id: card.id })), 'usar cartão de outro grupo')
await denied(beto.from('incomes').update({ amount_cents: 1 }).eq('id', income.id).select(), 'editar entrada alheia')
await denied(ana.from('items').update({ added_on: '2020-01-01' }).eq('id', item.id).select(), 'mudar a data de entrada na wishlist')
await denied(ana.from('photos').insert({ ...photo, id: id(), data: 'data:text/html;base64,PHNjcmlwdD4=' }), 'arquivo que não é foto')
// ---------- faturas, pagamentos, assinaturas e feriados
const [credit] = await good(ana.from('cards').insert({ group_id: gid, name: 'Crédito', kind: 'credit', due_day: 10, closing_days: 7 }).select())
const buy = exp({ card_id: credit.id })
const [bought] = await good(ana.from('expenses').insert(buy).select())
assert.ok(bought.invoice_id); console.log('ok   o banco escolhe a fatura')
const pay = { id: id(), group_id: gid, invoice_id: bought.invoice_id, amount_cents: 100, paid_on: today }
const sub = { id: id(), group_id: gid, service: 'Internet', period: 'monthly', last_paid_on: today, amount_cents: 100 }
await good(ana.from('invoice_payments').insert(pay)); await good(ana.from('subscriptions').insert(sub))
await good(ana.from('group_holidays').insert({ group_id: gid, name: 'Local', month: 5, day: 13 }))
await good(ana.from('cards').update({ due_day: 12 }).eq('id', credit.id))
for (const t of ['invoices', 'invoice_payments', 'subscriptions', 'group_holidays', 'card_history']) {
  assert.ok((await good(beto.from(t).select('id'))).length > 0)
  await denied(intruso.from(t).select('*').eq('group_id', gid), `estranho lê ${t}`)
  await denied(client().from(t).select('*'), `sem login lê ${t}`)
  await denied(ana.from(t).delete().eq('group_id', gid).select(), `apagar linha de ${t}`)
}
await denied(ana.from('invoices').update({ total_cents: 0 }).eq('id', bought.invoice_id).select(), 'mudar fatura direto')
await denied(ana.from('invoices').insert({ group_id: gid, card_id: credit.id, ref_month: '2030-01-01' }), 'criar fatura direto')
await denied(ana.from('expenses').update({ invoice_id: null }).eq('id', buy.id).select(), 'desvincular compra da fatura')
await denied(ana.from('expenses').update({ invoice_ids: [] }).eq('id', buy.id).select(), 'desvincular parcelas')
await denied(ana.from('expenses').insert(exp({ card_id: credit.id, installments: 49 })), 'mais de 48 parcelas')
await denied(ana.from('expenses').insert(exp({ card_id: credit.id, installments: 3, paid_installments: 3 })), 'todas as parcelas já pagas')
await denied(ana.from('card_history').update({ after: {} }).eq('group_id', gid).select(), 'reescrever o histórico')
await denied(intruso.from('invoice_payments').insert({ ...pay, id: id() }), 'estranho paga fatura')
await denied(intruso.from('invoice_payments').insert({ ...pay, id: id(), group_id: other }), 'pagar fatura de outro grupo pelo próprio')
await denied(intruso.from('subscriptions').insert({ ...sub, id: id() }), 'estranho cria assinatura')
await denied(intruso.from('group_holidays').insert({ group_id: gid, name: 'x', month: 1, day: 2 }), 'estranho cria feriado')
await denied(intruso.from('expenses').insert(exp({ card_id: credit.id })), 'estranho compra no cartão')
await denied(intruso.rpc('rebuild_card', { card: credit.id }), 'estranho refaz faturas')
await denied(intruso.rpc('preview_invoices', { gid, due_day: 1, closing_days: 1, day_included: false, from_adjusted: false }), 'estranho usa a prévia do grupo')
await denied(intruso.rpc('list_holidays', { gid, y: 2027 }), 'estranho vê feriados do grupo')
await denied(beto.from('groups').update({ uf: 'CE' }).eq('id', gid).select(), 'integrante muda o local do grupo')
await denied(ana.from('cards').update({ due_day: 32 }).eq('id', credit.id).select(), 'vencimento dia 32')
await denied(ana.from('debts').update({ installments: 3, paid_installments: 4 }).eq('id', debt.id).select(), 'mais parcelas pagas que o total')
await good(beto.from('debts').update({ negotiated: true }).eq('id', debt.id)); console.log('ok   dívida é do grupo: outro integrante edita')
await good(beto.from('items').update({ deleted_at: new Date().toISOString() }).eq('id', item.id))
assert.equal((await good(ana.from('photos').select('id'))).length, 0); console.log('ok   excluir o item apaga a foto')

// ---------- gastos fixos, pagamentos e importação
const fixo = { id: id(), group_id: gid, name: 'Aluguel', amount_cents: 100, first_due_on: today, starts_on: today }
await good(ana.from('fixed_expenses').insert(fixo))
const occ = (await good(beto.from('fixed_occurrences').select('*').eq('fixed_id', fixo.id).order('due_on')))[0]
const paid = { id: id(), group_id: gid, occurrence_id: occ.id, amount_cents: 100, paid_on: today, launch: true }
await good(beto.from('payments').insert(paid)); await good(ana.from('payments').update({ note: 'x' }).eq('id', paid.id))
const file = (o = {}) => ({ id: id(), card_id: credit.id, due_on: today, file_name: 'f.csv', lines: [{ kind: 'purchase', key: 'k', description: 'Loja', date: today, amount_cents: 100, number: 1, of: 3 }], ...o })
const doc = file(); await good(beto.rpc('import_invoice', { p: doc }))
for (const t of ['fixed_expenses', 'fixed_occurrences', 'payments', 'invoice_imports', 'change_log']) {
  assert.ok((await good(beto.from(t).select('id'))).length > 0)
  await denied(intruso.from(t).select('*').eq('group_id', gid), `estranho lê ${t}`)
  await denied(client().from(t).select('*'), `sem login lê ${t}`)
  await denied(ana.from(t).delete().eq('group_id', gid).select(), `apagar linha de ${t}`)
}
await denied(intruso.from('fixed_expenses').insert({ ...fixo, id: id() }), 'estranho cria gasto fixo')
await denied(intruso.from('payments').insert({ ...paid, id: id(), occurrence_id: null, debt_id: debt.id }), 'estranho paga dívida')
await denied(intruso.from('payments').insert({ ...paid, id: id(), group_id: other, occurrence_id: null, debt_id: debt.id }), 'pagar dívida de outro grupo pelo próprio')
await denied(intruso.from('payments').update({ amount_cents: 1 }).eq('id', paid.id).select(), 'estranho edita pagamento')
await denied(intruso.from('fixed_occurrences').update({ canceled: true }).eq('id', occ.id).select(), 'estranho cancela vencimento')
await denied(intruso.from('debts').insert({ id: id(), group_id: other, amount_cents: 1, description: 'x', responsible_id: ana.uid }), 'responsável de outro grupo')
await denied(intruso.from('fixed_expenses').insert({ ...fixo, id: id(), group_id: other, card_id: credit.id }), 'gasto fixo no cartão de outro grupo')
await denied(intruso.rpc('import_invoice', { p: file() }), 'estranho importa fatura')
await denied(client().rpc('import_invoice', { p: file() }), 'sem login importa fatura')
await denied(intruso.rpc('import_invoice', { p: doc }), 'estranho repete importação alheia')
await denied(intruso.rpc('undo_import', { import: doc.id }), 'estranho desfaz importação')
await denied(beto.from('payments').insert({ ...paid, id: id() }), 'pagar o mesmo vencimento de novo')
await denied(beto.from('payments').update({ expense_id: null }).eq('id', paid.id).select(), 'desligar o gasto do pagamento')
await denied(beto.from('payments').update({ user_id: ana.uid }).eq('id', paid.id).select(), 'trocar quem registrou')
await denied(beto.from('fixed_occurrences').insert({ group_id: gid, fixed_id: fixo.id, due_on: '2030-01-01', amount_cents: 1 }), 'criar vencimento direto')
await denied(beto.from('invoice_imports').insert({ id: id(), group_id: gid, card_id: credit.id, invoice_id: bought.invoice_id }), 'criar importação direto')
await denied(beto.from('change_log').update({ after: {} }).eq('group_id', gid).select(), 'reescrever alterações')
await denied(beto.from('change_log').insert({ group_id: gid, entity: 'x', row_id: id(), before: {}, after: {} }), 'inventar alteração')
await denied(ana.from('expenses').insert(exp({ card_id: credit.id, anchored: true })), 'escolher a fatura à mão')
await denied(ana.from('expenses').insert(exp({ import_id: doc.id })), 'fingir origem de importação')
await denied(beto.rpc('import_invoice', { p: file({ lines: [{ kind: 'purchase', key: 'z', description: 'x', date: today, amount_cents: 1, number: 1, of: 1, category_id: otherCat.id }] }) }), 'importar com categoria de outro grupo')

await good(ana.rpc('set_member_role', { gid, member: beto.uid, new_role: 'viewer' }))
await denied(beto.from('debts').insert({ ...debt, id: id() }), 'somente leitura lança dívida')
await denied(beto.from('items').insert({ ...item, id: id(), photo_id: null }), 'somente leitura põe item')
await denied(beto.from('cards').insert({ group_id: gid, name: 'x' }), 'somente leitura cria cartão')
await denied(beto.from('invoice_payments').insert({ ...pay, id: id() }), 'somente leitura paga fatura')
await denied(beto.from('subscriptions').insert({ ...sub, id: id() }), 'somente leitura cria assinatura')
await denied(beto.rpc('rebuild_card', { card: credit.id }), 'somente leitura refaz faturas')
await denied(beto.from('payments').insert({ ...paid, id: id(), occurrence_id: null, debt_id: debt.id }), 'somente leitura paga')
await denied(beto.from('fixed_expenses').insert({ ...fixo, id: id() }), 'somente leitura cria gasto fixo')
await denied(beto.rpc('import_invoice', { p: file() }), 'somente leitura importa')
await denied(beto.rpc('undo_import', { import: doc.id }), 'somente leitura desfaz importação')
await denied(beto.from('expenses').insert(exp()), 'somente leitura lança')
await good(beto.rpc('leave_group', { gid })); await good(beto.rpc('join_group', { code }))
await denied(beto.from('expenses').insert(exp()), 'sair e voltar não escapa do somente leitura')
await good(ana.rpc('remove_member', { gid, member: beto.uid }))
await denied(beto.from('expenses').select('*'), 'removido lê gastos')
await denied(beto.from('invoices').select('*'), 'removido lê faturas')
await denied(beto.rpc('join_group', { code }), 'removido volta com o código antigo')
await good(ana.from('expenses').update({ deleted_at: new Date().toISOString() }).eq('id', e.id))
const [gone] = await good(ana.from('expenses').update({ deleted_at: null }).eq('id', e.id).select())
assert.ok(gone.deleted_at); console.log('ok   exclusão é definitiva')
if (REALTIME) {
  await good(intruso.from('expenses').insert(exp({ group_id: other })))
  await new Promise((r) => setTimeout(r, 2500))
  assert.deepEqual([...new Set(seen.map((p) => p.new.group_id))], [other]); console.log('ok   Realtime só entrega o próprio grupo')
}
console.log('FIM segurança')
process.exit(0)

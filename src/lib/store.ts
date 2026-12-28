// Estado do app e sincronização com o Supabase.
//
// Leitura: cópia local -> diferença desde a última sincronização -> eventos do Realtime.
// Escrita: toda alteração entra na fila local (aparece na hora) e é enviada em ordem.
// O id do gasto é criado no aparelho, então reenviar após uma queda não duplica nada.
import type { RealtimeChannel, Session } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'
import { addOp, deleteOp, dropCache, putOp, readCache, readOps, writeCache } from './db.ts'
import { mergeRows, TABLES, type Invoice, type Op, type Role, type Row, type Table, type Tables } from './logic.ts'
import { AUTH_KEY, supabase } from './supabase.ts'

export interface User { id: string; email: string; name: string }
export interface Group { id: string; name: string; invite_code: string; role: Role; timezone?: string; uf?: string | null; city?: string }
export interface Member { id: string; name: string; role: Role; active: boolean }
export interface Category { id: string; name: string; icon: string; position: number; archived: boolean }
export interface CardSettings {
  name: string; brand: string; holder: string; limit_cents: number | null; color: string
  due_day: number | null; closing_days: number | null; closing_day_included: boolean; closing_from_adjusted: boolean
}
export interface Card extends CardSettings { id: string; last4?: string; kind: 'cash' | 'pix' | 'debit' | 'credit' | 'other'; position: number; archived: boolean }
export interface Holiday { id: string; name: string; month: number; day: number; year: number | null }
export type Rows = { [K in Table]: ReadonlyMap<string, Tables[K]> }

export interface State {
  user: User | null
  recovering: boolean // abriu pelo link de redefinição de senha
  groupsReady: boolean
  groups: Group[]
  groupId: string | null
  dataReady: boolean
  members: Member[]
  categories: Category[]
  cards: Card[]
  holidays: Holiday[] // cadastrados pelo grupo
  rows: Rows
  photos: ReadonlyMap<string, string> // id -> data URL
  ops: Op[]
  online: boolean
  live: boolean // Realtime conectado
  notice: { id: number; text: string } | null
}

const LAST_USER = 'nossos-gastos-user'
const savedUser = (): User | null => {
  try { return JSON.parse(localStorage.getItem(LAST_USER) ?? 'null') } catch { return null }
}

const NO_ROWS: Rows = { expenses: new Map(), incomes: new Map(), debts: new Map(), items: new Map(), subscriptions: new Map(), invoices: new Map(), invoice_payments: new Map(),
  fixed_expenses: new Map(), fixed_occurrences: new Map(), payments: new Map(), invoice_imports: new Map() }
const EMPTY_GROUP = { dataReady: false, members: [], categories: [], cards: [], holidays: [], rows: NO_ROWS, photos: new Map<string, string>(), live: false }

let state: State = {
  user: savedUser(), recovering: false, groupsReady: false, groups: [], groupId: null,
  ...EMPTY_GROUP, ops: [], online: navigator.onLine, notice: null,
}
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
export const useStore = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state)

let noticeId = 0
export const notify = (text: string) => {
  const id = ++noticeId
  set({ notice: { id, text } })
  setTimeout(() => state.notice?.id === id && set({ notice: null }), 3500)
}

// ---------------------------------------------------------------- Erros

interface ApiError { message: string; code?: string }
const isTransient = (status: number) => status === 0 || status === 401 || status === 408 || status === 429 || status >= 500

export function errorText(e: ApiError, status?: number): string {
  if (status === 0 || /fetch|network|timed? ?out|abort/i.test(e.message)) return 'Sem conexão. Verifique a internet e tente de novo.'
  if (e.code === '42501') return /[ãçéí]|administrador/.test(e.message) ? e.message : 'Você não tem permissão para fazer isso neste grupo.'
  if (['P0001', 'P0002', '23514'].includes(e.code ?? '') && !/violates/.test(e.message)) return e.message
  return 'Não foi possível concluir. Tente de novo.'
}

// ---------------------------------------------------------------- Cópia local

const groupKey = (uid: string, gid: string) => `${uid}:g:${gid}`
let saveTimer: ReturnType<typeof setTimeout> | undefined
function saveGroupSoon() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const { user, groupId, dataReady, members, categories, cards, holidays, rows } = state
    if (user && groupId && dataReady)
      writeCache(groupKey(user.id, groupId), {
        members, categories, cards, holidays, rows: Object.fromEntries(TABLES.map((t) => [t, [...rows[t].values()]])),
      }).catch(() => {})
  }, 300)
}
const saveGroups = () => {
  const { user, groups, groupId } = state
  if (user) writeCache(`${user.id}:groups`, { groups, groupId }).catch(() => {})
}

// ---------------------------------------------------------------- Sessão

async function openUser(user: User) {
  localStorage.setItem(LAST_USER, JSON.stringify(user))
  const [ops, cached] = await Promise.all([
    readOps(user.id).catch(() => []),
    readCache<{ groups: Group[]; groupId: string | null }>(`${user.id}:groups`).catch(() => undefined),
  ])
  if (savedUser()?.id !== user.id) return
  set({ user, ops, groups: cached?.groups ?? [], groupsReady: !!cached?.groups.length, groupId: null, ...EMPTY_GROUP })
  if (cached?.groupId) await openGroup(cached.groupId)
  sync()
}

function closeUser() {
  const uid = state.user?.id
  localStorage.removeItem(LAST_USER)
  closeChannel()
  clearTimeout(saveTimer)
  fullSyncDone.clear()
  set({ user: null, groups: [], groupsReady: false, groupId: null, ops: [], ...EMPTY_GROUP })
  if (uid) dropCache(`${uid}:`).catch(() => {}) // a fila de envios fica guardada
}

const toUser = (s: Session): User => ({
  id: s.user.id,
  email: s.user.email ?? '',
  name: (s.user.user_metadata.name as string | undefined) || s.user.email?.split('@')[0] || 'Você',
})

export function start() {
  if (state.user) openUser(state.user)
  supabase.auth.onAuthStateChange((event, session) => {
    // fora do callback: chamar o cliente aqui dentro travaria a autenticação
    setTimeout(() => {
      if (event === 'PASSWORD_RECOVERY') set({ recovering: true })
      if (session) {
        if (state.user?.id !== session.user.id) {
          if (state.user) closeUser()
          openUser(toUser(session))
        } else if (event === 'TOKEN_REFRESHED') sync()
      } else if (event === 'SIGNED_OUT' || (event === 'INITIAL_SESSION' && !localStorage.getItem(AUTH_KEY))) {
        // sem internet a sessão vencida também chega vazia aqui, mas continua guardada: não desloga
        if (state.user) closeUser()
      }
    })
  })

  addEventListener('online', () => { set({ online: true }); reconnect() })
  addEventListener('offline', () => set({ online: false, live: false }))
  document.addEventListener('visibilitychange', () => { if (!document.hidden) state.live ? sync() : reconnect() })

  // Rede de segurança para quando o Realtime cair sem avisar (comum em celular).
  setInterval(() => {
    if (document.hidden || !state.user || !navigator.onLine) return
    const waiting = state.ops.some((o) => !o.error)
    const limit = waiting || !state.live || !state.online ? 10_000 : 60_000
    if (Date.now() - lastSync > limit) sync()
  }, 5_000)
}

export async function signIn(email: string, password: string): Promise<string | null> {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (!error) return null
  if (error.code === 'invalid_credentials') return 'E-mail ou senha incorretos.'
  if (error.code === 'email_not_confirmed') return 'Confirme seu e-mail pelo link que enviamos antes de entrar.'
  return authError(error)
}
export async function signUp(name: string, email: string, password: string): Promise<{ error?: string; confirm?: boolean }> {
  const { data, error } = await supabase.auth.signUp({
    email, password, options: { data: { name }, emailRedirectTo: location.origin + location.pathname },
  })
  if (error) {
    if (error.code === 'user_already_exists') return { error: 'Já existe uma conta com este e-mail. Tente entrar.' }
    return { error: authError(error) }
  }
  return { confirm: !data.session }
}
export async function requestReset(email: string): Promise<string | null> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })
  return error ? authError(error) : null
}
export async function changePassword(password: string): Promise<string | null> {
  const { error } = await supabase.auth.updateUser({ password })
  if (error) return authError(error)
  set({ recovering: false })
  notify('Senha alterada')
  return null
}
function authError(e: { message: string; code?: string; status?: number }): string {
  if (e.code === 'weak_password') return 'Use uma senha com pelo menos 8 caracteres.'
  if (e.code === 'same_password') return 'A nova senha precisa ser diferente da atual.'
  if (e.code === 'email_address_invalid' || e.code === 'validation_failed') return 'Confira o e-mail digitado.'
  if (e.status === 429) return 'Muitas tentativas. Aguarde alguns minutos.'
  return errorText(e, e.status)
}
export async function signOut() {
  const { error } = await supabase.auth.signOut({ scope: 'local' })
  if (error) localStorage.removeItem(AUTH_KEY) // sem internet: encerra neste aparelho mesmo assim
  if (state.user) closeUser()
}

// ---------------------------------------------------------------- Grupos

type Incoming = { [K in Table]?: Tables[K][] }
interface CachedGroup { members: Member[]; categories: Category[]; cards?: Card[]; holidays?: Holiday[]; rows: Incoming | Tables['expenses'][] }

const mergeTable = <K extends Table>(rows: Rows, table: K, incoming: Tables[K][]): Rows =>
  ({ ...rows, [table]: mergeRows<Tables[K]>(rows[table], incoming) })
const mergeAll = (rows: Rows, incoming: Incoming): Rows =>
  TABLES.reduce((acc, t) => (incoming[t]?.length ? mergeTable(acc, t, incoming[t] as never[]) : acc), rows)

export async function openGroup(gid: string) {
  const user = state.user
  if (!user || state.groupId === gid) return
  closeChannel()
  set({ groupId: gid, ...EMPTY_GROUP })
  const cached = await readCache<CachedGroup>(groupKey(user.id, gid)).catch(() => undefined)
  if (state.groupId !== gid || state.user?.id !== user.id) return
  if (cached && !state.dataReady)
    set({
      dataReady: true, members: cached.members, categories: cached.categories, cards: cached.cards ?? [], holidays: cached.holidays ?? [],
      // a versão anterior do app guardava só a lista de gastos
      rows: mergeAll(state.rows, Array.isArray(cached.rows) ? { expenses: cached.rows } : cached.rows),
    })
  loadPhotos()
  saveGroups()
  openChannel(user.id, gid)
  sync()
}

let channel: RealtimeChannel | null = null
function closeChannel() {
  if (channel) supabase.removeChannel(channel)
  channel = null
}
function openChannel(uid: string, gid: string) {
  closeChannel()
  const mine = `group_id=eq.${gid}`
  const ch = supabase.channel(`grupo:${gid}:${crypto.randomUUID()}`)
  channel = ch
  for (const table of TABLES)
    ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: mine }, ({ new: row }) => {
      if (channel === ch && 'id' in row) receive(table, row as Row)
    })
  ch.on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter: mine }, () => sync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter: `user_id=eq.${uid}` }, () => sync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', filter: mine }, () => sync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'cards', filter: mine }, () => sync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'group_holidays', filter: mine }, () => sync())
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'groups', filter: `id=eq.${gid}` }, () => sync())
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, () => sync())
    // a escuta do banco só vale a partir deste aviso; busca o que mudou nesse meio-tempo
    .on('system', {}, (p: { extension?: string; status?: string }) => {
      if (channel === ch && p.extension === 'postgres_changes' && p.status === 'ok') { set({ live: true }); sync() }
    })
    .subscribe((status) => {
      if (channel === ch && status !== 'SUBSCRIBED') set({ live: false })
    })
}
function reconnect() {
  if (state.user && state.groupId && !state.live) openChannel(state.user.id, state.groupId)
  sync()
}

function receive(table: Table, row: Row) {
  if (row.group_id !== state.groupId) return
  set({ rows: mergeTable(state.rows, table, [row as never]) })
  saveGroupSoon()
  if (table === 'items') loadPhotos()
  if (row.user_id && !state.members.some((m) => m.id === row.user_id)) sync()
}

// ---------------------------------------------------------------- Fotos

const photoKey = (id: string) => `${groupKey(state.user!.id, state.groupId!)}:photo:${id}`
let photosRunning = false
/** Traz as fotos que faltam: primeiro do aparelho, depois do servidor. Cada uma é baixada uma vez. */
async function loadPhotos() {
  if (photosRunning || !state.user || !state.groupId) return
  photosRunning = true
  const gid = state.groupId
  const wanted = () => {
    const ids = new Set<string>()
    for (const i of state.rows.items.values()) if (i.photo_id && !i.deleted_at) ids.add(i.photo_id)
    for (const o of state.ops) if (o.table === 'items' && o.values.photo_id) ids.add(o.values.photo_id as string)
    return [...ids].filter((id) => !state.photos.has(id))
  }
  const show = (found: [string, string][]) => { if (found.length && state.groupId === gid) set({ photos: new Map([...state.photos, ...found]) }) }
  try {
    const local = await Promise.all(wanted().map(async (id) => [id, await readCache<string>(photoKey(id))] as const))
    show(local.filter((x): x is [string, string] => !!x[1]))
    const missing = wanted()
    for (let i = 0; i < missing.length && state.groupId === gid; i += 20) {
      const { data } = await supabase.from('photos').select('id, data').in('id', missing.slice(i, i + 20))
      if (!data || state.groupId !== gid) break
      show(data.map((p) => [p.id as string, p.data as string]))
      await Promise.all(data.map((p) => writeCache(photoKey(p.id as string), p.data)))
    }
  } catch { /* tenta de novo na próxima sincronização */ } finally { photosRunning = false }
}

// ---------------------------------------------------------------- Sincronização

let lastSync = 0
let running: Promise<void> | null = null
let again = false
const fullSyncDone = new Set<string>()

/** Envia a fila e busca novidades. Chamadas simultâneas viram uma única nova rodada. */
export function sync(): Promise<void> {
  if (running) { again = true; return running }
  running = (async () => {
    do {
      again = false
      try {
        await runSync()
      } catch (e) {
        if (e instanceof Offline) set({ online: false })
        else console.error('Falha ao sincronizar', e)
      }
      lastSync = Date.now()
    } while (again)
  })().finally(() => { running = null })
  return running
}

class Offline extends Error {}
function check<T>(r: { data: T; error: ApiError | null; status: number }): NonNullable<T> {
  if (r.error) throw r.status === 0 ? new Offline() : new Error(r.error.message)
  return r.data as NonNullable<T>
}

async function runSync() {
  const uid = state.user?.id
  if (!uid) return
  const { data: { session }, error } = await supabase.auth.getSession()
  if (session?.user.id !== uid) {
    if (error || !navigator.onLine) throw new Offline()
    return
  }
  const same = () => state.user?.id === uid
  await flush(uid)
  if (!same()) return

  const memberships = check(await supabase.from('group_members')
    .select('role, joined_at, groups(id, name, invite_code, timezone, uf, city)').eq('user_id', uid).is('left_at', null).order('joined_at'))
  if (!same()) return
  const groups = memberships.flatMap((m) => {
    const g = m.groups as unknown as Omit<Group, 'role'> | null
    return g ? [{ ...g, role: m.role as Role }] : []
  })
  const lost = state.groupId && !groups.some((g) => g.id === state.groupId) ? state.groups.find((g) => g.id === state.groupId) : null
  set({ online: true, groups, groupsReady: true })
  if (state.groupId && !groups.some((g) => g.id === state.groupId)) {
    dropCache(groupKey(uid, state.groupId)).catch(() => {})
    fullSyncDone.delete(state.groupId)
    clearTimeout(saveTimer)
    closeChannel()
    set({ groupId: null, ...EMPTY_GROUP })
    if (lost) notify(`Você não participa mais de ${lost.name}`)
  }
  saveGroups()
  if (!state.groupId) {
    if (groups[0]) await openGroup(groups[0].id) // agenda outra rodada
    return
  }

  const gid = state.groupId
  const current = () => same() && state.groupId === gid
  const [membersRes, categoriesRes, cardsRes, holidaysRes, ...lists] = await Promise.all([
    supabase.from('group_members').select('user_id, role, left_at, profiles(name)').eq('group_id', gid).order('joined_at').order('user_id'),
    supabase.from('categories').select('id, name, icon, position, archived_at').eq('group_id', gid).order('position').order('name'),
    supabase.from('cards').select('id, name, kind, brand, holder, limit_cents, color, due_day, closing_days, closing_day_included, closing_from_adjusted, last4, position, archived_at').eq('group_id', gid).order('position').order('name'),
    supabase.from('group_holidays').select('id, name, month, day, year').eq('group_id', gid).is('archived_at', null).order('month').order('day'),
    ...TABLES.map((t) => fetchRows(t, gid)),
  ])
  if (!current()) return
  const members = check(membersRes).map((m) => ({
    id: m.user_id as string, role: m.role as Role, active: !m.left_at,
    name: (m.profiles as unknown as { name: string } | null)?.name ?? 'Integrante',
  }))
  const categories = check(categoriesRes).map(({ archived_at, ...c }) => ({ ...c, archived: !!archived_at }) as Category)
  const cards = check(cardsRes).map(({ archived_at, ...c }) => ({ ...c, archived: !!archived_at }) as Card)
  fullSyncDone.add(gid)
  const me = members.find((m) => m.id === uid)
  const user = me && me.name !== state.user!.name ? { ...state.user!, name: me.name } : state.user!
  if (user !== state.user) localStorage.setItem(LAST_USER, JSON.stringify(user))
  set({
    user, members, categories, cards, holidays: check(holidaysRes) as Holiday[], dataReady: true,
    rows: mergeAll(state.rows, Object.fromEntries(TABLES.map((t, i) => [t, lists[i]])) as Incoming),
  })
  saveGroupSoon()
  loadPhotos()
}

/** Na primeira vez da sessão busca tudo; depois, só o que mudou. */
async function fetchRows(table: Table, gid: string): Promise<Row[]> {
  let since = ''
  if (fullSyncDone.has(gid)) {
    let newest = 0
    for (const r of state.rows[table].values()) newest = Math.max(newest, Date.parse(r.updated_at))
    // folga de 10 min cobre gravações que terminaram fora de ordem no banco
    if (newest) since = new Date(newest - 600_000).toISOString()
  }
  const out: Row[] = []
  const PAGE = 1000
  let last: Row | undefined
  for (;;) {
    let q = supabase.from(table).select('*').eq('group_id', gid).order('updated_at').order('id').limit(PAGE)
    if (last) q = q.or(`updated_at.gt."${last.updated_at}",and(updated_at.eq."${last.updated_at}",id.gt.${last.id})`)
    else if (since) q = q.gte('updated_at', since)
    const page = check(await q) as Row[]
    out.push(...page)
    if (page.length < PAGE) return out
    last = page[page.length - 1]
  }
}

// ---------------------------------------------------------------- Fila de envios

const withLock = <T,>(fn: () => Promise<T>): Promise<T> =>
  navigator.locks ? navigator.locks.request('nossos-gastos-fila', fn) as Promise<T> : fn()

const setOps = (fn: (ops: Op[]) => Op[], table?: Op['table'], row?: Row) =>
  set({
    ops: fn(state.ops),
    ...(row && table && table !== 'photos' && row.group_id === state.groupId ? { rows: mergeTable(state.rows, table, [row as never]) } : {}),
  })

const flush = (uid: string) => withLock(async () => {
  // lê do disco: outra aba pode já ter enviado parte da fila
  const before = new Set(state.ops.map((o) => o.key))
  const queue = (await readOps(uid)).filter((o) => !o.error)
  const waiting = new Set(queue.map((o) => o.key))
  setOps((ops) => ops.filter((o) => o.error || waiting.has(o.key) || !before.has(o.key)))

  while (queue.length) {
    const op = queue.shift()!
    const { row, error, status } = await send(op)
    if (error && status === 0) throw new Offline()
    if (error && isTransient(status)) return
    if (state.user?.id !== uid) return
    if (!error) {
      await deleteOp(op.key!)
      setOps((ops) => ops.filter((o) => o.key !== op.key), op.table, row)
      if (row) saveGroupSoon()
      continue
    }
    // Recusado de vez: não some em silêncio, vai para o aviso da tela inicial.
    // Se era a criação, as alterações seguintes da mesma linha se juntam a ela.
    const later = op.kind === 'insert' ? queue.filter((o) => o.id === op.id) : []
    const failed: Op = { ...op, values: Object.assign({}, op.values, ...later.map((o) => o.values)), error: errorText(error, status) }
    const drop = new Set(later.map((o) => o.key))
    if (later.some((o) => o.kind === 'delete')) drop.add(op.key)
    else await putOp(failed)
    for (const key of drop) await deleteOp(key!)
    for (const o of later) queue.splice(queue.indexOf(o), 1)
    setOps((ops) => ops.filter((o) => !drop.has(o.key)).map((o) => (o.key === op.key ? failed : o)))
  }
})

async function send(op: Op): Promise<{ row?: Row; error?: ApiError; status: number }> {
  if (op.table === 'photos') {
    const r = await supabase.from('photos').insert({ id: op.id, group_id: op.groupId, ...op.values })
    return { error: r.error && r.error.code !== '23505' ? r.error : undefined, status: r.status }
  }
  if (op.kind === 'insert') {
    const r = await supabase.from(op.table).insert({ id: op.id, group_id: op.groupId, ...op.values }).select().single()
    if (r.error?.code !== '23505') return { row: r.data ?? undefined, error: r.error ?? undefined, status: r.status }
    // já tinha chegado numa tentativa anterior cuja resposta se perdeu
    const again = await supabase.from(op.table).select('*').eq('id', op.id).maybeSingle()
    return { row: again.data ?? undefined, error: again.error ?? undefined, status: again.status }
  }
  const patch = op.kind === 'delete' ? { deleted_at: op.at } : op.values
  const r = await supabase.from(op.table).update(patch).eq('id', op.id).select()
  if (r.error) return { error: r.error, status: r.status }
  const row = r.data[0] as Row | undefined
  if (!row) return { error: { message: '', code: '42501' }, status: 403 }
  return { row, status: r.status }
}

type Change = Pick<Op, 'table' | 'id' | 'kind'> & { values?: Record<string, unknown> }
async function enqueue(...list: Change[]) {
  const { user, groupId } = state
  if (!user || !groupId) throw new Error('Sem grupo aberto')
  const at = new Date().toISOString()
  const saved: Op[] = []
  for (const c of list) saved.push(await addOp({ values: {}, ...c, userId: user.id, groupId, at }))
  setOps((ops) => [...ops, ...saved])
  sync()
}

type Input<K extends Table> = Partial<Omit<Tables[K], keyof Row>>
export const addRow = <K extends Table>(table: K, values: Input<K>) => enqueue({ table, kind: 'insert', id: crypto.randomUUID(), values })
export const updateRow = async <K extends Table>(table: K, id: string, values: Input<K>) => {
  if (Object.keys(values).length) await enqueue({ table, kind: 'update', id, values })
}
export const removeRow = (table: Table, id: string) => enqueue({ table, kind: 'delete', id })

/** Guarda a foto neste aparelho e na fila; devolve o id para usar no item. */
export async function addPhoto(data: string): Promise<string> {
  const id = crypto.randomUUID()
  await writeCache(photoKey(id), data)
  set({ photos: new Map([...state.photos, [id, data]]) })
  await enqueue({ table: 'photos', kind: 'insert', id, values: { data } })
  return id
}

/** Compra feita: tudo que estava no carrinho recebe a data e sai dele. */
export const finishCart = (ids: string[], today: string) =>
  enqueue(...ids.map((id): Change => ({ table: 'items', kind: 'update', id, values: { in_cart: false, last_bought_on: today } })))

export async function retryOp(op: Op) {
  const fresh = { ...op, error: undefined }
  await putOp(fresh)
  setOps((ops) => ops.map((o) => (o.key === op.key ? fresh : o)))
  sync()
}
export async function discardOp(op: Op) {
  await deleteOp(op.key!)
  setOps((ops) => ops.filter((o) => o.key !== op.key))
}

// ---------------------------------------------------------------- Ações que exigem internet

type Result<T> = { data: T; error?: undefined } | { data?: undefined; error: string }
async function call<T>(p: PromiseLike<{ data: T | null; error: ApiError | null; status: number }>): Promise<Result<T>> {
  const r = await p
  if (r.error) return { error: errorText(r.error, r.status) }
  return { data: r.data as T }
}
async function change(p: PromiseLike<{ data: unknown; error: ApiError | null; status: number }>): Promise<string | null> {
  const r = await call(p)
  if (r.error !== undefined) return r.error
  await sync()
  return null
}
async function enter(p: PromiseLike<{ data: string | null; error: ApiError | null; status: number }>): Promise<string | null> {
  const r = await call(p)
  if (r.error !== undefined) return r.error
  await sync()
  await openGroup(r.data)
  return null
}

export const createGroup = (name: string) => enter(supabase.rpc('create_group', { group_name: name }))
export const joinGroup = (code: string) => enter(supabase.rpc('join_group', { code }))
export async function previewInvite(code: string): Promise<Result<{ group_name: string; member_count: number; already_member: boolean }>> {
  const r = await call<{ group_name: string; member_count: number; already_member: boolean }[]>(supabase.rpc('preview_invite', { code }))
  if (r.error !== undefined) return r
  return r.data[0] ? { data: r.data[0] } : { error: 'Convite inválido ou expirado. Peça um novo código.' }
}
export const renameGroup = (gid: string, name: string) => change(supabase.from('groups').update({ name }).eq('id', gid))
export const rotateInvite = (gid: string) => change(supabase.rpc('rotate_invite', { gid }))
export const setRole = (gid: string, member: string, new_role: Role) => change(supabase.rpc('set_member_role', { gid, member, new_role }))
export const removeMember = (gid: string, member: string) => change(supabase.rpc('remove_member', { gid, member }))
export const leaveGroup = (gid: string) => change(supabase.rpc('leave_group', { gid }))
export const renameMe = (name: string) => change(supabase.from('profiles').update({ name }).eq('id', state.user!.id))
export function saveCategory(gid: string, c: { id?: string; name: string; icon: string }) {
  const { id, ...values } = c
  if (id) return change(supabase.from('categories').update(values).eq('id', id))
  const position = Math.max(0, ...state.categories.map((x) => x.position)) + 1
  return change(supabase.from('categories').insert({ ...values, group_id: gid, position }))
}
export const archiveCategory = (id: string) =>
  change(supabase.from('categories').update({ archived_at: new Date().toISOString() }).eq('id', id))
export function saveCard(gid: string, id: string | undefined, values: Partial<CardSettings>, kind: Card['kind'] = 'other') {
  if (id) return change(supabase.from('cards').update(values).eq('id', id))
  const position = Math.max(0, ...state.cards.map((x) => x.position)) + 1
  return change(supabase.from('cards').insert({ ...values, kind, group_id: gid, position }))
}
export const rebuildCard = (card: string) => change(supabase.rpc('rebuild_card', { card }))
export type Plan = Pick<Invoice, 'due_original' | 'due_on' | 'due_reason' | 'closes_on' | 'buys_until'>
export const previewInvoices = (gid: string, c: CardSettings) => call<Plan[]>(supabase.rpc('preview_invoices', {
  gid, due_day: c.due_day, closing_days: c.closing_days, day_included: c.closing_day_included, from_adjusted: c.closing_from_adjusted,
}))
export interface CardChange { id: number; user_id: string | null; changed_at: string; before: Partial<CardSettings>; after: Partial<CardSettings> }
export const cardHistory = (card: string) =>
  call<CardChange[]>(supabase.from('card_history').select('id, user_id, changed_at, before, after').eq('card_id', card).order('id', { ascending: false }).limit(50))

export interface LoggedChange { id: number; row_id: string; entity: string; user_id: string | null; changed_at: string; before: Record<string, unknown>; after: Record<string, unknown> }
/** Quem mudou o quê, e quando, em qualquer das linhas informadas. */
export const changeLog = (rows: string[]) =>
  call<LoggedChange[]>(supabase.from('change_log').select('id, row_id, entity, user_id, changed_at, before, after').in('row_id', rows.slice(0, 100)).order('id', { ascending: false }).limit(100))

export interface ImportInput {
  id: string // o mesmo a cada tentativa: confirmar de novo não repete
  card_id: string; due_on: string; closes_on: string | null; total_cents: number | null
  file_name: string; file_hash: string; issuer: string; holder: string; last4: string
  lines: { kind: 'purchase' | 'credit' | 'payment'; key: string; description: string; date: string; amount_cents: number; number: number; of: number; category_id: string | null; expense_id: string | null }[]
}
export async function importInvoice(p: ImportInput): Promise<Result<{ created: number; skipped: number; moved: number }>> {
  const r = await call<{ created: number; skipped: number; moved: number }>(supabase.rpc('import_invoice', { p }))
  if (r.error === undefined) await sync()
  return r
}
export const undoImport = (id: string) => change(supabase.rpc('undo_import', { import: id }))

export const savePlace = (gid: string, place: { uf: string | null; city: string; timezone: string }) => change(supabase.from('groups').update(place).eq('id', gid))
export const listHolidays = (gid: string, y: number) => call<{ day: string; name: string }[]>(supabase.rpc('list_holidays', { gid, y }))
export const addHoliday = (gid: string, h: Omit<Holiday, 'id'>) => change(supabase.from('group_holidays').insert({ ...h, group_id: gid }))
export const removeHoliday = (id: string) => change(supabase.from('group_holidays').update({ archived_at: new Date().toISOString() }).eq('id', id))
export const archiveCard = (id: string) =>
  change(supabase.from('cards').update({ archived_at: new Date().toISOString() }).eq('id', id))

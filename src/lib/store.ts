// Estado do app e sincronização com o Supabase.
//
// Leitura: cópia local -> diferença desde a última sincronização -> eventos do Realtime.
// Escrita: toda alteração entra na fila local (aparece na hora) e é enviada em ordem.
// O id do gasto é criado no aparelho, então reenviar após uma queda não duplica nada.
import type { RealtimeChannel, Session } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'
import { addOp, deleteOp, dropCache, putOp, readCache, readOps, writeCache } from './db.ts'
import { mergeRows, type Expense, type ExpenseInput, type Op, type Role } from './logic.ts'
import { AUTH_KEY, supabase } from './supabase.ts'

export interface User { id: string; email: string; name: string }
export interface Group { id: string; name: string; invite_code: string; role: Role }
export interface Member { id: string; name: string; role: Role; active: boolean }
export interface Category { id: string; name: string; icon: string; position: number; archived: boolean }

export interface State {
  user: User | null
  recovering: boolean // abriu pelo link de redefinição de senha
  groupsReady: boolean
  groups: Group[]
  groupId: string | null
  dataReady: boolean
  members: Member[]
  categories: Category[]
  rows: ReadonlyMap<string, Expense>
  ops: Op[]
  online: boolean
  live: boolean // Realtime conectado
  notice: { id: number; text: string } | null
}

const LAST_USER = 'nossos-gastos-user'
const savedUser = (): User | null => {
  try { return JSON.parse(localStorage.getItem(LAST_USER) ?? 'null') } catch { return null }
}

const EMPTY_GROUP = { dataReady: false, members: [], categories: [], rows: new Map<string, Expense>(), live: false }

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
    const { user, groupId, dataReady, members, categories, rows } = state
    if (user && groupId && dataReady)
      writeCache(groupKey(user.id, groupId), { members, categories, rows: [...rows.values()] }).catch(() => {})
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

export async function openGroup(gid: string) {
  const user = state.user
  if (!user || state.groupId === gid) return
  closeChannel()
  set({ groupId: gid, ...EMPTY_GROUP })
  const cached = await readCache<{ members: Member[]; categories: Category[]; rows: Expense[] }>(groupKey(user.id, gid)).catch(() => undefined)
  if (state.groupId !== gid || state.user?.id !== user.id) return
  if (cached && !state.dataReady)
    set({ dataReady: true, members: cached.members, categories: cached.categories, rows: mergeRows(state.rows, cached.rows) })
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
  ch.on('postgres_changes', { event: '*', schema: 'public', table: 'expenses', filter: mine }, ({ new: row }) => {
    if (channel === ch && 'id' in row) receive([row as Expense])
  })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter: mine }, () => sync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'group_members', filter: `user_id=eq.${uid}` }, () => sync())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', filter: mine }, () => sync())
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

function receive(rows: Expense[]) {
  const own = rows.filter((r) => r.group_id === state.groupId)
  if (!own.length) return
  set({ rows: mergeRows(state.rows, own) })
  saveGroupSoon()
  if (own.some((r) => !state.members.some((m) => m.id === r.user_id))) sync()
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
    .select('role, joined_at, groups(id, name, invite_code)').eq('user_id', uid).is('left_at', null).order('joined_at'))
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
  const [membersRes, categoriesRes, rows] = await Promise.all([
    supabase.from('group_members').select('user_id, role, left_at, profiles(name)').eq('group_id', gid).order('joined_at').order('user_id'),
    supabase.from('categories').select('id, name, icon, position, archived_at').eq('group_id', gid).order('position').order('name'),
    fetchExpenses(gid),
  ])
  if (!current()) return
  const members = check(membersRes).map((m) => ({
    id: m.user_id as string, role: m.role as Role, active: !m.left_at,
    name: (m.profiles as unknown as { name: string } | null)?.name ?? 'Integrante',
  }))
  const categories = check(categoriesRes).map(({ archived_at, ...c }) => ({ ...c, archived: !!archived_at }) as Category)
  fullSyncDone.add(gid)
  const me = members.find((m) => m.id === uid)
  const user = me && me.name !== state.user!.name ? { ...state.user!, name: me.name } : state.user!
  if (user !== state.user) localStorage.setItem(LAST_USER, JSON.stringify(user))
  set({ user, members, categories, rows: mergeRows(state.rows, rows), dataReady: true })
  saveGroupSoon()
}

/** Na primeira vez da sessão busca tudo; depois, só o que mudou. */
async function fetchExpenses(gid: string): Promise<Expense[]> {
  let since = ''
  if (fullSyncDone.has(gid)) {
    let newest = 0
    for (const r of state.rows.values()) newest = Math.max(newest, Date.parse(r.updated_at))
    // folga de 10 min cobre gravações que terminaram fora de ordem no banco
    if (newest) since = new Date(newest - 600_000).toISOString()
  }
  const out: Expense[] = []
  const PAGE = 1000
  let last: Expense | undefined
  for (;;) {
    let q = supabase.from('expenses').select('*').eq('group_id', gid).order('updated_at').order('id').limit(PAGE)
    if (last) q = q.or(`updated_at.gt."${last.updated_at}",and(updated_at.eq."${last.updated_at}",id.gt.${last.id})`)
    else if (since) q = q.gte('updated_at', since)
    const page = check(await q) as Expense[]
    out.push(...page)
    if (page.length < PAGE) return out
    last = page[page.length - 1]
  }
}

// ---------------------------------------------------------------- Fila de envios

const withLock = <T,>(fn: () => Promise<T>): Promise<T> =>
  navigator.locks ? navigator.locks.request('nossos-gastos-fila', fn) as Promise<T> : fn()

const setOps = (fn: (ops: Op[]) => Op[], row?: Expense) =>
  set({ ops: fn(state.ops), ...(row && row.group_id === state.groupId ? { rows: mergeRows(state.rows, [row]) } : {}) })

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
      setOps((ops) => ops.filter((o) => o.key !== op.key), row)
      if (row) saveGroupSoon()
      continue
    }
    // Recusado de vez: não some em silêncio, vai para o aviso da tela inicial.
    // Se era a criação, as alterações seguintes do mesmo gasto se juntam a ela.
    const later = op.kind === 'insert' ? queue.filter((o) => o.expenseId === op.expenseId) : []
    const failed: Op = { ...op, input: later.findLast((o) => o.input)?.input ?? op.input, error: errorText(error, status) }
    const drop = new Set(later.map((o) => o.key))
    if (later.some((o) => o.kind === 'delete')) drop.add(op.key)
    else await putOp(failed)
    for (const key of drop) await deleteOp(key!)
    for (const o of later) queue.splice(queue.indexOf(o), 1)
    setOps((ops) => ops.filter((o) => !drop.has(o.key)).map((o) => (o.key === op.key ? failed : o)))
  }
})

async function send(op: Op): Promise<{ row?: Expense; error?: ApiError; status: number }> {
  const table = supabase.from('expenses')
  if (op.kind === 'insert') {
    const r = await table.insert({ id: op.expenseId, group_id: op.groupId, ...op.input }).select().single()
    if (r.error?.code !== '23505') return { row: r.data ?? undefined, error: r.error ?? undefined, status: r.status }
    // já tinha chegado numa tentativa anterior cuja resposta se perdeu
    const again = await supabase.from('expenses').select('*').eq('id', op.expenseId).maybeSingle()
    return { row: again.data ?? undefined, error: again.error ?? undefined, status: again.status }
  }
  const patch = op.kind === 'delete' ? { deleted_at: op.at } : op.input!
  const r = await table.update(patch).eq('id', op.expenseId).select()
  if (r.error) return { error: r.error, status: r.status }
  const row = r.data[0] as Expense | undefined
  if (!row) return { error: { message: '', code: '42501' }, status: 403 }
  return { row, status: r.status }
}

async function enqueue(op: Omit<Op, 'userId' | 'groupId' | 'at'>, groupId = state.groupId) {
  if (!state.user || !groupId) throw new Error('Sem grupo aberto')
  const saved = await addOp({ ...op, userId: state.user.id, groupId, at: new Date().toISOString() })
  setOps((ops) => [...ops, saved])
  sync()
}

export const addExpense = (input: ExpenseInput) => enqueue({ kind: 'insert', expenseId: crypto.randomUUID(), input })
export const updateExpense = (id: string, input: ExpenseInput) => enqueue({ kind: 'update', expenseId: id, input })
export const removeExpense = (id: string) => enqueue({ kind: 'delete', expenseId: id })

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

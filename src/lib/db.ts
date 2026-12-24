// Armazenamento no aparelho: cópia para leitura sem internet e fila de envios.
import { openDB } from 'idb'
import type { ExpenseInput, Op } from './logic.ts'

const db = openDB('nossos-gastos', 1, {
  upgrade(d) {
    d.createObjectStore('cache')
    d.createObjectStore('ops', { keyPath: 'key', autoIncrement: true })
  },
})

export const readCache = async <T>(key: string): Promise<T | undefined> => (await db).get('cache', key)
export const writeCache = async (key: string, value: unknown) => { await (await db).put('cache', value, key) }
export const dropCache = async (prefix: string) => {
  const d = await db
  for (const k of await d.getAllKeys('cache')) if (String(k).startsWith(prefix)) await d.delete('cache', k)
}

/** Fila gravada pela versão anterior do app, que só conhecia gastos. */
type OldOp = Omit<Op, 'table' | 'id' | 'values'> & { expenseId: string; input?: ExpenseInput }
const upgrade = (o: Op | OldOp): Op => {
  if ('table' in o) return o
  const { expenseId, input, ...rest } = o
  return { ...rest, table: 'expenses', id: expenseId, values: { ...input } }
}
export const readOps = async (userId: string): Promise<Op[]> =>
  ((await (await db).getAll('ops')) as (Op | OldOp)[]).filter((o) => o.userId === userId).map(upgrade)
export const addOp = async (op: Op): Promise<Op> => ({ ...op, key: (await (await db).add('ops', op)) as number })
export const putOp = async (op: Op) => { await (await db).put('ops', op) }
export const deleteOp = async (key: number) => { await (await db).delete('ops', key) }

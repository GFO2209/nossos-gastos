import { CloudOff, History as HistoryIcon, House, Plus, Settings as SettingsIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { isoDate, visibleExpenses, type Expense } from '../lib/logic.ts'
import { useStore } from '../lib/store.ts'
import { Auth, NewPassword } from './Auth.tsx'
import { useToday } from './common.tsx'
import { ExpenseForm } from './ExpenseForm.tsx'
import { History } from './History.tsx'
import { Home } from './Home.tsx'
import { clearInvite, JoinDialog, pendingInvite, Welcome } from './Join.tsx'
import { Settings } from './Settings.tsx'

const TABS = [
  { id: 'home', label: 'Início', icon: House },
  { id: 'history', label: 'Histórico', icon: HistoryIcon },
  { id: 'settings', label: 'Configurações', icon: SettingsIcon },
] as const
type Tab = (typeof TABS)[number]['id']

export function App() {
  const s = useStore()
  const today = useToday(isoDate)
  const [tab, setTab] = useState<Tab>('home')
  const [form, setForm] = useState<{ expense?: Expense } | null>(null)
  const [invite, setInvite] = useState(pendingInvite)
  const expenses = useMemo(
    () => visibleExpenses(s.rows, s.ops.filter((o) => o.groupId === s.groupId)),
    [s.rows, s.ops, s.groupId])

  const group = s.groups.find((g) => g.id === s.groupId)
  const canWrite = !!group && group.role !== 'viewer'
  const closeInvite = () => { clearInvite(); setInvite(null) }
  // renderiza na hora do toque: é o que permite ao iPhone abrir o teclado sozinho
  const openForm = (expense?: Expense) => flushSync(() => setForm({ expense }))
  const go = (t: Tab) => { setTab(t); scrollTo(0, 0) }

  const toast = (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[calc(0.75rem+env(safe-area-inset-top))] z-50 flex justify-center px-4">
      {s.notice && <p key={s.notice.id} className="toast rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-bg shadow-lg">{s.notice.text}</p>}
    </div>
  )

  if (s.user && s.recovering) return <><NewPassword />{toast}</>
  if (!s.user) return <><Auth invited={!!invite} />{toast}</>
  const user = s.user

  let content
  if (!group) content = s.groupsReady && !s.groups.length
    ? (invite ? <main className="min-h-dvh bg-hero" /> : <Welcome />)
    : <Loading online={s.online} />
  else content = (
    <>
      <div className="mx-auto max-w-xl pb-[calc(10.5rem+env(safe-area-inset-bottom))]">
        {tab === 'home' && <Home s={s} user={user} group={group} expenses={expenses} today={today} onEdit={openForm} onAll={() => go('history')} />}
        {tab === 'history' && <History s={s} user={user} expenses={expenses} today={today} onEdit={canWrite ? openForm : undefined} />}
        {tab === 'settings' && <Settings s={s} user={user} group={group} />}
      </div>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10">
        {canWrite && (
          <div className="mx-auto max-w-xl bg-linear-to-t from-bg from-60% to-transparent px-4 pt-6 pb-3">
            <button className="btn btn-primary pointer-events-auto h-14 w-full text-lg shadow-lg shadow-black/20" onClick={() => openForm()}>
              <Plus size={22} strokeWidth={2.4} aria-hidden /> Adicionar gasto
            </button>
          </div>
        )}
        <nav aria-label="Principal" className="pointer-events-auto border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto grid max-w-xl grid-cols-3">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => go(id)} aria-current={tab === id ? 'page' : undefined}
                className={`flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium ${tab === id ? 'text-accent' : 'text-muted'}`}>
                <Icon size={22} strokeWidth={tab === id ? 2.3 : 1.8} aria-hidden />{label}
              </button>
            ))}
          </div>
        </nav>
      </div>
    </>
  )

  return (
    <>
      {content}
      {form && group && <ExpenseForm expense={form.expense} categories={s.categories} today={today} onClose={() => setForm(null)} />}
      {invite && <JoinDialog code={invite} onClose={closeInvite} onDone={() => go('home')} />}
      {toast}
    </>
  )
}

const Loading = ({ online }: { online: boolean }) => (
  <main className="grid min-h-dvh place-content-center justify-items-center gap-3 px-8 text-center text-muted" role="status">
    {online ? <><img src="./icon.svg" alt="" className="size-14 animate-pulse" /><p>Carregando…</p></>
      : <><CloudOff size={32} aria-hidden /><p>Sem internet. Conecte-se uma vez para carregar seus gastos neste aparelho.</p></>}
  </main>
)

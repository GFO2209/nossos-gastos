import { useEffect, useState } from 'react'
import { createGroup, joinGroup, notify, previewInvite, signOut } from '../lib/store.ts'
import { Dialog, ErrorText, NameForm, useAction } from './common.tsx'

// O código do link sobrevive ao cadastro e ao recarregamento da página.
const KEY = 'nossos-gastos-convite'
const fromUrl = new URLSearchParams(location.search).get('convite')
if (fromUrl) {
  localStorage.setItem(KEY, fromUrl)
  history.replaceState(null, '', location.pathname + location.hash)
}
export const pendingInvite = () => localStorage.getItem(KEY)
export const clearInvite = () => localStorage.removeItem(KEY)
export const inviteLink = (code: string) => `${location.origin}${location.pathname}?convite=${code}`
/** Aceita o código ou o link inteiro colado. */
const parseCode = (text: string) => (/convite=([\w-]+)/.exec(text)?.[1] ?? text).replace(/[^a-z0-9]/gi, '').toUpperCase()

export function JoinDialog({ code, onClose, onDone }: { code: string; onClose: () => void; onDone: () => void }) {
  const [info, setInfo] = useState<{ group_name: string; member_count: number; already_member: boolean } | null>(null)
  const { busy, error, run } = useAction()
  const load = () => run(async () => {
    const r = await previewInvite(code)
    if (r.data) setInfo(r.data)
    return r.error
  })
  useEffect(() => { load() }, [code])
  return (
    <Dialog title="Convite para um grupo" onClose={onClose}>
      {!info && !error && <p className="py-4 text-muted" role="status">Verificando convite…</p>}
      {info && (
        <p className="py-3">
          <strong className="block text-2xl font-semibold">{info.group_name}</strong>
          <span className="text-muted">{info.already_member ? 'Você já participa deste grupo.' : `${info.member_count} ${info.member_count === 1 ? 'pessoa' : 'pessoas'} no grupo. Seus lançamentos ficarão visíveis para todos.`}</span>
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="mt-2 grid gap-2">
        {info && <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => {
          const e = await joinGroup(code)
          if (e) return e
          notify(info.already_member ? `Grupo ${info.group_name}` : `Você entrou em ${info.group_name}`)
          onClose(); onDone()
        })}>{info.already_member ? 'Abrir grupo' : 'Entrar no grupo'}</button>}
        {!info && error && <button className="btn btn-primary" disabled={busy} onClick={load}>Tentar de novo</button>}
        <button className="btn btn-soft" onClick={onClose}>Agora não</button>
      </div>
    </Dialog>
  )
}

export function CodeForm({ onCode }: { onCode: (code: string) => void }) {
  const [text, setText] = useState('')
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); const c = parseCode(text); if (c) onCode(c) }}>
      <label className="grid gap-1.5 text-sm font-medium">Código ou link do convite
        <input data-autofocus className="field" value={text} onChange={(e) => setText(e.target.value)} required autoCapitalize="characters" autoComplete="off" placeholder="Ex.: K7MWP2QX" />
      </label>
      <button className="btn btn-soft">Usar convite</button>
    </form>
  )
}

export function Welcome() {
  const [code, setCode] = useState<string | null>(null)
  return (
    <main className="mx-auto grid max-w-md gap-8 px-5 pt-[calc(3rem+env(safe-area-inset-top))] pb-10">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Comece com um grupo</h1>
        <p className="mt-2 text-muted">Crie o grupo e convide quem divide os gastos com você, ou entre em um que já existe.</p>
      </div>
      <NameForm label="Nome do grupo" placeholder="Ex.: Casa" action="Criar grupo" onSave={createGroup} />
      <div className="border-t border-line pt-6"><CodeForm onCode={setCode} /></div>
      <button className="h-11 text-muted font-medium" onClick={signOut}>Sair da conta</button>
      {code && <JoinDialog code={code} onClose={() => setCode(null)} onDone={() => {}} />}
    </main>
  )
}

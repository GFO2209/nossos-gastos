import { useState, type FormEvent, type ReactNode } from 'react'
import { changePassword, notify, requestReset, signIn, signUp } from '../lib/store.ts'
import { ErrorText, useAction } from './common.tsx'

type Mode = 'in' | 'up' | 'reset'
const TITLES: Record<Mode, string> = { in: 'Entrar', up: 'Criar conta', reset: 'Redefinir senha' }

const Frame = ({ children }: { children: ReactNode }) => (
  <main className="on-hero min-h-dvh bg-hero text-hero-ink">
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-[calc(3rem+env(safe-area-inset-top))]">
      <img src="./icon.svg" alt="" className="size-14 rounded-2xl ring-1 ring-white/20" />
      <h1 className="mt-5 text-4xl font-bold tracking-tight">Nossos Gastos</h1>
      <p className="mt-2 text-hero-muted">Todo mundo lança, todo mundo vê o mesmo total.</p>
      <div className="mt-8 -mx-5 flex-1 rounded-t-3xl bg-bg px-5 pt-6 pb-10 text-ink sm:mx-0 sm:mb-12 sm:flex-none sm:rounded-3xl">{children}</div>
    </div>
  </main>
)

export function Auth({ invited }: { invited: boolean }) {
  const [mode, setMode] = useState<Mode>(invited ? 'up' : 'in')
  const [sent, setSent] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const { busy, error, run, setError } = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    run(async () => {
      if (mode === 'in') return signIn(email.trim(), password)
      if (mode === 'reset') {
        const err = await requestReset(email.trim())
        if (!err) setSent('Se houver uma conta com este e-mail, você receberá um link para criar uma nova senha.')
        return err
      }
      if (password.length < 8) return 'Use uma senha com pelo menos 8 caracteres.'
      const r = await signUp(name.trim(), email.trim(), password)
      if (r.confirm) setSent('Conta criada. Abra o link que enviamos ao seu e-mail e depois entre aqui.')
      return r.error
    })
  }
  const switchTo = (m: Mode) => { setMode(m); setError(null); setSent('') }

  return (
    <Frame>
      {invited && mode !== 'reset' && <p className="mb-5 rounded-xl bg-sunken px-4 py-3 text-sm">Você recebeu um convite. Crie sua conta ou entre para participar do grupo.</p>}
      <h2 className="text-xl font-semibold">{TITLES[mode]}</h2>
      <form onSubmit={submit} className="mt-4 grid gap-4">
        {mode === 'up' && (
          <label className="grid gap-1.5 text-sm font-medium">Seu nome
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} autoComplete="given-name" placeholder="Como os outros vão ver você" />
          </label>
        )}
        <label className="grid gap-1.5 text-sm font-medium">E-mail
          <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" autoCapitalize="none" />
        </label>
        {mode !== 'reset' && (
          <label className="grid gap-1.5 text-sm font-medium">Senha
            <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'} placeholder={mode === 'up' ? 'Pelo menos 8 caracteres' : ''} />
          </label>
        )}
        <ErrorText>{error}</ErrorText>
        {sent && <p role="status" className="rounded-xl bg-sunken px-4 py-3 text-sm">{sent}</p>}
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Aguarde…' : mode === 'reset' ? 'Enviar link' : TITLES[mode]}</button>
      </form>
      <div className="mt-4 grid justify-items-center text-accent font-medium">
        {mode === 'in'
          ? <><button className="h-11 px-3" onClick={() => switchTo('up')}>Criar uma conta</button><button className="h-11 px-3 text-muted" onClick={() => switchTo('reset')}>Esqueci minha senha</button></>
          : <button className="h-11 px-3" onClick={() => switchTo('in')}>Já tenho conta</button>}
      </div>
    </Frame>
  )
}

export function NewPassword() {
  const [password, setPassword] = useState('')
  const { busy, error, run } = useAction()
  return (
    <Frame>
      <form className="grid gap-4" onSubmit={(e) => {
        e.preventDefault()
        run(async () => (password.length < 8 ? 'Use uma senha com pelo menos 8 caracteres.' : changePassword(password)))
      }}>
        <label className="grid gap-1.5 text-sm font-medium">Nova senha
          <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus autoComplete="new-password" />
        </label>
        <ErrorText>{error}</ErrorText>
        <button className="btn btn-primary" disabled={busy}>Salvar nova senha</button>
      </form>
    </Frame>
  )
}

export const copy = async (text: string, done: string) => {
  try { await navigator.clipboard.writeText(text); notify(done) } catch { notify('Não foi possível copiar') }
}

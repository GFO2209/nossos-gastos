import { ChevronRight, Copy, MapPin, Pencil, Plus, Share2, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { install, isInstalled, isIOS, useInstallOffer } from '../lib/install.ts'
import type { Role } from '../lib/logic.ts'
import {
  archiveCard, archiveCategory, createGroup, leaveGroup, notify, openGroup, removeMember, renameGroup, renameMe, rotateInvite,
  saveCard, saveCategory, setRole, signOut, type Card, type Category, type Group, type Member, type State, type User,
} from '../lib/store.ts'
import { getShowLimits, getTheme, setShowLimits, setTheme, type Theme } from '../lib/theme.ts'
import { copy } from './Auth.tsx'
import { CategoryIcon, Confirm, Dialog, ErrorText, ICONS, memberColor, NameForm, Page, PaymentIcon, useAction } from './common.tsx'
import { Segmented } from './fields.tsx'
import { placeText, PlaceDialog } from './Place.tsx'
import { CodeForm, inviteLink, JoinDialog } from './Join.tsx'

const ROLES: Record<Role, { label: string; help: string }> = {
  admin: { label: 'Administrador', help: 'Lança gastos e gerencia o grupo e as pessoas.' },
  member: { label: 'Integrante', help: 'Lança gastos e edita os próprios.' },
  viewer: { label: 'Somente leitura', help: 'Vê tudo, mas não lança nem edita.' },
}

type Open =
  | { kind: 'name' | 'group' | 'new-group' | 'code' | 'rotate' | 'leave' | 'logout' | 'place' }
  | { kind: 'join'; code: string }
  | { kind: 'member'; member: Member }
  | { kind: 'category'; category?: Category }
  | { kind: 'card'; card?: Card }

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mb-7">
    <h2 className="px-4 pb-2 text-[15px] font-medium text-muted">{title}</h2>
    <div className="card divide-y divide-line overflow-hidden">{children}</div>
  </section>
)
const Row = ({ children, onClick, end }: { children: ReactNode; onClick?: () => void; end?: ReactNode }) => {
  const cls = 'flex min-h-13 w-full items-center gap-3 px-4 py-2.5 text-left'
  const inner = <><span className="flex min-w-0 flex-1 items-center gap-3">{children}</span><span className="flex shrink-0 items-center gap-1 text-muted">{end}{onClick && !end && <ChevronRight size={18} aria-hidden />}</span></>
  return onClick ? <button className={`${cls} active:bg-sunken`} onClick={onClick}>{inner}</button> : <div className={cls}>{inner}</div>
}

export function Settings({ s, user, group }: { s: State; user: User; group: Group }) {
  const [open, setOpen] = useState<Open | null>(null)
  const [theme, pickTheme] = useState(getTheme)
  const [limits, pickLimits] = useState(getShowLimits)
  const offer = useInstallOffer()
  const close = () => setOpen(null)
  const admin = group.role === 'admin'
  const canWrite = group.role !== 'viewer'
  const active = s.members.filter((m) => m.active)
  const pending = s.ops.length

  const share = async () => {
    const url = inviteLink(group.invite_code)
    if (!navigator.share) return copy(url, 'Link copiado')
    try { await navigator.share({ title: 'Nossos Gastos', text: `Entre no grupo ${group.name} no Nossos Gastos. Código: ${group.invite_code}`, url }) } catch { /* cancelado */ }
  }

  return (
    <Page title="Configurações">

      <Section title="Convidar">
        <div className="px-4 py-4">
          <p className="text-sm text-muted">Quem tiver o link ou o código entra em <strong className="text-ink">{group.name}</strong>.</p>
          <div className="mt-3 flex items-center justify-between rounded-xl bg-sunken pl-4">
            <span className="py-3 text-xl font-bold tracking-[0.15em]" data-testid="invite">{group.invite_code}</span>
            <button className="icon-btn" aria-label="Copiar código" onClick={() => copy(group.invite_code, 'Código copiado')}><Copy size={19} /></button>
          </div>
          <button className="btn btn-primary mt-3 w-full" onClick={share}><Share2 size={18} aria-hidden /> Enviar link de convite</button>
          {admin && <button className="mt-1 h-11 w-full text-sm font-medium text-muted" onClick={() => setOpen({ kind: 'rotate' })}>Trocar o código</button>}
        </div>
      </Section>

      <Section title="Integrantes">
        {active.map((m) => (
          <Row key={m.id} onClick={admin && active.length > 1 ? () => setOpen({ kind: 'member', member: m }) : undefined}
            end={<span className="text-sm">{ROLES[m.role].label}</span>}>
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: memberColor(s.members, m.id) }} />
            <span className="truncate">{m.name}{m.id === user.id && <span className="text-muted"> (você)</span>}</span>
          </Row>
        ))}
      </Section>

      <Section title="Formas de pagamento">
        {s.cards.filter((c) => !c.archived && c.kind !== 'credit').map((c) => (
          <Row key={c.id} onClick={canWrite ? () => setOpen({ kind: 'card', card: c }) : undefined} end={canWrite && <Pencil size={16} aria-hidden />}>
            <PaymentIcon card={c} size={20} /><span className="truncate">{c.name}</span>
          </Row>
        ))}
        {canWrite && <Row onClick={() => setOpen({ kind: 'card' })} end={<></>}><Plus size={20} className="text-accent" aria-hidden /><span className="text-accent">Adicionar forma de pagamento</span></Row>}
        <p className="px-4 py-3 text-[15px] text-muted">Os cartões de crédito ficam na aba Cartões.</p>
      </Section>

      <Section title="Local e feriados">
        <Row onClick={() => setOpen({ kind: 'place' })}><MapPin size={20} aria-hidden /><span className="truncate">{placeText(group)}</span></Row>
      </Section>

      <Section title="Categorias">
        {s.categories.filter((c) => !c.archived).map((c) => (
          <Row key={c.id} onClick={canWrite ? () => setOpen({ kind: 'category', category: c }) : undefined} end={canWrite && <Pencil size={16} aria-hidden />}>
            <CategoryIcon name={c.icon} /><span className="truncate">{c.name}</span>
          </Row>
        ))}
        {canWrite && <Row onClick={() => setOpen({ kind: 'category' })} end={<></>}><Plus size={20} className="text-accent" aria-hidden /><span className="text-accent">Nova categoria</span></Row>}
      </Section>

      <Section title="Grupos">
        {s.groups.map((g) => (
          <Row key={g.id} onClick={g.id !== group.id ? () => { openGroup(g.id); notify(`Grupo ${g.name}`); scrollTo(0, 0) } : admin ? () => setOpen({ kind: 'group' }) : undefined}
            end={g.id === group.id ? <><span className="text-sm">Aberto</span>{admin && <Pencil size={16} aria-label="Renomear" />}</> : undefined}>
            <span className="truncate">{g.name}</span>
          </Row>
        ))}
        <Row onClick={() => setOpen({ kind: 'new-group' })}>Criar outro grupo</Row>
        <Row onClick={() => setOpen({ kind: 'code' })}>Entrar com um convite</Row>
        <Row onClick={() => setOpen({ kind: 'leave' })} end={<></>}><span className="truncate text-danger">Sair de {group.name}</span></Row>
      </Section>

      <Section title="Aparência">
        <div className="p-3">
          <Segmented<Theme> label="Tema" value={theme} options={[['system', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']]} onChange={(t) => { setTheme(t); pickTheme(t) }} />
        </div>
        <label className="flex min-h-13 cursor-pointer items-center gap-3 px-4 py-2.5">
          <span className="min-w-0 flex-1">Valores do limite<span className="block text-[15px] text-muted">Mostra em reais, embaixo da barra de cada cartão, quanto do limite foi usado.</span></span>
          <input type="checkbox" role="switch" className="switch" checked={limits} onChange={(e) => { setShowLimits(e.target.checked); pickLimits(e.target.checked) }} />
        </label>
      </Section>

      {!isInstalled() && (offer || isIOS()) && (
        <Section title="Instalar o aplicativo">
          <div className="px-4 py-4 text-sm text-muted">
            {offer
              ? <><p>Abra direto da tela inicial, em tela cheia.</p><button className="btn btn-primary mt-3 w-full" onClick={install}>Instalar</button></>
              : <p>No Safari, toque em <strong className="text-ink">Compartilhar</strong> e depois em <strong className="text-ink">Adicionar à Tela de Início</strong>. Ao abrir pelo ícone, entre com sua conta uma vez.</p>}
          </div>
        </Section>
      )}

      <Section title="Sua conta">
        <Row onClick={() => setOpen({ kind: 'name' })} end={<Pencil size={16} aria-hidden />}>
          <span className="min-w-0"><span className="block truncate">{user.name}</span><span className="block truncate text-sm text-muted">{user.email}</span></span>
        </Row>
        <Row onClick={() => (pending ? setOpen({ kind: 'logout' }) : signOut())} end={<></>}><span className="text-danger">Sair da conta</span></Row>
      </Section>

      {open?.kind === 'name' && <Dialog title="Seu nome" onClose={close}><NameForm label="Como os outros veem você" initial={user.name} action="Salvar" onSave={async (n) => { const e = await renameMe(n); if (!e) close(); return e }} /></Dialog>}
      {open?.kind === 'group' && <Dialog title="Renomear grupo" onClose={close}><NameForm label="Nome do grupo" initial={group.name} action="Salvar" onSave={async (n) => { const e = await renameGroup(group.id, n); if (!e) close(); return e }} /></Dialog>}
      {open?.kind === 'new-group' && <Dialog title="Novo grupo" onClose={close}><NameForm label="Nome do grupo" placeholder="Ex.: Viagem" action="Criar grupo" onSave={async (n) => { const e = await createGroup(n); if (!e) { close(); scrollTo(0, 0) } return e }} /></Dialog>}
      {open?.kind === 'code' && <Dialog title="Entrar com um convite" onClose={close}><CodeForm onCode={(code) => setOpen({ kind: 'join', code })} /></Dialog>}
      {open?.kind === 'join' && <JoinDialog code={open.code} onClose={close} onDone={() => scrollTo(0, 0)} />}
      {open?.kind === 'rotate' && <Confirm title="Trocar o código?" danger={false} action="Trocar" onClose={close} text="O código e os links já enviados deixam de funcionar. Quem já está no grupo continua." onConfirm={() => rotateInvite(group.id)} />}
      {open?.kind === 'leave' && <Confirm title={`Sair de ${group.name}?`} action="Sair" onClose={close}
        text={active.length > 1 ? 'Você deixa de ver os gastos do grupo. O que você já lançou continua no total dos outros integrantes.' : 'Você é a única pessoa no grupo. Ao sair, ninguém mais terá acesso a esses gastos.'}
        onConfirm={() => leaveGroup(group.id)} />}
      {open?.kind === 'logout' && <Confirm title="Sair com alterações pendentes?" action="Sair" onClose={close}
        text={`${pending === 1 ? '1 alteração ainda não chegou' : `${pending} alterações ainda não chegaram`} ao grupo. Ela${pending === 1 ? ' fica guardada' : 's ficam guardadas'} neste aparelho até você entrar de novo.`} onConfirm={signOut} />}
      {open?.kind === 'place' && <PlaceDialog s={s} group={group} onClose={close} />}
      {open?.kind === 'member' && <MemberDialog group={group} member={open.member} me={open.member.id === user.id} onClose={close} />}
      {open?.kind === 'category' && <CategoryDialog group={group} category={open.category} onClose={close} />}
      {open?.kind === 'card' && <CardDialog group={group} card={open.card} onClose={close} />}
    </Page>
  )
}

function MemberDialog({ group, member, me, onClose }: { group: Group; member: Member; me: boolean; onClose: () => void }) {
  const { busy, error, run } = useAction()
  const [removing, setRemoving] = useState(false)
  return (
    <Dialog title={member.name} onClose={onClose}>
      <div className="grid gap-2 pt-2" role="radiogroup" aria-label="Permissão">
        {(Object.keys(ROLES) as Role[]).map((r) => (
          <button key={r} role="radio" aria-checked={member.role === r} disabled={busy}
            className={`rounded-xl border-2 bg-surface px-4 py-3 text-left ${member.role === r ? 'border-accent' : 'border-transparent'}`}
            onClick={() => run(async () => { const e = await setRole(group.id, member.id, r); if (!e) { notify('Permissão alterada'); onClose() } return e })}>
            <span className="block font-medium">{ROLES[r].label}</span><span className="text-sm text-muted">{ROLES[r].help}</span>
          </button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
      {!me && <button className="btn mt-2 w-full text-danger" onClick={() => setRemoving(true)}><Trash2 size={18} aria-hidden /> Remover do grupo</button>}
      {removing && <Confirm title={`Remover ${member.name}?`} action="Remover" onClose={() => setRemoving(false)}
        text="Os gastos já lançados continuam nos totais. O código de convite será trocado para que a pessoa não volte sem um novo convite."
        onConfirm={async () => { const e = await removeMember(group.id, member.id); if (!e) onClose(); return e }} />}
    </Dialog>
  )
}

function CardDialog({ group, card, onClose }: { group: Group; card?: Card; onClose: () => void }) {
  const [removing, setRemoving] = useState(false)
  return (
    <Dialog title={card ? 'Editar forma de pagamento' : 'Nova forma de pagamento'} onClose={onClose}>
      <NameForm label="Nome" initial={card?.name} placeholder="Ex.: Vale-alimentação" action="Salvar"
        onSave={async (name) => { const e = await saveCard(group.id, card?.id, { name }); if (!e) onClose(); return e }} />
      {card && <button className="btn mt-2 w-full text-danger" onClick={() => setRemoving(true)}><Trash2 size={18} aria-hidden /> Remover</button>}
      {removing && card && <Confirm title={`Remover ${card.name}?`} action="Remover" onClose={() => setRemoving(false)}
        text="Some das opções ao lançar um gasto. Os gastos antigos continuam mostrando esta forma de pagamento."
        onConfirm={async () => { const e = await archiveCard(card.id); if (!e) onClose(); return e }} />}
    </Dialog>
  )
}

function CategoryDialog({ group, category, onClose }: { group: Group; category?: Category; onClose: () => void }) {
  const [icon, setIcon] = useState(category?.icon ?? 'tag')
  const [removing, setRemoving] = useState(false)
  return (
    <Dialog title={category ? 'Editar categoria' : 'Nova categoria'} onClose={onClose}>
      <div className="mb-4 grid grid-cols-6 gap-2" role="radiogroup" aria-label="Ícone">
        {Object.entries(ICONS).map(([k, { label }]) => (
          <button key={k} type="button" role="radio" aria-checked={icon === k} aria-label={label} onClick={() => setIcon(k)}
            className={`grid h-12 place-items-center rounded-xl ${icon === k ? 'bg-fill text-on-fill' : 'bg-sunken'}`}><CategoryIcon name={k} /></button>
        ))}
      </div>
      <NameForm label="Nome" initial={category?.name} placeholder="Ex.: Animais" action="Salvar"
        onSave={async (name) => { const e = await saveCategory(group.id, { id: category?.id, name, icon }); if (!e) onClose(); return e }} />
      {category && <button className="btn mt-2 w-full text-danger" onClick={() => setRemoving(true)}><Trash2 size={18} aria-hidden /> Excluir categoria</button>}
      {removing && category && <Confirm title={`Excluir ${category.name}?`} action="Excluir" onClose={() => setRemoving(false)}
        text="Ela some da lista ao lançar um gasto. Os gastos antigos continuam com essa categoria."
        onConfirm={async () => { const e = await archiveCategory(category.id); if (!e) onClose(); return e }} />}
    </Dialog>
  )
}

import { CalendarClock, CalendarSync, Check, ChevronLeft, Heart, Image as ImageIcon, Minus, Plus, ShoppingBasket, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { changes, formatDate, oldestFirst, timeSince, type Item } from '../lib/logic.ts'
import { addRow, finishCart, notify, removeRow, updateRow, type State } from '../lib/store.ts'
import { Confirm, Dialog, Empty, ErrorText, memberName, Page } from './common.tsx'
import { Labeled, PhotoField, savePhoto, type PhotoValue } from './fields.tsx'

export type ListKind = Item['list']
export const LIST_NAMES: Record<ListKind, string> = { wish: 'Wishlist', essential: 'Essencial' }

const count = (n: number) => (n === 1 ? '1 item' : `${n} itens`)

export function ListsPage({ items, subs, fixed, onOpen }: { items: Item[]; subs: number; fixed: number; onOpen: (k: ListKind | 'subs' | 'fixed') => void }) {
  const tile = (kind: ListKind, Icon: typeof Heart, color: string) => (
    <button onClick={() => onOpen(kind)} className="card grid justify-items-center gap-3 px-3 py-7 transition-transform active:scale-[0.97]">
      <span className="grid size-20 place-items-center rounded-[1.4rem] text-white" style={{ background: color }}><Icon size={40} strokeWidth={1.8} aria-hidden /></span>
      <span><span className="block text-lg font-semibold">{LIST_NAMES[kind]}</span><span className="text-[15px] text-muted">{count(items.filter((i) => i.list === kind).length)}</span></span>
    </button>
  )
  return (
    <Page title="Listas">
      <div className="grid grid-cols-2 gap-4">
        {tile('wish', Heart, '#e0356b')}
        {tile('essential', ShoppingBasket, '#1f8f3f')}
        <button onClick={() => onOpen('fixed')} className="card col-span-2 flex items-center gap-4 px-5 py-5 text-left transition-transform active:scale-[0.97]">
          <span className="grid size-16 shrink-0 place-items-center rounded-[1.2rem] text-white" style={{ background: '#0a74e6' }}><CalendarClock size={32} strokeWidth={1.8} aria-hidden /></span>
          <span><span className="block text-lg font-semibold">Gastos fixos</span><span className="text-[15px] text-muted">{fixed === 1 ? '1 ativo' : `${fixed} ativos`}</span></span>
        </button>
        <button onClick={() => onOpen('subs')} className="card col-span-2 flex items-center gap-4 px-5 py-5 text-left transition-transform active:scale-[0.97]">
          <span className="grid size-16 shrink-0 place-items-center rounded-[1.2rem] text-white" style={{ background: '#7a4bd1' }}><CalendarSync size={32} strokeWidth={1.8} aria-hidden /></span>
          <span><span className="block text-lg font-semibold">Assinaturas</span><span className="text-[15px] text-muted">{subs === 1 ? '1 serviço' : `${subs} serviços`}</span></span>
        </button>
      </div>
    </Page>
  )
}

const Thumb = ({ s, item, size = 'size-14' }: { s: State; item: Item; size?: string }) => {
  const src = item.photo_id ? s.photos.get(item.photo_id) : undefined
  return (
    <span className={`grid ${size} shrink-0 place-items-center overflow-hidden rounded-2xl bg-sunken text-muted`}>
      {src ? <img src={src} alt="" className="size-full object-cover" /> : <ImageIcon size={22} strokeWidth={1.6} aria-hidden />}
    </span>
  )
}

export const Back = ({ onBack }: { onBack: () => void }) => (
  <button className="-ml-2 flex h-11 items-center text-accent" onClick={onBack}><ChevronLeft size={26} aria-hidden /> Listas</button>
)

export function WishPage({ s, items, today, onBack, onEdit }: { s: State; items: Item[]; today: string; onBack: () => void; onEdit?: (i: Item) => void }) {
  const list = oldestFirst(items.filter((i) => i.list === 'wish'))
  return (
    <Page title="Wishlist" back={<Back onBack={onBack} />}>
      {list.length ? (
        <ul className="card overflow-hidden" aria-label="Wishlist">
          {list.map((i) => {
            const body = (
              <>
                <Thumb s={s} item={i} size="size-16" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">{i.name}</span>
                  <span className="mt-0.5 block text-[15px] text-muted">Desde {formatDate(i.added_on)} · {timeSince(i.added_on, today)}</span>
                  <span className="block truncate text-[15px] text-muted">{i.pending ? 'Aguardando envio' : memberName(s.members, i.user_id)}</span>
                </span>
              </>
            )
            const cls = 'flex w-full items-center gap-3.5 px-4 py-3 text-left'
            return (
              <li key={i.id} className="border-b border-line last:border-0">
                {onEdit ? <button className={`${cls} active:bg-sunken`} aria-label={`Editar ${i.name}`} onClick={() => onEdit(i)}>{body}</button> : <div className={cls}>{body}</div>}
              </li>
            )
          })}
        </ul>
      ) : s.dataReady && <Empty>O que vocês querem comprar um dia. A data de entrada fica registrada, e o que espera há mais tempo aparece primeiro.</Empty>}
    </Page>
  )
}

export function EssentialPage({ s, items, today, onBack, onEdit }: { s: State; items: Item[]; today: string; onBack: () => void; onEdit?: (i: Item) => void }) {
  const list = essentials(items)
  return (
    <Page title="Essencial" back={<Back onBack={onBack} />}>
      {list.length ? (
        <>
          {onEdit && <p className="px-4 pb-2 text-[15px] text-muted">Toque no <Plus size={15} className="inline" aria-label="mais" /> para pôr no carrinho, ou no item para editar.</p>}
          <ul className="card overflow-hidden" aria-label="Essencial">
            {list.map((i) => {
              const body = (
                <>
                  <Thumb s={s} item={i} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium break-words">{i.name}</span>
                    <span className="mt-0.5 block text-[15px] text-muted">{i.last_bought_on ? `Comprado em ${formatDate(i.last_bought_on)} · ${timeSince(i.last_bought_on, today)}` : 'Ainda não comprado'}</span>
                  </span>
                </>
              )
              return (
                <li key={i.id} className="flex items-center border-b border-line pr-2 last:border-0">
                  {onEdit ? <button className="flex min-w-0 flex-1 items-center gap-3.5 py-2.5 pl-4 text-left active:opacity-60" aria-label={`Editar ${i.name}`} onClick={() => onEdit(i)}>{body}</button>
                    : <div className="flex min-w-0 flex-1 items-center gap-3.5 py-2.5 pl-4">{body}</div>}
                  {onEdit && (
                    <button className="icon-btn" aria-pressed={i.in_cart} aria-label={i.in_cart ? `Tirar ${i.name} do carrinho` : `Pôr ${i.name} no carrinho`}
                      onClick={() => updateRow('items', i.id, { in_cart: !i.in_cart })}>
                      <span className={`grid size-8 place-items-center rounded-full ${i.in_cart ? 'bg-fill text-on-fill' : 'bg-sunken text-accent'}`}>{i.in_cart ? <Check size={19} strokeWidth={2.6} /> : <Plus size={20} strokeWidth={2.3} />}</span>
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      ) : s.dataReady && <Empty>Arroz, café, papel higiênico: monte a lista do que não pode faltar em casa.</Empty>}
    </Page>
  )
}

export const essentials = (items: Item[]) => items.filter((i) => i.list === 'essential').sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))

export function CartDialog({ s, items, today, onClose }: { s: State; items: Item[]; today: string; onClose: () => void }) {
  const cart = essentials(items).filter((i) => i.in_cart)
  const done = useRef(false)
  const finish = async () => {
    if (done.current) return
    done.current = true
    await finishCart(cart.map((i) => i.id), today)
    notify(`Compra finalizada: ${count(cart.length)}`)
    onClose()
  }
  return (
    <Dialog title="Carrinho" onClose={onClose}>
      {cart.length ? (
        <ul className="card mt-2 overflow-hidden">
          {cart.map((i) => (
            <li key={i.id} className="flex items-center gap-3 border-b border-line py-2 pr-2 pl-4 last:border-0">
              <Thumb s={s} item={i} size="size-11" />
              <span className="min-w-0 flex-1 break-words">{i.name}</span>
              <button className="icon-btn text-danger" aria-label={`Tirar ${i.name} do carrinho`} onClick={() => updateRow('items', i.id, { in_cart: false })}>
                <span className="grid size-7 place-items-center rounded-full bg-sunken"><Minus size={18} strokeWidth={2.5} /></span>
              </button>
            </li>
          ))}
        </ul>
      ) : <Empty>O carrinho está vazio.</Empty>}
      <p className="px-1 pt-4 pb-3 text-[15px] text-muted">Tire o que não encontrou. Ao finalizar, os itens acima ficam com a data de hoje como última compra.</p>
      <button className="btn btn-primary h-14 w-full" disabled={!cart.length} onClick={finish}>Finalizar compra</button>
    </Dialog>
  )
}

export function ItemForm({ s, list, item, today, onClose }: { s: State; list: ListKind; item?: Item; today: string; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '')
  const [photo, setPhoto] = useState<PhotoValue>(item?.photo_id ? { id: item.photo_id } : null)
  const [last, setLast] = useState(item?.last_bought_on ?? '')
  const [errors, setErrors] = useState<{ name?: string; date?: string; save?: string }>({})
  const [deleting, setDeleting] = useState(false)
  const saving = useRef(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const found = {
      name: name.trim() ? undefined : 'Escreva o nome do item.',
      date: last && (last > today || last < '2000-01-01') ? 'Escolha uma data até hoje.' : undefined,
    }
    setErrors(found)
    if (found.name || found.date || saving.current) return
    saving.current = true
    try {
      const input = { name: name.trim(), photo_id: await savePhoto(photo), ...(list === 'essential' ? { last_bought_on: last || null } : {}) }
      if (item) await updateRow('items', item.id, changes(item, input))
      else await addRow('items', { ...input, list, added_on: today })
      notify(item ? 'Item atualizado' : `Adicionado em ${LIST_NAMES[list]}`)
      onClose()
    } catch { saving.current = false; setErrors({ save: 'Não foi possível salvar neste aparelho. Verifique o espaço livre e tente de novo.' }) }
  }
  return (
    <Dialog title={item ? 'Editar item' : list === 'wish' ? 'Novo desejo' : 'Novo item essencial'} onClose={onClose} full>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-5 pt-3">
        <PhotoField value={photo} src={photo && 'id' in photo ? s.photos.get(photo.id) : undefined} onChange={setPhoto} />
        <Labeled label="Nome" error={errors.name}>
          <input data-autofocus className="field" value={name} maxLength={80} autoComplete="off" placeholder={list === 'wish' ? 'Ex.: Air fryer' : 'Ex.: Café'} onChange={(e) => setName(e.target.value)} />
        </Labeled>
        {list === 'wish'
          ? <p className="flex justify-between rounded-xl bg-surface px-4 py-3"><span>Na wishlist desde</span><span className="text-muted tabular-nums">{formatDate(item?.added_on ?? today)}</span></p>
          : <Labeled label="Última compra" hint="opcional" error={errors.date}><input type="date" className="field" value={last} min="2000-01-01" max={today} onChange={(e) => setLast(e.target.value)} /></Labeled>}
        <ErrorText>{errors.save}</ErrorText>
        <button className="btn btn-primary h-14">{item ? 'Salvar alterações' : 'Adicionar'}</button>
        {item && <button type="button" className="btn -mt-2 text-danger" onClick={() => setDeleting(true)}><Trash2 size={18} aria-hidden /> Excluir da lista</button>}
      </form>
      {deleting && item && <Confirm title={`Excluir ${item.name}?`} action="Excluir" onClose={() => setDeleting(false)}
        text={`Sai da lista ${LIST_NAMES[list]} para todos, junto com a foto.`}
        onConfirm={async () => { await removeRow('items', item.id); notify('Item excluído'); onClose() }} />}
    </Dialog>
  )
}

// Campos compartilhados pelos formulários de gasto, entrada, dívida e item.
import { Camera, ImageOff, Trash2 } from 'lucide-react'
import { useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { digitsToCents, formatAmount } from '../lib/logic.ts'
import { addPhoto } from '../lib/store.ts'
import { ErrorText } from './common.tsx'

export function AmountField({ label = 'Valor', cents, onChange, error, inputRef, onEnter }: {
  label?: string;   cents: number; onChange: (cents: number) => void; error?: string; inputRef?: Ref<HTMLInputElement>; onEnter?: () => void
}) {
  const id = useId()
  return (
    <div className="text-center">
      <label htmlFor={id} className="text-[15px] text-muted">{label}</label>
      <div className="relative mx-auto flex max-w-full items-baseline justify-center gap-1.5">
        <span className="text-2xl font-medium text-muted" aria-hidden>R$</span>
        <input id={id} ref={inputRef} data-autofocus inputMode="numeric" enterKeyHint="next" autoComplete="off"
          className={`money min-w-0 bg-transparent text-5xl font-bold tracking-tight outline-none! ${cents ? '' : 'text-muted/60'}`}
          style={{ width: `${formatAmount(cents).length * 0.62 + 0.3}em` }}
          value={formatAmount(cents)} aria-invalid={!!error} aria-describedby={`${id}-e`}
          onFocus={(e) => { const el = e.target; requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length)) }}
          onChange={(e) => onChange(digitsToCents(e.target.value))}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter?.() } }} />
      </div>
      <ErrorText id={`${id}-e`}>{error}</ErrorText>
    </div>
  )
}

/** Valor em um campo comum, com a mesma digitação pelos centavos. */
export const MoneyInput = ({ cents, onChange, placeholder }: { cents: number; onChange: (cents: number) => void; placeholder?: string }) => (
  <input className="field" inputMode="numeric" autoComplete="off" placeholder={placeholder} value={cents ? `R$ ${formatAmount(cents)}` : ''} onChange={(e) => onChange(digitsToCents(e.target.value))} />
)

export function Labeled({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label className="grid grid-cols-1 gap-1.5 text-[15px] font-medium"><span className="pl-1">{label}{hint && <span className="font-normal text-muted"> ({hint})</span>}</span>{children}</label>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: [T, string][]; onChange: (v: T) => void
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  )
}

/** Recorta no centro e reduz para um quadrado leve antes de guardar. */
async function shrink(file: File): Promise<string> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const side = Math.min(img.width, img.height)
  const size = Math.min(480, side)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff' // PNG transparente ficaria preto em JPEG
  ctx.fillRect(0, 0, size, size)
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size)
  img.close()
  for (const quality of [0.82, 0.6, 0.4]) {
    const data = canvas.toDataURL('image/jpeg', quality)
    if (data.length < 290_000) return data
  }
  throw new Error('Foto grande demais')
}

/** Foto escolhida (data URL nova), id já salvo, ou nenhuma. */
export type PhotoValue = { data: string } | { id: string } | null
export const savePhoto = async (v: PhotoValue) => (v && 'data' in v ? addPhoto(v.data) : (v?.id ?? null))

export function PhotoField({ value, src, onChange }: { value: PhotoValue; src?: string; onChange: (v: PhotoValue) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const shown = value && 'data' in value ? value.data : value ? src : undefined
  return (
    <div className="grid justify-items-center gap-1">
      <button type="button" onClick={() => input.current?.click()} aria-label={value ? 'Trocar foto' : 'Adicionar foto'}
        className="grid size-28 place-items-center overflow-hidden rounded-[1.75rem] bg-surface text-accent">
        {shown ? <img src={shown} alt="" className="size-full object-cover" />
          : value ? <ImageOff size={28} aria-hidden /> : <span className="grid justify-items-center gap-1.5 text-[13px] font-medium"><Camera size={28} strokeWidth={1.7} aria-hidden />Adicionar foto</span>}
      </button>
      {value && <button type="button" className="flex h-11 items-center gap-1.5 px-3 text-[15px] text-danger" onClick={() => onChange(null)}><Trash2 size={16} aria-hidden /> Tirar foto</button>}
      <input ref={input} type="file" accept="image/*" className="hidden" aria-label="Arquivo da foto" onChange={async (e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        setError('')
        try { onChange({ data: await shrink(file) }) } catch { setError('Não foi possível abrir essa imagem. Tente outra.') }
      }} />
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

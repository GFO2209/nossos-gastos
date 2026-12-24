// Fuso, estado, cidade e feriados que ajustam o vencimento das faturas.
import { X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { formatDate } from '../lib/logic.ts'
import { addHoliday, listHolidays, notify, removeHoliday, savePlace, type Group, type State } from '../lib/store.ts'
import { Dialog, ErrorText, useAction } from './common.tsx'
import { Labeled } from './fields.tsx'

const UFS: Record<string, string> = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás',
  MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco',
  PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina',
  SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
}
const ZONES: [string, string][] = [
  ['America/Fortaleza', 'Fortaleza (UTC−3)'], ['America/Sao_Paulo', 'Brasília e São Paulo (UTC−3)'], ['America/Manaus', 'Manaus (UTC−4)'],
  ['America/Cuiaba', 'Cuiabá (UTC−4)'], ['America/Rio_Branco', 'Rio Branco (UTC−5)'], ['America/Noronha', 'Fernando de Noronha (UTC−2)'],
]
export const placeText = (g: Group) => (g.uf ? [g.city, UFS[g.uf]].filter(Boolean).join(', ') : 'Informar estado e cidade')

export function PlaceDialog({ s, group, onClose }: { s: State; group: Group; onClose: () => void }) {
  const admin = group.role === 'admin'
  const [uf, setUf] = useState(group.uf ?? '')
  const [city, setCity] = useState(group.city ?? '')
  const [zone, setZone] = useState(group.timezone ?? ZONES[0][0])
  const [year, setYear] = useState(() => new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0))
  const [list, setList] = useState<{ day: string; name: string }[] | null>(null)
  const [name, setName] = useState('')
  const [date, setDate] = useState('')
  const [yearly, setYearly] = useState(true)
  const place = useAction()
  const local = useAction()

  useEffect(() => {
    let live = true
    listHolidays(group.id, year).then((r) => { if (live) setList(r.data ?? null) })
    return () => { live = false }
  }, [group.id, group.uf, group.city, s.holidays, year])

  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !date) return local.setError('Informe o nome e a data do feriado.')
    const [y, month, day] = date.split('-').map(Number)
    local.run(async () => {
      const err = await addHoliday(group.id, { name: name.trim(), month, day, year: yearly ? null : y })
      if (!err) { setName(''); setDate(''); notify('Feriado adicionado') }
      return err
    })
  }
  return (
    <Dialog title="Local e feriados" onClose={onClose} full>
      <p className="px-1 pt-1 pb-4 text-[15px] text-muted">Vencimento em fim de semana ou feriado passa para o próximo dia útil. Os feriados nacionais e estaduais já estão incluídos.</p>
      <form className="grid grid-cols-1 gap-4" onSubmit={(e) => { e.preventDefault(); place.run(async () => { const err = await savePlace(group.id, { uf: uf || null, city: city.trim(), timezone: zone }); if (!err) notify('Local salvo'); return err }) }}>
        <fieldset disabled={!admin} className="grid min-w-0 grid-cols-1 gap-4">
          <Labeled label="Estado">
            <select className="field" value={uf} onChange={(e) => setUf(e.target.value)}><option value="">Não informado</option>{Object.entries(UFS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </Labeled>
          <Labeled label="Cidade"><input className="field" value={city} maxLength={60} autoComplete="off" placeholder="Ex.: Fortaleza" onChange={(e) => setCity(e.target.value)} /></Labeled>
          <Labeled label="Fuso horário"><select className="field" value={zone} onChange={(e) => setZone(e.target.value)}>{ZONES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Labeled>
        </fieldset>
        <ErrorText>{place.error}</ErrorText>
        {admin ? <button className="btn btn-primary" disabled={place.busy}>Salvar local</button> : <p className="px-1 text-[15px] text-muted">Só o administrador do grupo muda o local.</p>}
      </form>

      <h3 className="px-1 pt-7 text-lg font-bold tracking-tight">Feriados da sua cidade</h3>
      <p className="px-1 pb-3 text-[15px] text-muted">Fortaleza e São Paulo (capital) já têm os seus. Para as outras cidades, confira na prefeitura e adicione aqui.</p>
      {s.holidays.length > 0 && (
        <ul className="card mb-3 overflow-hidden" aria-label="Feriados da cidade">
          {s.holidays.map((h) => (
            <li key={h.id} className="flex min-h-13 items-center gap-3 border-b border-line pr-1 pl-4 last:border-0">
              <span className="min-w-0 flex-1 break-words">{h.name}</span>
              <span className="text-muted tabular-nums">{String(h.day).padStart(2, '0')}/{String(h.month).padStart(2, '0')}{h.year ? `/${h.year}` : ''}</span>
              {group.role !== 'viewer' && <button className="icon-btn text-danger" aria-label={`Remover ${h.name}`} onClick={() => local.run(() => removeHoliday(h.id))}><X size={18} /></button>}
            </li>
          ))}
        </ul>
      )}
      {group.role !== 'viewer' && (
        <form className="grid grid-cols-1 gap-3" onSubmit={add}>
          <Labeled label="Nome do feriado"><input className="field" value={name} maxLength={60} autoComplete="off" placeholder="Ex.: Aniversário da cidade" onChange={(e) => setName(e.target.value)} /></Labeled>
          <Labeled label="Dia"><input type="date" className="field" value={date} min="2000-01-01" max="2100-12-31" onChange={(e) => setDate(e.target.value)} /></Labeled>
          <label className="flex min-h-11 items-center gap-3 px-1"><input type="checkbox" className="size-5 accent-(--fill)" checked={yearly} onChange={(e) => setYearly(e.target.checked)} /> Repete todo ano nesta data</label>
          <ErrorText>{local.error}</ErrorText>
          <button className="btn btn-soft" disabled={local.busy}>Adicionar feriado</button>
        </form>
      )}

      <div className="flex items-center justify-between pt-7 pb-2">
        <h3 className="px-1 text-lg font-bold tracking-tight">Feriados considerados</h3>
        <select aria-label="Ano" className="h-11 rounded-xl bg-surface px-3 text-base" value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {[-1, 0, 1, 2].map((n) => new Date().getFullYear() + n).map((y) => <option key={y}>{y}</option>)}
        </select>
      </div>
      {list ? (
        <ul className="card overflow-hidden" aria-label="Feriados considerados">
          {list.map((h) => <li key={h.day} className="flex justify-between gap-3 border-b border-line px-4 py-2.5 last:border-0"><span className="min-w-0 break-words">{h.name}</span><span className="text-muted tabular-nums">{formatDate(h.day)}</span></li>)}
        </ul>
      ) : <p className="px-1 text-muted">Conecte-se à internet para ver a lista.</p>}
    </Dialog>
  )
}

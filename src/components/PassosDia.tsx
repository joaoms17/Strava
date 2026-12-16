import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { emitDataChanged } from '../lib/events'
import { useToast } from '../lib/toast'
import { BusyButton } from '../lib/busy'
import { fmtInt } from '../lib/format'
import { parseTreadmillKm, treadmillSteps, type DaySteps } from '../../api/_lib/rules/passos'
import Icon from './ui/Icon'

const fmtKm = (km: number) => `${String(Math.round(km * 100) / 100).replace('.', ',')} km`

// Hoje › Passos: os do relógio mais os da passadeira da secretária. Toca para
// juntar os km da passadeira (o relógio quase não os conta, com o braço no
// teclado): a app estima os passos pela altura e soma-os ao dia. Os km
// acumulam (3 + 2 = 5 km); «Tirar» volta a 0. Não mexe nas calorias.
export default function PassosDia({
  date,
  isToday,
  steps,
  heightCm,
}: {
  date: string
  isToday: boolean
  steps: DaySteps | null
  heightCm: number | null
}) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const km = parseTreadmillKm(text)
  const current = steps?.treadmillKm ?? 0

  async function save(totalKm: number | null) {
    const { data: auth } = await supabase.auth.getUser()
    const { error } = await supabase
      .from('health_daily')
      .upsert({ user_id: auth.user?.id, date, treadmill_km: totalKm }, { onConflict: 'user_id,date' })
    if (error) {
      toast(
        /treadmill_km|column/i.test(error.message)
          ? 'Falta correr a migração 20261213000000_passadeira.sql no Supabase.'
          : 'Não consegui guardar. Tenta outra vez.',
      )
      return
    }
    setText('')
    setOpen(false)
    emitDataChanged()
    toast(totalKm ? `Passadeira: ${fmtKm(totalKm)} ≈ ${fmtInt(treadmillSteps(totalKm, heightCm))} passos.` : 'Passadeira tirada.')
  }

  const sub = [
    isToday ? 'até agora' : null,
    steps?.treadmill ? `${fmtInt(steps.treadmill)} da passadeira` : null,
    steps?.avg != null ? `média ${fmtInt(steps.avg)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="w-full">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 text-left"
      >
        <span className="w-12 shrink-0 font-display text-[0.9375rem] font-semibold tracking-[0.04em] text-dim uppercase">Dia</span>
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-surface2 text-dim">
          <Icon name="walk" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[1rem] font-semibold">Passos</span>
          <span className="block truncate text-[0.875rem] text-dim">{!steps ? 'toca para juntar a passadeira' : sub || 'do relógio'}</span>
        </span>
        <span className="num shrink-0 text-[1.375rem]">{steps ? fmtInt(steps.steps) : '＋'}</span>
      </button>
      {open && (
        <div className="mx-2 mt-1 space-y-2 rounded-2xl border border-line bg-surface p-3">
          <p className="text-[0.9375rem] font-semibold">Passadeira</p>
          <p className="text-[0.875rem] text-dim">
            Escreve os km que o visor da passadeira mostra. Os passos estimados somam-se ao dia; não contam nas calorias.
            {current > 0 && <> Já tens {fmtKm(current)} hoje; os km novos somam-se.</>}
          </p>
          <div className="flex items-center gap-2">
            <input
              inputMode="decimal"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="km (ex.: 3,5)"
              aria-label="Quilómetros na passadeira"
              className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-bg px-3 text-[1rem] focus:border-eat focus:outline-none"
            />
            <BusyButton
              busy="A guardar…"
              disabled={km == null}
              onClick={() => save(Math.min(40, Math.round((current + (km ?? 0)) * 100) / 100))}
              className="h-12 shrink-0 rounded-xl bg-cta px-4 font-semibold text-on-cta disabled:opacity-40"
            >
              Juntar
            </BusyButton>
          </div>
          {km != null && <p className="text-[0.875rem] text-dim tabular-nums">≈ {fmtInt(treadmillSteps(km, heightCm))} passos</p>}
          {current > 0 && (
            <BusyButton busy="A tirar…" onClick={() => save(null)} className="min-h-11 text-[0.875rem] text-dim">
              Tirar a passadeira deste dia ({fmtKm(current)})
            </BusyButton>
          )}
        </div>
      )}
    </div>
  )
}

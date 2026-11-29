import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useSheet } from '../../lib/sheet'
import { useToast } from '../../lib/toast'
import { BusyButton } from '../../lib/busy'
import { emitDataChanged } from '../../lib/events'
import { OTHER_SPORTS, SPORT_LABEL, isOtherSport, workoutKcal, type OtherSport } from '../../../api/_lib/rules/targets'
import type { Favorite, FavoriteWorkout } from '../../lib/types'
import BottomSheet from '../ui/BottomSheet'
import { useWattsChoices } from '../../lib/use-watts'
import { chip } from '../ui/Chips'

type Kind = 'bike' | 'strength' | OtherSport

const KINDS: [Kind, string][] = [
  ['strength', 'Ginásio'],
  ['bike', 'Bicicleta'],
  ...OTHER_SPORTS.map((s): [Kind, string] => [s, SPORT_LABEL[s]]),
]
const DURATIONS = [30, 45, 60, 75, 90]

// Os teus treinos (4 ou 5, por exemplo): nome, tipo e duração; no ginásio
// são os teus splits («Costas + Bíceps», «Pernas»). Ficam em favorites (kind
// 'workout'): registam-se com um toque e dão nome aos treinos do relógio.
export default function TemplateSheet() {
  const sheet = useSheet()
  const toast = useToast()
  const id = sheet.params.get('id')
  const [loaded, setLoaded] = useState(!id)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Kind>('strength')
  const [minutes, setMinutes] = useState(45)
  const [watts, setWatts] = useState<number | null>(null)
  // As tuas potências (Definições) ou as das últimas sessões; nunca fixas (T15).
  const wattsOptions = useWattsChoices()

  useEffect(() => {
    if (!id) return
    void supabase
      .from('favorites')
      .select('*')
      .eq('id', id)
      .maybeSingle()
      .then(({ data }) => {
        const fav = data as Favorite | null
        const w = fav?.workout
        if (fav && w) {
          setName(fav.name)
          setKind(w.type === 'other' ? (isOtherSport(w.sport) ? w.sport : 'outro') : w.type)
          setMinutes(w.minutes)
          setWatts(w.watts ?? null)
        }
        setLoaded(true)
      })
  }, [id])

  const type: FavoriteWorkout['type'] = kind === 'bike' || kind === 'strength' ? kind : 'other'
  const canSave = name.trim().length > 0 && minutes > 0

  async function save() {
    if (!canSave) return
    const workout: FavoriteWorkout = {
      type,
      minutes,
      watts: type === 'bike' ? watts : null,
      sport: type === 'other' ? (kind as OtherSport) : null,
    }
    const kcal = workoutKcal({ type, minutes, watts: workout.watts ?? null, deviceCalories: null })
    const row = { name: name.trim(), workout, kcal }
    let error
    if (id) {
      ;({ error } = await supabase
        .from('favorites')
        .update({ ...row, updated_at: new Date().toISOString() })
        .eq('id', id))
    } else {
      const { data: auth } = await supabase.auth.getUser()
      ;({ error } = await supabase.from('favorites').insert({ ...row, kind: 'workout', user_id: auth.user?.id }))
    }
    if (error) {
      toast(error.code === '23505' ? 'Já tens um treino com esse nome.' : 'Não consegui guardar.')
      return
    }
    emitDataChanged()
    toast(`«${row.name}» guardado.`)
    sheet.close()
  }

  async function remove() {
    if (!id) return
    const { error } = await supabase.from('favorites').update({ archived: true }).eq('id', id)
    if (error) {
      toast('Não consegui apagar.')
      return
    }
    emitDataChanged()
    toast(`«${name}» apagado.`, [
      {
        label: 'Anular',
        run: async () => {
          await supabase.from('favorites').update({ archived: false }).eq('id', id)
          emitDataChanged()
        },
      },
    ])
    sheet.close()
  }

  const field =
    'h-11 w-full rounded-xl border border-line bg-bg px-3 text-[1rem] tabular-nums placeholder:text-dim focus:border-eat focus:outline-none'
  return (
    <BottomSheet
      title={id ? 'Editar treino' : 'Novo treino'}
      onClose={sheet.close}
      footer={
        <BusyButton
          busy="A guardar…"
          disabled={!canSave || !loaded}
          onClick={save}
          className="min-h-14 w-full rounded-2xl bg-cta font-display text-[1.1875rem] font-bold tracking-[0.06em] text-on-cta uppercase disabled:opacity-40"
        >
          Guardar treino
        </BusyButton>
      }
    >
      {!loaded ? (
        <p className="py-8 text-center text-[0.9375rem] text-dim">A carregar…</p>
      ) : (
        <div className="space-y-5 pb-2">
          <label className="block space-y-1">
            <span className="label">Nome</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ex.: Costas + Bíceps, Corrida longa, Padel"
              maxLength={60}
              className={field}
            />
          </label>

          <div className="space-y-2">
            <p className="label">Tipo</p>
            <div className="flex flex-wrap gap-2">
              {KINDS.map(([k, label]) => (
                <button key={k} onClick={() => setKind(k)} className={chip(kind === k, 'cta')}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="label">Duração habitual</p>
            <div className="flex flex-wrap items-center gap-2">
              {DURATIONS.map((m) => (
                <button key={m} onClick={() => setMinutes(m)} className={chip(minutes === m, 'cta')}>
                  {m} min
                </button>
              ))}
              {/* Outra duração: com o aspeto de escolhida quando não é nenhuma das de cima. */}
              <label className="flex items-center gap-1.5 text-[0.9375rem] text-dim">
                <input
                  inputMode="numeric"
                  aria-label="Outra duração em minutos"
                  value={DURATIONS.includes(minutes) ? '' : String(minutes)}
                  placeholder="outra"
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value.replace(/\D/g, ''), 10)
                    if (Number.isFinite(n) && n > 0) setMinutes(Math.min(n, 600))
                  }}
                  className={`h-11 w-20 rounded-full border px-3 text-[0.9375rem] tabular-nums placeholder:text-dim ${
                    DURATIONS.includes(minutes) ? 'border-line bg-transparent text-ink' : 'border-cta bg-cta text-on-cta'
                  }`}
                />
                min
              </label>
            </div>
          </div>

          {type === 'bike' && (
            <div className="space-y-2">
              <p className="label">Potência</p>
              <div className="flex flex-wrap gap-2">
                {wattsOptions.map((w) => (
                  <button key={w} onClick={() => setWatts(watts === w ? null : w)} className={chip(watts === w, 'cta')}>
                    {w} W
                  </button>
                ))}
                <label className="flex items-center gap-1.5 text-[0.9375rem] text-dim">
                  <input
                    inputMode="numeric"
                    aria-label="Outra potência em watts"
                    value={watts != null && !wattsOptions.includes(watts) ? String(watts) : ''}
                    placeholder="outra"
                    onChange={(e) => {
                      const n = Number.parseInt(e.target.value.replace(/\D/g, '').slice(0, 3), 10)
                      setWatts(Number.isFinite(n) && n > 0 ? n : null)
                    }}
                    className={`h-11 w-20 rounded-full border px-3 text-[0.9375rem] tabular-nums placeholder:text-dim ${
                      watts != null && !wattsOptions.includes(watts) ? 'border-cta bg-cta text-on-cta' : 'border-line bg-transparent text-ink'
                    }`}
                  />
                  W
                </label>
              </div>
            </div>
          )}

          {id && (
            <BusyButton busy="A apagar…" onClick={remove} className="min-h-11 w-full text-[0.9375rem] text-pain">
              Apagar este treino
            </BusyButton>
          )}
        </div>
      )}
    </BottomSheet>
  )
}

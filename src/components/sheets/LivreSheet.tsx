import { useState } from 'react'
import BottomSheet from '../ui/BottomSheet'
import WhenPicker from '../ui/WhenPicker'
import { chip } from '../ui/Chips'
import { postApi } from '../../lib/api'
import { useSheet } from '../../lib/sheet'
import { useToast } from '../../lib/toast'
import { BusyButton } from '../../lib/busy'
import { useClientId } from '../../lib/client-id'
import { useReadyProfile } from '../../lib/profile'
import { emitDataChanged } from '../../lib/events'
import { nutritionalDay } from '../../lib/day'
import { fmtKcal } from '../../lib/format'
import { needsSlot, whenFromParams, type When } from '../../lib/when'
import { FREE_MEAL_NAME, FREE_MEAL_PRESETS, freeMealItem, parseFreeKcal } from '../../../api/_lib/rules/livre'
import { SLOT_TIME, loggedAtFor, slotOf } from '../../../api/_lib/rules/momentos'
import type { Meal } from '../../lib/types'

// Refeição livre: um jantar fora, uma festa. Não se anota o que se comeu,
// só as kcal que se reservaram (500 / 750 / 1000 ou outro valor). Os macros
// são estimados (rules/livre.ts).
export default function LivreSheet() {
  const profile = useReadyProfile()
  const sheet = useSheet()
  const toast = useToast()
  const clientIdFor = useClientId()
  const [now] = useState(() => new Date())
  const today = nutritionalDay(now, profile.nutrition_day_cutoff_hour)
  const [when, setWhen] = useState<When>(() => whenFromParams(sheet.params, today))
  const [askSlot, setAskSlot] = useState(false)
  const [preset, setPreset] = useState<number | null>(null)
  const [typed, setTyped] = useState('')
  const kcal = preset ?? parseFreeKcal(typed)

  async function save() {
    if (kcal == null) return
    if (needsSlot(when)) {
      setAskSlot(true)
      toast('Escolhe primeiro a refeição (almoço, jantar…).')
      return
    }
    const slot = when.slot && when.slot !== 'agora' ? when.slot : null
    const loggedAt =
      when.date === today && !slot
        ? new Date()
        : loggedAtFor(when.date, SLOT_TIME[slot ?? slotOf(now)], profile.nutrition_day_cutoff_hour, now)
    const items = [freeMealItem(kcal)]
    try {
      const { meal } = await postApi<{ meal: Meal }>('/api/meal/save', {
        client_id: clientIdFor({ kcal, date: when.date, slot }),
        input_type: 'manual',
        raw_text: FREE_MEAL_NAME,
        photo_path: null,
        items,
        is_estimate: true,
        logged_at: loggedAt.toISOString(),
        ...(slot ? { slot } : {}),
      })
      emitDataChanged()
      sheet.close()
      toast(`Refeição livre: ${fmtKcal(kcal)} kcal`, [
        {
          label: 'Anular',
          run: async () => {
            await postApi('/api/meal/delete', { meal_id: meal.id })
            emitDataChanged()
          },
        },
      ])
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não consegui guardar.')
    }
  }

  return (
    <BottomSheet
      title="Refeição livre"
      onClose={sheet.close}
      footer={
        <BusyButton
          busy="A guardar…"
          disabled={kcal == null}
          onClick={save}
          className="min-h-14 w-full rounded-2xl bg-eat text-[1.0625rem] font-semibold text-bg disabled:opacity-40"
        >
          {kcal == null ? 'Guardar' : `Guardar ${fmtKcal(kcal)} kcal`}
        </BusyButton>
      }
    >
      <div className="space-y-4 pb-2">
        <WhenPicker
          today={today}
          value={when}
          onChange={(next) => {
            setWhen(next)
            setAskSlot(false)
          }}
          highlight={askSlot}
        />
        <div className="space-y-2">
          <p className="label">Kcal que reservaste</p>
          <div className="flex flex-wrap gap-2">
            {FREE_MEAL_PRESETS.map((value) => (
              <button
                key={value}
                onClick={() => {
                  setPreset(preset === value ? null : value)
                  setTyped('')
                }}
                aria-pressed={preset === value}
                className={`${chip(preset === value)} tabular-nums`}
              >
                {fmtKcal(value)}
              </button>
            ))}
          </div>
          <input
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value)
              setPreset(null)
            }}
            inputMode="numeric"
            enterKeyHint="done"
            placeholder="Outro valor, ex.: 850"
            aria-label="Outro valor em kcal"
            className="h-12 w-full rounded-xl border border-line bg-bg px-3 text-[1.0625rem] tabular-nums placeholder:text-dim focus:border-eat focus:outline-none"
          />
        </div>
        <p className="text-[0.8125rem] text-dim">
          Não precisas de anotar o que comeste. Conta só para as kcal do dia; a proteína, os hidratos e a gordura são
          estimados.
        </p>
      </div>
    </BottomSheet>
  )
}

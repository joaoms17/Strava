import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { postApi } from '../../lib/api'
import { useSheet } from '../../lib/sheet'
import { useToast } from '../../lib/toast'
import { BusyButton, Spinner } from '../../lib/busy'
import { useReadyProfile } from '../../lib/profile'
import { nutritionalDay } from '../../lib/day'
import { fmtDayShort } from '../../lib/format'
import { sameDaySession, saveWorkout } from '../../lib/workout-actions'
import { lisbonInstant } from '../../../api/_lib/rules/momentos'
import { splitMinutes, type SplitPlace, type Suggestion } from '../../../api/_lib/rules/splits'
import type { Favorite, Workout } from '../../lib/types'
import BottomSheet from '../ui/BottomSheet'
import { chip } from '../ui/Chips'
import SameSession from '../SameSession'

const PLACES: { value: SplitPlace; label: string }[] = [
  { value: 'casa', label: 'Casa' },
  { value: 'ginasio', label: 'Ginásio' },
]

// «Treino de <split>»: escolhes onde treinas (casa ou ginásio) e a IA sugere
// um treino para ler — os exercícios, as séries, as repetições e uma nota de
// técnica, com o aquecimento. Não se preenche nada: «Feito» regista o treino
// (o teu treino, com os minutos dele). «Outra sugestão» pede outra.
export default function SplitSheet() {
  const sheet = useSheet()
  const toast = useToast()
  const profile = useReadyProfile()
  const favId = sheet.params.get('fav')
  const date = sheet.params.get('data')
  const today = nutritionalDay(new Date(), profile.nutrition_day_cutoff_hour)
  const [favorite, setFavorite] = useState<Favorite | null | undefined>(undefined)
  const [place, setPlace] = useState<SplitPlace | null>(null)
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Um ginásio já registado nesse dia (o do relógio): é o mesmo?
  const [match, setMatch] = useState<Workout | null>(null)
  // Só conta a resposta do último pedido (trocar de sítio a meio).
  const request = useRef(0)

  useEffect(() => {
    if (!favId) return
    void supabase
      .from('favorites')
      .select('*')
      .eq('id', favId)
      .maybeSingle()
      .then(({ data }) => setFavorite((data ?? null) as Favorite | null))
  }, [favId])

  async function suggest(where: SplitPlace) {
    if (!favorite) return
    const n = ++request.current
    setPlace(where)
    setLoading(true)
    setError(null)
    try {
      const { suggestion: next } = await postApi<{ suggestion: Suggestion }>('/api/workout/suggest', {
        favorite_id: favorite.id,
        place: where,
      })
      if (n === request.current) setSuggestion(next)
    } catch (err) {
      if (n === request.current) setError(err instanceof Error ? err.message : 'Não consegui pedir a sugestão. Tenta outra vez.')
    } finally {
      if (n === request.current) setLoading(false)
    }
  }

  if (favorite === undefined && favId) {
    return (
      <BottomSheet onClose={sheet.close}>
        <p className="py-8 text-center text-[0.9375rem] text-dim">A carregar…</p>
      </BottomSheet>
    )
  }
  if (!favorite?.workout) {
    return (
      <BottomSheet title="Treino" onClose={sheet.close}>
        <p className="py-6 text-center text-[0.9375rem] text-dim">Este treino já não existe.</p>
      </BottomSheet>
    )
  }

  const minutes = splitMinutes(favorite)

  // Sem decisão, vê primeiro se já há um ginásio nesse dia (o do relógio).
  async function save(decision?: 'merge' | 'new') {
    const day = date ?? today
    if (!decision) {
      const found = await sameDaySession({ type: 'strength', date: day, minutes, started_at: null, anyFromWatch: true })
      if (found) {
        setMatch(found)
        return
      }
    }
    // Num dia passado, a hora habitual do fim da tarde (suposta).
    const startedAt = day !== today ? lisbonInstant(day, '18:00').toISOString() : null
    const saved = await saveWorkout(
      {
        type: 'strength',
        minutes,
        favorite_id: favorite!.id,
        started_at: startedAt,
        started_at_estimated: startedAt != null,
        merge_into: decision === 'merge' ? match?.id : null,
        not_duplicate: decision === 'new',
      },
      toast,
    )
    if (saved) sheet.close()
  }

  return (
    <BottomSheet
      title={`Treino de ${favorite.name}`}
      onClose={sheet.close}
      footer={
        match ? (
          <SameSession workout={match} onMerge={() => save('merge')} onNew={() => save('new')} />
        ) : (
          <BusyButton
            busy="A guardar…"
            onClick={() => save()}
            className="min-h-14 w-full rounded-2xl bg-cta font-display text-[1.1875rem] font-bold tracking-[0.06em] text-on-cta uppercase disabled:opacity-40"
          >
            Feito
          </BusyButton>
        )
      }
    >
      <div className="space-y-4 pb-2">
        <p className="text-[0.9375rem] text-dim">
          Ginásio · {minutes} min{date && date !== today ? ` · em ${fmtDayShort(date)}` : ''}
        </p>
        <div className="space-y-2">
          <p className="label">Onde vais treinar?</p>
          <div className="flex flex-wrap gap-2">
            {PLACES.map((p) => (
              <button
                key={p.value}
                onClick={() => void suggest(p.value)}
                className={chip(place === p.value, 'cta')}
                aria-pressed={place === p.value}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <p className="flex items-center gap-2 py-4 text-[0.9375rem] text-dim">
            <Spinner /> A preparar o treino…
          </p>
        ) : error ? (
          <p className="text-[0.9375rem] text-pain">{error}</p>
        ) : (
          suggestion && (
            <div className="space-y-3">
              {suggestion.aquecimento && (
                <p className="rounded-2xl bg-surface2 p-3 text-[0.9375rem]">
                  <span className="font-semibold">Aquecimento:</span> {suggestion.aquecimento}
                </p>
              )}
              <ol className="space-y-2">
                {suggestion.exercicios.map((e, i) => (
                  <li key={`${e.nome}-${i}`} className="rounded-2xl border border-line bg-surface p-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 text-[1.0625rem] font-semibold">
                        {i + 1}. {e.nome}
                      </span>
                      <span className="num shrink-0 text-[1.0625rem] tabular-nums">
                        {e.series} × {e.reps}
                      </span>
                    </div>
                    {e.nota && <p className="mt-1 text-[0.875rem] text-dim">{e.nota}</p>}
                  </li>
                ))}
              </ol>
            </div>
          )
        )}
        {place && !loading && (
          <button
            onClick={() => void suggest(place)}
            className="min-h-12 w-full rounded-xl border border-line text-[0.9375rem]"
          >
            Outra sugestão
          </button>
        )}
      </div>
    </BottomSheet>
  )
}

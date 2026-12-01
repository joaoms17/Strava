// Os splits do ginásio (Costas + Bíceps, Peito + Tríceps, Pernas, Ombro…)
// são os teus treinos de força: favoritos de treino com workout.type
// 'strength'. Aqui ficam as contas puras: quais são, qual fazer hoje (o feito
// há mais tempo) e o «Qual foi?» dos treinos que chegaram sozinhos.
// Só importa outras rules: o telemóvel usa este ficheiro diretamente.

import { fold } from './comum.js'
import { isOtherSport, type OtherSport } from './targets.js'
import { shiftDate } from './nutritional-day.js'
import { daysBetween } from './graficos.js'

export interface SplitFavorite {
  id: string
  name: string
  kind: string
  archived?: boolean | null
  workout?: { type?: string | null; minutes?: number | null } | null
}

// Os teus splits: os favoritos de treino de força que não estão arquivados,
// pela ordem em que vêm (a da lista dos teus treinos).
export function strengthFavorites<T extends SplitFavorite>(favorites: readonly T[]): T[] {
  return favorites.filter((f) => f.kind === 'workout' && f.workout?.type === 'strength' && !f.archived)
}

export interface SplitWorkout {
  date: string
  favorite_id?: string | null
  name?: string | null
  deleted_at?: string | null
}

// «Hoje: <split>»: o split feito há mais tempo — pelo treino ligado a ele
// (favorite_id) ou, sem ligação, pelo mesmo nome (sem acentos nem
// maiúsculas). `days` é há quantos dias foi (null: nunca). Empatados, ganha o
// primeiro da lista. Só faz sentido com 2 ou mais splits.
export function nextSplit<T extends SplitFavorite>(
  splits: readonly T[],
  workouts: readonly SplitWorkout[],
  today: string,
): { split: T; days: number | null } | null {
  if (splits.length < 2) return null
  const last = new Map<string, string>()
  for (const split of splits) {
    const key = fold(split.name)
    for (const w of workouts) {
      if (w.deleted_at || w.date > today) continue
      const mine = w.favorite_id ? w.favorite_id === split.id : !!w.name && fold(w.name) === key
      if (mine && (last.get(split.id) ?? '') < w.date) last.set(split.id, w.date)
    }
  }
  let best: { split: T; days: number | null } | null = null
  for (const split of splits) {
    const date = last.get(split.id)
    const days = date ? daysBetween(date, today) : null
    if (!best) best = { split, days }
    else if (best.days != null && (days == null || days > best.days)) best = { split, days }
  }
  return best
}

// ---------------------------------------------------------------------------
// «Treino de <split>»: o que vai para a IA (o split, o sítio, o material de
// casa, os cuidados e os treinos recentes, para variar) e a sugestão limpa
// que volta (POST /api/workout/suggest).

export const SUGGEST_RECENT_DAYS = 14
export const DEFAULT_SPLIT_MINUTES = 60

export type SplitPlace = 'casa' | 'ginasio'

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const TYPE_NAME: Record<string, string> = { bike: 'Bicicleta', strength: 'Ginásio', other: 'Outro' }

// Os minutos do teu treino (os do favorito; sem eles, 60).
export function splitMinutes(split: { workout?: { minutes?: number | null } | null }): number {
  const m = Number(split.workout?.minutes)
  return Number.isFinite(m) && m >= 1 && m <= 600 ? Math.round(m) : DEFAULT_SPLIT_MINUTES
}

export function suggestContext(input: {
  favorite: { name: string; workout?: { minutes?: number | null } | null }
  place: SplitPlace
  goals: unknown
  recent: readonly { date: string; name?: string | null; type?: string | null }[]
}) {
  const goals = (input.goals && typeof input.goals === 'object' ? input.goals : {}) as Record<string, unknown>
  return {
    split: input.favorite.name,
    sitio: input.place,
    minutos: splitMinutes(input.favorite),
    material_casa: text(goals.material_casa),
    cuidados: text(goals.treino_cuidados),
    recentes: input.recent.map((w) => ({ data: w.date, nome: text(w.name) ?? TYPE_NAME[w.type ?? ''] ?? 'Treino' })),
  }
}

export interface SuggestedExercise {
  nome: string
  series: number
  reps: string
  nota: string
}

export interface Suggestion {
  aquecimento: string
  exercicios: SuggestedExercise[]
}

// Sem nomes vazios, séries entre 1 e 10 e no máximo 6 exercícios.
export function cleanSuggestion(raw: {
  aquecimento?: unknown
  exercicios?: readonly { nome?: unknown; series?: unknown; reps?: unknown; nota?: unknown }[]
}): Suggestion {
  const exercicios = (raw.exercicios ?? [])
    .map((e) => {
      const nome = text(e.nome)
      if (!nome) return null
      const n = Math.round(Number(e.series))
      return { nome, series: Number.isFinite(n) ? Math.min(10, Math.max(1, n)) : 3, reps: text(e.reps) ?? '', nota: text(e.nota) ?? '' }
    })
    .filter((e): e is SuggestedExercise => !!e)
    .slice(0, 6)
  return { aquecimento: text(raw.aquecimento) ?? '', exercicios }
}

// ---------------------------------------------------------------------------
// «Qual foi?» (decisão 306): um ginásio (ou outro treino) que chegou sozinho
// — o relógio pelo intervals.icu, o Strava, um print — sem ser um dos teus
// treinos. Quem tem 2 ou mais splits responde num toque: um dos splits ·
// Bicicleta · Outro.

export interface QualFoiWorkout {
  id: string
  date: string
  type: 'bike' | 'strength' | 'other'
  source: string
  favorite_id?: string | null
  name?: string | null
  sport?: string | null
  deleted_at?: string | null
  raw?: { sport?: string; qual_foi?: boolean } | null
  started_at?: string | null
}

export const QUAL_FOI_DAYS = 7

const unknownSport = (sport: string | null | undefined) => !isOtherSport(sport) || sport === 'outro'

// Os que perguntam: dos últimos 7 dias (com hoje), automáticos (não os
// registados à mão), de ginásio ou de um desporto que o relógio não soube
// dizer («outro»; uma caminhada ou uma corrida já se sabe o que foi), sem um
// dos teus treinos e ainda sem resposta (`raw.qual_foi`). O mais recente
// primeiro.
export function askWhichWorkout<T extends QualFoiWorkout>(workouts: T[], today: string): T[] {
  const from = shiftDate(today, -(QUAL_FOI_DAYS - 1))
  return workouts
    .filter(
      (w) =>
        !w.deleted_at &&
        w.source !== 'manual' &&
        (w.type === 'strength' || (w.type === 'other' && unknownSport(w.sport ?? w.raw?.sport))) &&
        !w.favorite_id &&
        w.raw?.qual_foi !== true &&
        w.date >= from &&
        w.date <= today,
    )
    .sort((a, b) => b.date.localeCompare(a.date) || (b.started_at ?? '').localeCompare(a.started_at ?? ''))
}

export type QualFoiChoice = { kind: 'split'; favoriteId: string } | { kind: 'bike' } | { kind: 'outro'; sport: OtherSport }

// O pedido a /api/workout/update para cada resposta. Um split liga o treino
// ao teu treino (o nome passa a ser o dele) e faz dele um ginásio; Bicicleta
// e Outro mudam o tipo (as kcal recalculam-se no servidor, com as calorias do
// relógio guardadas). Todas ficam respondidas.
export function qualFoiPatch(w: QualFoiWorkout, choice: QualFoiChoice): Record<string, unknown> {
  switch (choice.kind) {
    case 'split':
      return { favorite_id: choice.favoriteId, qual_foi: true, ...(w.type !== 'strength' ? { type: 'strength' } : {}) }
    case 'bike':
      return { type: 'bike', qual_foi: true }
    case 'outro':
      return { type: 'other', sport: choice.sport, qual_foi: true }
  }
}

// Ligar um treino a um dos teus treinos (o chip «Treino» na ficha): o tipo
// passa a ser o desse treino (uma caminhada que afinal foi «Pernas» fica
// ginásio, e as kcal recalculam-se). Só quando o pedido não diz o tipo.
export function typeForFavorite(
  current: string,
  requested: string | undefined,
  favorite: { workout?: { type?: string | null } | null },
): 'bike' | 'strength' | 'other' | undefined {
  if (requested !== undefined) return undefined
  const t = favorite.workout?.type
  return (t === 'bike' || t === 'strength' || t === 'other') && t !== current ? t : undefined
}

// Anular: o treino volta ao que era (tipo, desporto, nome e sem resposta).
export function qualFoiUndo(previous: QualFoiWorkout): Record<string, unknown> {
  const sport = previous.sport ?? previous.raw?.sport ?? null
  return {
    favorite_id: previous.favorite_id ?? null,
    name: previous.name ?? null,
    type: previous.type,
    ...(previous.type === 'other' ? { sport: isOtherSport(sport) ? sport : 'outro' } : {}),
    qual_foi: false,
  }
}

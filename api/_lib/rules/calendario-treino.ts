// O calendário dos treinos (Treino › Semana e Mês): os dias em que treinaste
// força (ginásio ou casa), os de pernas à parte, e os outros treinos
// (bicicleta, caminhada…). Contas puras: o telemóvel usa este ficheiro.

import { fold } from './comum.js'
import { shiftDate } from './nutritional-day.js'
import { monthBounds } from './mes.js'
import { mondayOf } from './manutencao.js'

export type TrainKind = 'pernas' | 'forca' | 'outro'

export interface TrainWorkout {
  date: string
  type: string
  name?: string | null
  deleted_at?: string | null
}

export interface TrainCell {
  date: string
  day: number
  /** O treino do dia que mais conta (pernas > força > outro); null sem treino. */
  kind: TrainKind | null
  /** Os nomes dos treinos do dia, sem repetidos. */
  names: string[]
  when: 'passado' | 'hoje' | 'futuro'
}

// Pernas: pelo nome do treino («Pernas», «Fase 1 · Dia 2 · Inferiores», «Leg day»).
const LEG_WORDS = ['perna', 'inferior', 'leg', 'lower body', 'glute', 'gluteo', 'quadricep']

export function isLegWorkout(w: { type: string; name?: string | null }): boolean {
  if (w.type !== 'strength' || !w.name) return false
  const name = fold(w.name)
  return LEG_WORDS.some((word) => name.includes(word))
}

const RANK: Record<TrainKind, number> = { pernas: 3, forca: 2, outro: 1 }

function kindOf(w: TrainWorkout): TrainKind {
  if (w.type === 'strength') return isLegWorkout(w) ? 'pernas' : 'forca'
  return 'outro'
}

function byDay(workouts: readonly TrainWorkout[]): Map<string, { kind: TrainKind; names: string[] }> {
  const days = new Map<string, { kind: TrainKind; names: string[] }>()
  for (const w of workouts) {
    if (w.deleted_at) continue
    const kind = kindOf(w)
    const day = days.get(w.date) ?? { kind, names: [] }
    if (RANK[kind] > RANK[day.kind]) day.kind = kind
    const name = w.name?.trim()
    if (name && !day.names.includes(name)) day.names.push(name)
    days.set(w.date, day)
  }
  return days
}

function cell(date: string, today: string, day: { kind: TrainKind; names: string[] } | undefined): TrainCell {
  return {
    date,
    day: Number(date.slice(8, 10)),
    kind: date > today ? null : (day?.kind ?? null),
    names: date > today ? [] : (day?.names ?? []),
    when: date > today ? 'futuro' : date === today ? 'hoje' : 'passado',
  }
}

export interface TrainCount {
  /** Dias com força (ginásio ou casa), pernas incluídas. */
  forca: number
  pernas: number
  /** Dias só com outros treinos (bicicleta, caminhada…). */
  outro: number
}

function count(cells: readonly (TrainCell | null)[]): TrainCount {
  const c: TrainCount = { forca: 0, pernas: 0, outro: 0 }
  for (const x of cells) {
    if (!x?.kind) continue
    if (x.kind === 'outro') c.outro++
    else c.forca++
    if (x.kind === 'pernas') c.pernas++
  }
  return c
}

// A semana (segunda a domingo) de `monday`.
export function trainWeek(monday: string, workouts: readonly TrainWorkout[], today: string) {
  const days = byDay(workouts)
  const cells = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDate(monday, i)
    return cell(date, today, days.get(date))
  })
  return { cells, ...count(cells) }
}

// O mês, em semanas de segunda a domingo (null nas casas fora do mês).
// `bestWeek`: o maior número de dias de força numa semana do mês.
export function trainMonth(month: string, workouts: readonly TrainWorkout[], today: string) {
  const { first, last } = monthBounds(month)
  const days = byDay(workouts)
  const weeks: (TrainCell | null)[][] = []
  let bestWeek = 0
  for (let monday = mondayOf(first); monday <= last; monday = shiftDate(monday, 7)) {
    const week = Array.from({ length: 7 }, (_, i) => {
      const date = shiftDate(monday, i)
      return date < first || date > last ? null : cell(date, today, days.get(date))
    })
    weeks.push(week)
    // Conta a semana inteira, também os dias do mês ao lado.
    bestWeek = Math.max(bestWeek, trainWeek(monday, workouts, today).forca)
  }
  return { weeks, bestWeek, ...count(weeks.flat()) }
}

// Semanas seguidas, até esta, com pelo menos `goal` dias de força. A semana
// atual só conta quando já chegou ao objetivo (ainda pode chegar).
export function weeksOnGoal(workouts: readonly TrainWorkout[], today: string, goal: number): number {
  if (goal < 1) return 0
  let monday = mondayOf(today)
  let n = 0
  if (trainWeek(monday, workouts, today).forca >= goal) n++
  for (monday = shiftDate(monday, -7); ; monday = shiftDate(monday, -7)) {
    if (trainWeek(monday, workouts, today).forca < goal) return n
    n++
    if (n > 520) return n
  }
}

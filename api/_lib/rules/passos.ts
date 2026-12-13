// Passos no Hoje: os do dia (do relógio, pelo intervals.icu, ou do Atalho do
// iPhone), mais os da passadeira da secretária (o relógio quase não os conta:
// o braço está parado no teclado), e a média dos 30 dias antes, para
// comparar. Os da passadeira são uma estimativa pela distância e pela altura;
// não entram nas calorias (só nos passos). Sem supabase nem node.
import { shiftDate } from './nutritional-day.js'

export const STEPS_AVG_DAYS = 30
// Com menos dias registados, a média não diz nada.
export const STEPS_AVG_MIN_DAYS = 3
// O passo a andar devagar (3–4 km/h) é ~38 % da altura: com 1,83 m, ~0,70 m,
// ~1 430 passos por km. Sem altura, passo de 0,70 m.
export const STEP_LENGTH_FACTOR = 0.38
export const DEFAULT_STEP_M = 0.7
// Um dia de passadeira: até 40 km (um número a mais na mão não passa).
export const MAX_TREADMILL_KM = 40

type StepRow = { date: string; steps?: number | null; treadmill_km?: number | string | null }

export function stepLength(heightCm: number | null | undefined): number {
  const h = Number(heightCm)
  return Number.isFinite(h) && h >= 120 && h <= 230 ? (STEP_LENGTH_FACTOR * h) / 100 : DEFAULT_STEP_M
}

// Os passos estimados de uma distância na passadeira.
export function treadmillSteps(km: number | string | null | undefined, heightCm?: number | null): number {
  const d = Number(km)
  if (!Number.isFinite(d) || d <= 0) return 0
  return Math.round((d * 1000) / stepLength(heightCm))
}

// Os km da passadeira escritos à mão («3,5», «3.5 km»): número entre 0 e 40,
// com duas casas; null se não der.
export function parseTreadmillKm(text: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(?:km)?\s*$/i.exec(text)
  if (!m) return null
  const km = Math.round(Number(m[1]!.replace(',', '.')) * 100) / 100
  return km > 0 && km <= MAX_TREADMILL_KM ? km : null
}

function totalSteps(row: StepRow, heightCm?: number | null): number {
  return Math.max(0, Number(row.steps ?? 0)) + treadmillSteps(row.treadmill_km, heightCm)
}

// A média dos 30 dias antes deste (sem o próprio dia nem dias a 0 ou sem
// registo), com a passadeira. É a mesma no Hoje e no Corpo › Do relógio.
export function stepsAverage(rows: StepRow[], date: string, heightCm?: number | null): number | null {
  const from = shiftDate(date, -STEPS_AVG_DAYS)
  const before = rows
    .filter((r) => r.date < date && r.date >= from)
    .map((r) => totalSteps(r, heightCm))
    .filter((s) => s > 0)
  return before.length >= STEPS_AVG_MIN_DAYS ? Math.round(before.reduce((a, s) => a + s, 0) / before.length) : null
}

export interface DaySteps {
  /** Relógio + passadeira. */
  steps: number
  avg: number | null
  /** Os passos estimados da passadeira (0 sem passadeira). */
  treadmill: number
  treadmillKm: number
}

export function daySteps(rows: StepRow[], date: string, heightCm?: number | null): DaySteps | null {
  const row = rows.find((r) => r.date === date)
  if (!row) return null
  const steps = totalSteps(row, heightCm)
  if (steps <= 0) return null
  const km = Number(row.treadmill_km ?? 0)
  return {
    steps,
    avg: stepsAverage(rows, date, heightCm),
    treadmill: treadmillSteps(km, heightCm),
    treadmillKm: Number.isFinite(km) && km > 0 ? km : 0,
  }
}

// Previsão do peso de hoje (no Hoje, de manhã, antes da pesagem): o peso de
// ontem puxado para a média da semana (30 %), mais a tendência das últimas 2
// semanas (o que desce por dia), mais o que o dia de ontem deixa na balança
// (kcal contra o gasto, hidratos acima do costume, treino de pernas, comida
// de restaurante). Calibrado contra as pesagens de 10 out a 2 dez de 2026
// (52 dias): erro médio 0,33 kg e sem desvio, contra 0,35 e −0,13 kg (a
// previsão ficava sempre acima) só com 15 % da semana e sem tendência, e
// 0,40 de «igual a ontem». Dar mais peso à semana (50 % ou mais) piorava.
// Sem supabase nem node.
import { shiftDate } from './nutritional-day.js'

// O peso de ontem pesa 70 %; a média dos 7 dias até ontem, 30 %.
export const WEIGHT_YESTERDAY_COEF = 0.7
export const WEIGHT_TREND_COEF = 0.3
export const TREND_DAYS = 7
// A tendência: a reta das pesagens dos 14 dias até ontem (kg por dia), com
// pelo menos 5 pesagens e no máximo ±0,2 kg/dia (um erro de registo não a
// leva para longe).
export const SLOPE_DAYS = 14
export const MIN_SLOPE_WEIGHTS = 5
export const MAX_SLOPE_KG_DAY = 0.2
// kcal por kg de tecido (o balanço de ontem passa para kg).
export const KCAL_PER_KG = 7700
// Cada 100 g de hidratos acima do costume: +0,3 kg (glicogénio e água).
export const CARBS_COEF_PER_100G = 0.3
export const LEG_DAY_KG = 0.3
export const RESTAURANT_KG = 0.3
// O intervalo mostrado: previsão ± 0,5 kg (3 em cada 4 pesagens caíram lá
// dentro; com ± 0,4, só 63 %).
export const RANGE_KG = 0.5
// Um dia que conta: pelo menos 2 refeições e 600 kcal.
export const MIN_DAY_MEALS = 2
export const MIN_DAY_KCAL = 600
// Só se explica o que mexe pelo menos 0,1 kg; no máximo 3 razões.
export const REASON_MIN_KG = 0.1
export const MAX_REASONS = 3

const COUNTED = new Set(['ok', 'por_rever'])
const LEG_DAY = /perna|inferior|leg/i
const RESTAURANT_FAT = /gordura de confeção \(restaurante\)/i

export interface PredictionMeal {
  date: string
  kcal: number
  carbs: number
  status?: string | null
  deleted_at?: string | null
  tags?: string[] | null
  items?: { name: string }[] | null
  order_people?: number | null
}

export interface WeightPredictionInput {
  today: string
  weights: { date: string; kg: number }[]
  // As refeições de ontem e dos 7 dias antes (as não contadas ficam de fora).
  meals: PredictionMeal[]
  // O gasto estimado mais recente (ou o esperado do perfil); null: sem efeito das kcal.
  tdee: number | null
  yesterdayWorkouts: { name?: string | null; type?: string | null }[]
}

export type PredictionReasonId = 'kcal' | 'hidratos' | 'pernas' | 'restaurante' | 'media' | 'tendencia'

export interface PredictionReason {
  id: PredictionReasonId
  kg: number // o efeito na previsão
  // kcal: ontem − gasto; hidratos: g ontem − costume; media: peso de ontem −
  // média; tendencia: kg por semana nas últimas 2 semanas.
  amount: number
}

export interface WeightPrediction {
  kg: number
  low: number
  high: number
  reasons: PredictionReason[]
}

function counted(m: PredictionMeal): boolean {
  return (m.status == null || COUNTED.has(m.status)) && m.deleted_at == null
}

function dayTotals(meals: PredictionMeal[]): Map<string, { meals: number; kcal: number; carbs: number }> {
  const days = new Map<string, { meals: number; kcal: number; carbs: number }>()
  for (const m of meals) {
    if (!counted(m)) continue
    const day = days.get(m.date) ?? { meals: 0, kcal: 0, carbs: 0 }
    day.meals += 1
    day.kcal += Number(m.kcal) || 0
    day.carbs += Number(m.carbs) || 0
    days.set(m.date, day)
  }
  return days
}

// Restaurante ou entrega: «jantar fora», a gordura de confeção que a análise
// junta aos pratos de restaurante, ou um pedido de entrega.
function restaurantMeal(m: PredictionMeal): boolean {
  if ((m.tags ?? []).includes('jantar_fora')) return true
  if (m.order_people != null) return true
  return (m.items ?? []).some((i) => RESTAURANT_FAT.test(i.name ?? ''))
}

// A reta das pesagens dos últimos SLOPE_DAYS dias até `yesterday` (uma por
// dia: a primeira), em kg por dia; 0 com poucas pesagens.
export function weightSlope(weights: { date: string; kg: number }[], yesterday: string): number {
  const from = shiftDate(yesterday, -(SLOPE_DAYS - 1))
  const byDate = new Map<string, number>()
  for (const w of weights) {
    const kg = Number(w.kg)
    if (w.date >= from && w.date <= yesterday && Number.isFinite(kg) && !byDate.has(w.date)) byDate.set(w.date, kg)
  }
  if (byDate.size < MIN_SLOPE_WEIGHTS) return 0
  const points = [...byDate].map(([date, kg]) => ({ x: -dayDiff(date, yesterday), y: kg }))
  const mx = points.reduce((a, p) => a + p.x, 0) / points.length
  const my = points.reduce((a, p) => a + p.y, 0) / points.length
  const sxx = points.reduce((a, p) => a + (p.x - mx) ** 2, 0)
  if (sxx === 0) return 0
  const slope = points.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / sxx
  return Math.max(-MAX_SLOPE_KG_DAY, Math.min(MAX_SLOPE_KG_DAY, slope))
}

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

// A previsão do peso de `today`, ou null sem dados que cheguem (sem pesagem
// ontem, ou um dia de ontem que não parece completo).
export function predictWeight(input: WeightPredictionInput): WeightPrediction | null {
  const yesterday = shiftDate(input.today, -1)
  const trendFrom = shiftDate(yesterday, -(TREND_DAYS - 1))
  const yWeight = input.weights.find((w) => w.date === yesterday && Number.isFinite(Number(w.kg)))
  if (!yWeight) return null
  const wy = Number(yWeight.kg)

  const days = dayTotals(input.meals)
  const yDay = days.get(yesterday)
  if (!yDay || yDay.meals < MIN_DAY_MEALS || yDay.kcal < MIN_DAY_KCAL) return null

  // A média da semana até ontem (uma pesagem por dia: a primeira que vier).
  const byDate = new Map<string, number>()
  for (const w of input.weights) {
    const kg = Number(w.kg)
    if (w.date >= trendFrom && w.date <= yesterday && Number.isFinite(kg) && !byDate.has(w.date)) byDate.set(w.date, kg)
  }
  const trend = [...byDate.values()].reduce((a, kg) => a + kg, 0) / byDate.size
  const base = WEIGHT_YESTERDAY_COEF * wy + WEIGHT_TREND_COEF * trend
  const t = weightSlope(input.weights, yesterday)

  const balance = input.tdee != null && input.tdee > 0 ? yDay.kcal - input.tdee : null
  const e = balance != null ? balance / KCAL_PER_KG : 0

  // O costume dos hidratos: os 7 dias antes de ontem com ≥ 600 kcal.
  const before = [...days.entries()].filter(
    ([d, t]) => d < yesterday && d >= shiftDate(yesterday, -TREND_DAYS) && t.kcal >= MIN_DAY_KCAL,
  )
  const avgCarbs = before.length ? before.reduce((a, [, t]) => a + t.carbs, 0) / before.length : null
  const carbsDiff = avgCarbs != null ? yDay.carbs - avgCarbs : null
  const c = carbsDiff != null ? (CARBS_COEF_PER_100G * carbsDiff) / 100 : 0

  const legDay = input.yesterdayWorkouts.some(
    (w) => (w.type == null || w.type === 'strength') && LEG_DAY.test(w.name ?? ''),
  )
  const l = legDay ? LEG_DAY_KG : 0
  const restaurant = input.meals.some((m) => m.date === yesterday && counted(m) && restaurantMeal(m))
  const r = restaurant ? RESTAURANT_KG : 0

  const kg = base + t + e + c + l + r
  const candidates: PredictionReason[] = [
    { id: 'kcal', kg: e, amount: balance ?? 0 },
    { id: 'hidratos', kg: c, amount: carbsDiff ?? 0 },
    { id: 'pernas', kg: l, amount: 0 },
    { id: 'restaurante', kg: r, amount: 0 },
    { id: 'media', kg: base - wy, amount: wy - trend },
    { id: 'tendencia', kg: t, amount: t * 7 },
  ]
  const reasons = candidates
    .filter((x) => Math.abs(x.kg) >= REASON_MIN_KG)
    .sort((a, b) => Math.abs(b.kg) - Math.abs(a.kg))
    .slice(0, MAX_REASONS)
  return { kg, low: kg - RANGE_KG, high: kg + RANGE_KG, reasons }
}

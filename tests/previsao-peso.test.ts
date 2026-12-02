import { describe, expect, it } from 'vitest'
import {
  CARBS_COEF_PER_100G,
  KCAL_PER_KG,
  LEG_DAY_KG,
  RANGE_KG,
  RESTAURANT_KG,
  WEIGHT_TREND_COEF,
  WEIGHT_YESTERDAY_COEF,
  MAX_SLOPE_KG_DAY,
  predictWeight,
  weightSlope,
  type PredictionMeal,
  type WeightPredictionInput,
} from '../api/_lib/rules/previsao-peso'

const TODAY = '2026-11-29'
const YESTERDAY = '2026-11-28'

// Ontem: duas refeições, 2 000 kcal e 200 g de hidratos; os 7 dias antes,
// iguais (o costume são 200 g). Peso sempre 78: sem efeito da média.
function meals(over: Partial<PredictionMeal>[] = []): PredictionMeal[] {
  const days = ['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', YESTERDAY]
  const rows = days.flatMap((date) => [
    { date, kcal: 1000, carbs: 100, status: 'ok', tags: [], items: [], order_people: null },
    { date, kcal: 1000, carbs: 100, status: 'ok', tags: [], items: [], order_people: null },
  ])
  return [...rows, ...over.map((o) => ({ date: YESTERDAY, kcal: 0, carbs: 0, status: 'ok', ...o }))]
}

function input(over: Partial<WeightPredictionInput> = {}): WeightPredictionInput {
  return {
    today: TODAY,
    weights: ['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', YESTERDAY].map((date) => ({
      date,
      kg: 78,
    })),
    meals: meals(),
    tdee: 2000,
    yesterdayWorkouts: [],
    ...over,
  }
}

describe('previsão do peso de hoje', () => {
  it('sem pesagem ontem: nada', () => {
    const weights = input().weights.filter((w) => w.date !== YESTERDAY)
    expect(predictWeight(input({ weights }))).toBeNull()
  })

  it('ontem incompleto (1 refeição ou < 600 kcal): nada', () => {
    const one = meals().filter((m, i, all) => m.date !== YESTERDAY || all.findIndex((x) => x.date === YESTERDAY) === i)
    expect(predictWeight(input({ meals: one }))).toBeNull()
    const little = meals().map((m) => (m.date === YESTERDAY ? { ...m, kcal: 250 } : m))
    expect(predictWeight(input({ meals: little }))).toBeNull()
    // Sem refeições contadas ontem (só por analisar ou apagadas).
    const pending = meals().map((m) => (m.date === YESTERDAY ? { ...m, status: 'a_analisar' } : m))
    expect(predictWeight(input({ meals: pending }))).toBeNull()
    const deleted = meals().map((m) => (m.date === YESTERDAY ? { ...m, deleted_at: '2026-11-28T20:00:00Z' } : m))
    expect(predictWeight(input({ meals: deleted }))).toBeNull()
  })

  it('o caso base: peso de ontem, média e kcal contra o gasto', () => {
    const weights = [
      { date: '2026-11-22', kg: 79 },
      { date: '2026-11-25', kg: 78.5 },
      { date: YESTERDAY, kg: 78 },
      { date: '2026-11-21', kg: 90 }, // fora dos 7 dias
      { date: TODAY, kg: 70 }, // a de hoje não entra
    ]
    const p = predictWeight(input({ weights, tdee: 2600 }))!
    const trend = (79 + 78.5 + 78) / 3
    const expected = WEIGHT_YESTERDAY_COEF * 78 + WEIGHT_TREND_COEF * trend + (2000 - 2600) / KCAL_PER_KG
    expect(p.kg).toBeCloseTo(expected, 6)
    // A média (78,5) está acima de ontem: puxa para cima (+0,15); as kcal
    // (−0,078) ficam abaixo de 0,1. Só 4 pesagens em 14 dias: sem tendência.
    expect(p.reasons.map((r) => r.id)).toEqual(['media'])
  })

  it('sem gasto: as kcal não contam', () => {
    const p = predictWeight(input({ tdee: null }))!
    expect(p.kg).toBeCloseTo(78, 6)
  })

  it('hidratos acima do costume', () => {
    const p = predictWeight(input({ meals: meals([{ kcal: 0, carbs: 90 }]) }))!
    const c = (CARBS_COEF_PER_100G * 90) / 100
    expect(p.kg).toBeCloseTo(78 + c, 6)
    expect(p.reasons).toEqual([{ id: 'hidratos', kg: expect.closeTo(c, 6), amount: expect.closeTo(90, 6) }])
  })

  it('o costume ignora dias com menos de 600 kcal', () => {
    const rows = meals().map((m) => (m.date === '2026-11-27' ? { ...m, kcal: 100, carbs: 0 } : m))
    const p = predictWeight(input({ meals: rows }))!
    expect(p.kg).toBeCloseTo(78, 6)
  })

  it('sem dias antes de ontem: sem efeito dos hidratos', () => {
    const rows = meals().filter((m) => m.date === YESTERDAY).map((m) => ({ ...m, carbs: 300 }))
    expect(predictWeight(input({ meals: rows }))!.kg).toBeCloseTo(78, 6)
  })

  it('treino de pernas ontem', () => {
    const p = predictWeight(input({ yesterdayWorkouts: [{ name: 'Pernas', type: 'strength' }] }))!
    expect(p.kg).toBeCloseTo(78 + LEG_DAY_KG, 6)
    expect(p.reasons.map((r) => r.id)).toEqual(['pernas'])
    expect(predictWeight(input({ yesterdayWorkouts: [{ name: 'Membros inferiores' }] }))!.kg).toBeCloseTo(78.3, 6)
    expect(predictWeight(input({ yesterdayWorkouts: [{ name: 'Costas + Bíceps', type: 'strength' }] }))!.kg).toBeCloseTo(78, 6)
    expect(predictWeight(input({ yesterdayWorkouts: [{ name: 'Leg day', type: 'bike' }] }))!.kg).toBeCloseTo(78, 6)
  })

  it('comida de restaurante ontem (jantar fora, gordura de confeção, entrega)', () => {
    for (const extra of [
      { tags: ['jantar_fora'] },
      { items: [{ name: 'Gordura de confeção (restaurante)' }] },
      { order_people: 2 },
    ]) {
      const p = predictWeight(input({ meals: meals([extra]) }))!
      expect(p.kg).toBeCloseTo(78 + RESTAURANT_KG, 6)
      expect(p.reasons.map((r) => r.id)).toEqual(['restaurante'])
    }
    // Num dia antes de ontem não conta.
    const old = [...meals(), { date: '2026-11-25', kcal: 0, carbs: 0, status: 'ok', tags: ['jantar_fora'] }]
    expect(predictWeight(input({ meals: old }))!.kg).toBeCloseTo(78, 6)
  })

  it('as razões: só ≥ 0,1 kg, a maior primeiro, no máximo 3', () => {
    const p = predictWeight(
      input({
        meals: meals([{ kcal: 0, carbs: 50, tags: ['jantar_fora'] }]),
        yesterdayWorkouts: [{ name: 'Perna', type: 'strength' }],
        tdee: 1000, // +1 000 kcal: +0,13
      }),
    )!
    expect(p.reasons.map((r) => r.id)).toEqual(['pernas', 'restaurante', 'hidratos'])
    expect(p.reasons).toHaveLength(3)
    const two = predictWeight(input({ meals: meals([{ kcal: 0, carbs: 50 }]), tdee: 1000 }))!
    expect(two.reasons.map((r) => r.id)).toEqual(['hidratos', 'kcal'])
    expect(two.reasons[1]!.amount).toBe(1000)
    // −700 kcal: −0,09, fica de fora.
    expect(predictWeight(input({ tdee: 2700 }))!.reasons).toEqual([])
  })

  it('acima da média: a razão e o sinal', () => {
    const weights = [
      { date: '2026-11-22', kg: 77 },
      { date: '2026-11-24', kg: 77 },
      { date: YESTERDAY, kg: 79 },
    ]
    const p = predictWeight(input({ weights }))!
    const media = p.reasons.find((r) => r.id === 'media')!
    expect(media.amount).toBeGreaterThan(0)
    expect(media.kg).toBeLessThan(-0.1)
  })

  it('o intervalo: ± 0,4 kg', () => {
    const p = predictWeight(input())!
    expect(p.high - p.kg).toBeCloseTo(RANGE_KG, 9)
    expect(p.kg - p.low).toBeCloseTo(RANGE_KG, 9)
  })
})

describe('a tendência das últimas 2 semanas', () => {
  // A descer 0,1 kg por dia durante 14 dias, até ontem (78).
  const falling = Array.from({ length: 14 }, (_, i) => ({ date: shiftDays(YESTERDAY, -i), kg: 78 + 0.1 * i }))

  it('a reta das pesagens, em kg por dia', () => {
    expect(weightSlope(falling, YESTERDAY)).toBeCloseTo(-0.1, 6)
  })

  it('poucas pesagens (menos de 5): sem tendência', () => {
    expect(weightSlope(falling.slice(0, 4), YESTERDAY)).toBe(0)
  })

  it('limitada a ±0,2 kg por dia (um erro de registo)', () => {
    const steep = falling.map((w, i) => ({ ...w, kg: 78 + 1 * i }))
    expect(weightSlope(steep, YESTERDAY)).toBe(-MAX_SLOPE_KG_DAY)
  })

  it('entra na previsão e aparece como razão', () => {
    const flat = predictWeight(input())!
    const p = predictWeight(input({ weights: falling }))!
    // A média dos 7 dias (78,3) puxa para cima; a tendência, −0,1 para baixo.
    const expected = WEIGHT_YESTERDAY_COEF * 78 + WEIGHT_TREND_COEF * 78.3 - 0.1
    expect(p.kg).toBeCloseTo(expected, 6)
    expect(flat.kg).toBeCloseTo(78, 6)
    expect(p.reasons.find((r) => r.id === 'tendencia')).toMatchObject({ amount: expect.closeTo(-0.7, 6) })
  })
})

function shiftDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
}

import { describe, expect, it } from 'vitest'
import { MealPhotoQuestionsSchema, WorkoutShotAiSchema, WorkoutShotSchema, fullShot } from '../api/_lib/schemas'
import { PROMPT_WORKOUT_SHOT, readPrompt } from '../api/_lib/prompts'
import { outputSchema } from '../api/_lib/rules/resposta-ia'

// O Claude recusa (400) um schema com mais de 16 parâmetros anuláveis ou com
// uniões («too many parameters with union types»): os prints da Joana
// falhavam todos com 23. Conta-se como a API: cada propriedade cujo tipo é
// uma união (anyOf ou type: [..]).
function unionParams(node: unknown): number {
  if (!node || typeof node !== 'object') return 0
  const n = node as Record<string, unknown>
  let count = 0
  if (Array.isArray(n.anyOf) || Array.isArray(n.type)) count++
  for (const value of Object.values(n)) {
    if (Array.isArray(value)) for (const v of value) count += unionParams(v)
    else if (value && typeof value === 'object') count += unionParams(value)
  }
  return count
}

describe('schemas pedidos ao Claude: no máximo 16 uniões', () => {
  it('prints de treino', () => {
    expect(unionParams(outputSchema(WorkoutShotAiSchema))).toBeLessThanOrEqual(16)
  })
  it('fotos de refeições (com perguntas)', () => {
    expect(unionParams(outputSchema(MealPhotoQuestionsSchema))).toBeLessThanOrEqual(16)
  })
})

describe('prints v3: os números vêm numa lista (só os que aparecem)', () => {
  const ai = WorkoutShotAiSchema.parse({
    images: [{ index: 0, app: 'garmin_connect', screen: 'summary', date_shown: null }],
    same_activity: true,
    mismatch_reason: null,
    activity: {
      sport: 'indoor_bike',
      sport_label_raw: null,
      title: null,
      date: '2026-11-12',
      start_time: '07:10',
      metricas: [
        { campo: 'total_time_s', valor: 2700 },
        { campo: 'avg_hr', valor: 128 },
        { campo: 'avg_power_w', valor: 140 },
        { campo: 'aerobic_te', valor: 2.8 },
      ],
      training_load_kind: null,
      hr_zones: [],
    },
    field_confidence: [{ field: 'avg_hr', confidence: 'alta', image_index: 0 }],
    notes: null,
  })

  it('a leitura guardada fica com a forma completa: os que vieram, e null nos outros', () => {
    const full = WorkoutShotSchema.parse(fullShot(ai))
    expect(full.activity.total_time_s).toBe(2700)
    expect(full.activity.avg_hr).toBe(128)
    expect(full.activity.avg_power_w).toBe(140)
    expect(full.activity.aerobic_te).toBe(2.8)
    expect(full.activity.max_hr).toBeNull()
    expect(full.activity.distance_km).toBeNull()
    expect(full.activity.np_w).toBeNull()
    expect(full.activity.laps).toEqual([])
    expect(full.activity.strength_sets).toEqual([])
  })

  it('um campo repetido fica com o primeiro valor', () => {
    const twice = { ...ai, activity: { ...ai.activity, metricas: [{ campo: 'avg_hr' as const, valor: 128 }, { campo: 'avg_hr' as const, valor: 130 }] } }
    expect(fullShot(twice).activity.avg_hr).toBe(128)
  })

  it('o prompt em uso é a v3 e pede as métricas em lista', () => {
    expect(PROMPT_WORKOUT_SHOT).toBe('workout-shot.v3.md')
    const text = readPrompt(PROMPT_WORKOUT_SHOT)
    expect(text).toMatch(/`metricas`/)
    expect(text).not.toMatch(/`strength_sets`|`laps`|`np_w`/)
  })
})

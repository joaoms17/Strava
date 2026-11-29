import { describe, expect, it } from 'vitest'
import {
  askWhichWorkout,
  nextSplit,
  qualFoiPatch,
  qualFoiUndo,
  strengthFavorites,
  type QualFoiWorkout,
  type SplitFavorite,
} from '../api/_lib/rules/splits'

const fav = (id: string, name: string, patch: Partial<SplitFavorite> = {}): SplitFavorite => ({
  id,
  name,
  kind: 'workout',
  archived: false,
  workout: { type: 'strength', minutes: 60 },
  ...patch,
})

describe('strengthFavorites', () => {
  it('só os treinos de força que não estão arquivados, pela mesma ordem', () => {
    const list = [
      fav('costas', 'Costas + Bíceps'),
      fav('bike', 'Bicicleta 45', { workout: { type: 'bike', minutes: 45 } }),
      fav('velho', 'Fase 1 · Dia 1', { archived: true }),
      fav('refeicao', 'Pequeno-almoço', { kind: 'meal', workout: null }),
      fav('sem', 'Sem treino', { workout: null }),
      fav('pernas', 'Pernas'),
    ]
    expect(strengthFavorites(list).map((f) => f.id)).toEqual(['costas', 'pernas'])
  })
})

describe('nextSplit', () => {
  const today = '2026-11-29'
  const splits = [fav('costas', 'Costas + Bíceps'), fav('peito', 'Peito + Tríceps'), fav('pernas', 'Pernas'), fav('ombro', 'Ombro')]

  it('o feito há mais tempo; um que nunca fizeste ganha', () => {
    const workouts = [
      { date: '2026-11-28', favorite_id: 'costas' },
      { date: '2026-11-26', favorite_id: 'peito' },
      { date: '2026-11-24', favorite_id: 'pernas' },
      { date: '2026-11-27', favorite_id: 'ombro' },
    ]
    expect(nextSplit(splits, workouts, today)).toEqual({ split: splits[2], days: 5 })
    expect(nextSplit(splits, workouts.slice(0, 3), today)).toEqual({ split: splits[3], days: null })
  })

  it('conta a vez mais recente de cada um', () => {
    const workouts = [
      { date: '2026-11-10', favorite_id: 'costas' },
      { date: '2026-11-28', favorite_id: 'costas' },
      { date: '2026-11-20', favorite_id: 'peito' },
    ]
    expect(nextSplit(splits.slice(0, 2), workouts, today)).toEqual({ split: splits[1], days: 9 })
  })

  it('sem ligação ao treino, pelo nome (sem acentos nem maiúsculas)', () => {
    const workouts = [
      { date: '2026-11-28', name: 'costas + biceps' },
      { date: '2026-11-21', name: 'PEITO + TRÍCEPS ' },
      // Ligado a outro treino: o nome não conta.
      { date: '2026-11-27', favorite_id: 'outro', name: 'Peito + Tríceps' },
    ]
    expect(nextSplit(splits.slice(0, 2), workouts, today)).toEqual({ split: splits[1], days: 8 })
  })

  it('empatados (ou nunca feitos), o primeiro da lista', () => {
    expect(nextSplit(splits, [], today)).toEqual({ split: splits[0], days: null })
    const workouts = [
      { date: '2026-11-25', favorite_id: 'costas' },
      { date: '2026-11-25', favorite_id: 'peito' },
    ]
    expect(nextSplit(splits.slice(0, 2), workouts, today)).toEqual({ split: splits[0], days: 4 })
  })

  it('ignora os apagados e os do futuro', () => {
    const workouts = [
      { date: '2026-11-20', favorite_id: 'costas', deleted_at: '2026-11-21T10:00:00Z' },
      { date: '2026-11-30', favorite_id: 'peito' },
      { date: '2026-11-22', favorite_id: 'peito' },
    ]
    expect(nextSplit(splits.slice(0, 2), workouts, today)).toEqual({ split: splits[0], days: null })
  })

  it('com menos de 2 splits não há sugestão (a Joana não vê nada)', () => {
    expect(nextSplit([], [], today)).toBeNull()
    expect(nextSplit(splits.slice(0, 1), [], today)).toBeNull()
  })
})

describe('«Qual foi?»', () => {
  const today = '2026-11-01'
  const w = (id: string, patch: Partial<QualFoiWorkout> = {}): QualFoiWorkout => ({
    id,
    date: '2026-10-31',
    type: 'strength',
    source: 'intervals',
    favorite_id: null,
    name: 'Strength',
    deleted_at: null,
    raw: { calories: 236 } as QualFoiWorkout['raw'],
    ...patch,
  })

  it('pergunta os automáticos de ginásio (ou desporto desconhecido) dos últimos 7 dias, sem treino teu nem resposta', () => {
    const list = [
      w('relogio', { started_at: '2026-10-31T09:00:00Z' }),
      w('print', { source: 'screenshot', date: '2026-10-29' }),
      w('caminhada', { type: 'other', sport: 'caminhada', date: '2026-11-01' }),
      w('outro', { type: 'other', sport: 'outro', date: '2026-11-01' }),
      w('tarde', { started_at: '2026-10-31T18:40:00Z' }),
      w('a-mao', { source: 'manual' }),
      w('bike', { type: 'bike' }),
      w('com-treino', { favorite_id: 'f1' }),
      w('respondido', { raw: { qual_foi: true } }),
      w('apagado', { deleted_at: '2026-10-31T20:00:00Z' }),
      w('antigo', { date: '2026-10-25' }),
      w('sete-dias', { date: '2026-10-26' }),
    ]
    expect(askWhichWorkout(list, today).map((x) => x.id)).toEqual(['outro', 'tarde', 'relogio', 'print', 'sete-dias'])
  })

  it('um split liga ao teu treino (e faz dele ginásio); Bicicleta e Outro mudam o tipo', () => {
    expect(qualFoiPatch(w('a'), { kind: 'split', favoriteId: 'fav-1' })).toEqual({ favorite_id: 'fav-1', qual_foi: true })
    expect(qualFoiPatch(w('a', { type: 'other' }), { kind: 'split', favoriteId: 'fav-2' })).toEqual({
      favorite_id: 'fav-2',
      qual_foi: true,
      type: 'strength',
    })
    expect(qualFoiPatch(w('a'), { kind: 'bike' })).toEqual({ type: 'bike', qual_foi: true })
    expect(qualFoiPatch(w('a'), { kind: 'outro', sport: 'remo' })).toEqual({ type: 'other', sport: 'remo', qual_foi: true })
  })

  it('Anular volta ao que era', () => {
    expect(qualFoiUndo(w('a'))).toEqual({ favorite_id: null, name: 'Strength', type: 'strength', qual_foi: false })
    expect(qualFoiUndo(w('a', { type: 'other', sport: null, raw: { sport: 'caminhada' }, name: null }))).toEqual({
      favorite_id: null,
      name: null,
      type: 'other',
      sport: 'caminhada',
      qual_foi: false,
    })
    expect(qualFoiUndo(w('a', { type: 'other', sport: 'xpto' })).sport).toBe('outro')
  })
})

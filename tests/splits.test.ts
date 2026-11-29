import { describe, expect, it } from 'vitest'
import {
  askWhichWorkout,
  cleanSuggestion,
  nextSplit,
  qualFoiPatch,
  qualFoiUndo,
  splitMinutes,
  strengthFavorites,
  suggestContext,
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

describe('sugestão do treino', () => {
  const split = fav('costas', 'Costas + Bíceps', { workout: { type: 'strength', minutes: 50 } })

  it('o contexto: o split, o sítio, o material, os cuidados e os recentes', () => {
    expect(
      suggestContext({
        favorite: split,
        place: 'casa',
        goals: { material_casa: ' halteres, banco ', treino_cuidados: 'Joelho direito: sem saltos', outro: 1 },
        recent: [
          { date: '2026-11-28', name: 'Pernas', type: 'strength' },
          { date: '2026-11-27', name: null, type: 'bike' },
        ],
      }),
    ).toEqual({
      split: 'Costas + Bíceps',
      sitio: 'casa',
      minutos: 50,
      material_casa: 'halteres, banco',
      cuidados: 'Joelho direito: sem saltos',
      recentes: [
        { data: '2026-11-28', nome: 'Pernas' },
        { data: '2026-11-27', nome: 'Bicicleta' },
      ],
    })
  })

  it('sem material nem cuidados: null; sem minutos no treino: 60', () => {
    const c = suggestContext({ favorite: fav('p', 'Pernas', { workout: { type: 'strength' } }), place: 'ginasio', goals: null, recent: [] })
    expect(c).toMatchObject({ minutos: 60, material_casa: null, cuidados: null, recentes: [] })
    expect(splitMinutes({ workout: null })).toBe(60)
  })

  it('a resposta limpa: sem nomes vazios, séries entre 1 e 10, até 6', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ nome: `Ex ${i}`, series: 3, reps: '10', nota: '' }))
    expect(cleanSuggestion({ aquecimento: ' 5 min ', exercicios: many }).exercicios).toHaveLength(6)
    expect(
      cleanSuggestion({
        aquecimento: '',
        exercicios: [
          { nome: ' ', series: 3, reps: '10', nota: '' },
          { nome: 'Remada', series: 14.2, reps: ' 8–12 ', nota: ' Costas direitas ' },
          { nome: 'Curl', series: 0, reps: '', nota: '' },
        ],
      }),
    ).toEqual({
      aquecimento: '',
      exercicios: [
        { nome: 'Remada', series: 10, reps: '8–12', nota: 'Costas direitas' },
        { nome: 'Curl', series: 1, reps: '', nota: '' },
      ],
    })
  })
})

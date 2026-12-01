import { describe, expect, it } from 'vitest'
import { isLegWorkout, trainMonth, trainWeek, weeksOnGoal } from '../api/_lib/rules/calendario-treino'

const w = (date: string, name: string, type = 'strength', deleted_at: string | null = null) => ({ date, name, type, deleted_at })

describe('calendário dos treinos', () => {
  it('pernas pelo nome; só nos treinos de força', () => {
    expect(isLegWorkout(w('2026-12-01', 'Pernas'))).toBe(true)
    expect(isLegWorkout(w('2026-12-01', 'Fase 1 · Dia 2 · Inferiores'))).toBe(true)
    expect(isLegWorkout(w('2026-12-01', 'Leg day'))).toBe(true)
    expect(isLegWorkout(w('2026-12-01', 'Costas + Bíceps'))).toBe(false)
    expect(isLegWorkout(w('2026-12-01', 'Ombro posterior'))).toBe(false)
    expect(isLegWorkout(w('2026-12-01', 'Pernas', 'bike'))).toBe(false)
  })

  it('a semana: pernas ganha à força, força ganha ao resto; dois treinos no mesmo dia contam um', () => {
    const r = trainWeek(
      '2026-11-30',
      [
        w('2026-11-30', 'Costas + Bíceps'),
        w('2026-11-30', 'Peito + Tríceps'),
        w('2026-12-01', 'Bicicleta', 'bike'),
        w('2026-12-01', 'Pernas'),
        w('2026-12-02', 'Caminhada', 'other'),
        w('2026-12-03', 'Ombro', 'strength', '2026-12-03T10:00:00Z'),
      ],
      '2026-12-03',
    )
    expect(r.cells.map((c) => c.kind)).toEqual(['forca', 'pernas', 'outro', null, null, null, null])
    expect(r.cells[0]!.names).toEqual(['Costas + Bíceps', 'Peito + Tríceps'])
    expect(r.cells.map((c) => c.when)).toEqual(['passado', 'passado', 'passado', 'hoje', 'futuro', 'futuro', 'futuro'])
    expect({ forca: r.forca, pernas: r.pernas, outro: r.outro }).toEqual({ forca: 2, pernas: 1, outro: 1 })
  })

  it('os dias futuros nunca têm treino (um registo adiantado não conta)', () => {
    const r = trainWeek('2026-11-30', [w('2026-12-05', 'Pernas')], '2026-12-01')
    expect(r.cells[5]!.kind).toBeNull()
    expect(r.forca).toBe(0)
  })

  it('o mês: semanas de segunda a domingo, casas vazias fora do mês, melhor semana', () => {
    const r = trainMonth(
      '2026-11',
      [w('2026-11-17', 'Costas'), w('2026-11-20', 'Ombro'), w('2026-11-21', 'Pernas'), w('2026-11-23', 'Pernas'), w('2026-12-01', 'Ombro')],
      '2026-12-01',
    )
    // novembro de 2026 começa num domingo: 6 casas vazias antes do dia 1.
    expect(r.weeks[0]!.slice(0, 6)).toEqual([null, null, null, null, null, null])
    expect(r.weeks[0]![6]!.date).toBe('2026-11-01')
    expect(r.weeks.at(-1)!.filter(Boolean).map((c) => c!.date)).toEqual(['2026-11-30'])
    expect({ forca: r.forca, pernas: r.pernas }).toEqual({ forca: 4, pernas: 2 })
    expect(r.bestWeek).toBe(3)
  })

  it('semanas seguidas no objetivo; a atual só conta quando já chegou lá', () => {
    const ws = [
      w('2026-11-17', 'A'), w('2026-11-18', 'B'), w('2026-11-20', 'C'), // semana de 16: 3
      w('2026-11-23', 'A'), w('2026-11-24', 'B'), w('2026-11-28', 'C'), // semana de 23: 3
      w('2026-11-30', 'A'), // semana de 30: 1 (a meio)
    ]
    expect(weeksOnGoal(ws, '2026-12-01', 3)).toBe(2)
    expect(weeksOnGoal([...ws, w('2026-12-01', 'B'), w('2026-12-01', 'C'), w('2026-11-30', 'D')], '2026-12-01', 2)).toBe(3)
    expect(weeksOnGoal(ws, '2026-12-01', 0)).toBe(0)
  })
})

describe('ligar um treino a um split muda o tipo', () => {
  it('uma caminhada que afinal foi «Pernas» passa a força; o resto fica', async () => {
    const { typeForFavorite } = await import('../api/_lib/rules/splits')
    const pernas = { workout: { type: 'strength' } }
    expect(typeForFavorite('other', undefined, pernas)).toBe('strength')
    expect(typeForFavorite('strength', undefined, pernas)).toBeUndefined()
    // O pedido diz o tipo: ganha o pedido.
    expect(typeForFavorite('other', 'other', pernas)).toBeUndefined()
    // Favorito sem tipo (antigo): não mexe.
    expect(typeForFavorite('other', undefined, { workout: null })).toBeUndefined()
  })
})

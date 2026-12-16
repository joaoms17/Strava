import { describe, expect, it } from 'vitest'
import { daySteps, parseTreadmillKm, stepLength, stepsAverage, treadmillSteps } from '../api/_lib/rules/passos'

const rows = [
  { date: '2026-10-06', steps: 4200 },
  { date: '2026-10-05', steps: 9000 },
  { date: '2026-10-04', steps: 7000 },
  { date: '2026-10-03', steps: null },
  { date: '2026-10-02', steps: 8000 },
  { date: '2026-08-01', steps: 30000 },
]

describe('daySteps', () => {
  it('os passos do dia e a média dos 30 dias antes (sem o próprio dia nem dias vazios)', () => {
    expect(daySteps(rows, '2026-10-06')).toEqual({ steps: 4200, avg: 8000, treadmill: 0, treadmillKm: 0 })
  })

  it('sem passos nesse dia não mostra nada', () => {
    expect(daySteps(rows, '2026-10-03')).toBeNull()
    expect(daySteps([{ date: '2026-10-06', steps: 0 }], '2026-10-06')).toBeNull()
    expect(daySteps([], '2026-10-06')).toBeNull()
  })

  it('com menos de 3 dias antes, sem média', () => {
    expect(daySteps(rows, '2026-10-04')).toEqual({ steps: 7000, avg: null, treadmill: 0, treadmillKm: 0 })
  })
})

describe('stepsAverage', () => {
  it('a média dos 30 dias antes também sem passos no próprio dia (Corpo)', () => {
    expect(stepsAverage(rows, '2026-10-07')).toBe(7050)
    expect(stepsAverage(rows, '2026-10-06')).toBe(daySteps(rows, '2026-10-06')!.avg)
  })

  it('não conta os dias a 0 nem os de há mais de 30 dias', () => {
    const withZero = [...rows, { date: '2026-10-01', steps: 0 }]
    expect(stepsAverage(withZero, '2026-10-06')).toBe(8000)
    expect(stepsAverage(rows, '2026-08-31')).toBeNull()
  })
})

describe('passadeira', () => {
  it('passos pela distância e pela altura (1,83 m: passo de ~0,70 m)', () => {
    expect(stepLength(183)).toBeCloseTo(0.6954, 3)
    expect(treadmillSteps(3.5, 183)).toBe(5033)
    expect(treadmillSteps('1', 183)).toBe(1438)
    // Sem altura (ou estranha), passo de 0,70 m.
    expect(treadmillSteps(7, null)).toBe(10000)
    expect(treadmillSteps(7, 40)).toBe(10000)
    expect(treadmillSteps(0, 183)).toBe(0)
    expect(treadmillSteps(null, 183)).toBe(0)
  })

  it('o dia soma relógio e passadeira; só passadeira também conta', () => {
    const day = [{ date: '2026-12-13', steps: 4000, treadmill_km: '3.50' }]
    expect(daySteps(day, '2026-12-13', 183)).toMatchObject({ steps: 9033, treadmill: 5033, treadmillKm: 3.5 })
    const onlyTreadmill = [{ date: '2026-12-13', steps: null, treadmill_km: 2 }]
    expect(daySteps(onlyTreadmill, '2026-12-13', 183)).toMatchObject({ steps: 2876, treadmill: 2876 })
  })

  it('a média também conta a passadeira', () => {
    const r = [
      { date: '2026-12-10', steps: 5000, treadmill_km: 3.5 },
      { date: '2026-12-11', steps: 6000, treadmill_km: null },
      { date: '2026-12-12', steps: 4000, treadmill_km: 7 },
    ]
    expect(stepsAverage(r, '2026-12-13', 183)).toBe(Math.round((10033 + 6000 + 14066) / 3))
  })

  it('a distância escrita à mão', () => {
    expect(parseTreadmillKm('3,5')).toBe(3.5)
    expect(parseTreadmillKm(' 3.25 km ')).toBe(3.25)
    expect(parseTreadmillKm('2')).toBe(2)
    expect(parseTreadmillKm('0')).toBeNull()
    expect(parseTreadmillKm('50')).toBeNull()
    expect(parseTreadmillKm('três')).toBeNull()
  })
})

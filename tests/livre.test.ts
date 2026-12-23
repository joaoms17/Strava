import { describe, expect, it } from 'vitest'
import { FREE_MEAL_NAME, freeMealItem, parseFreeKcal } from '../api/_lib/rules/livre'

describe('freeMealItem', () => {
  it('as kcal reservadas com os macros de uma refeição fora típica', () => {
    expect(freeMealItem(750)).toEqual({
      name: FREE_MEAL_NAME,
      grams: 0,
      kcal: 750,
      protein: 37.5,
      carbs: 84.4,
      fat: 29.2,
      food_id: null,
      estimated: true,
    })
  })

  it('os macros voltam às kcal (com arredondamento)', () => {
    const item = freeMealItem(1000)
    expect(item.protein * 4 + item.carbs * 4 + item.fat * 9).toBeCloseTo(1000, 0)
  })
})

describe('parseFreeKcal', () => {
  it('lê números com ou sem «kcal» e separador de milhares', () => {
    expect(parseFreeKcal('750')).toBe(750)
    expect(parseFreeKcal(' 600 kcal ')).toBe(600)
    expect(parseFreeKcal('1.200')).toBe(1200)
  })

  it('fora de 50–3000 ou sem número, nada', () => {
    expect(parseFreeKcal('')).toBeNull()
    expect(parseFreeKcal('20')).toBeNull()
    expect(parseFreeKcal('5000')).toBeNull()
    expect(parseFreeKcal('muito')).toBeNull()
  })
})

import type { MealItem } from './meal-totals.js'

// Refeição livre: só as kcal que se reservaram, sem anotar o que se comeu.
// Os macros são uma estimativa de uma refeição fora típica (20% proteína,
// 45% hidratos, 35% gordura das kcal), para a proteína do dia não cair a
// zero. Fica marcada como estimativa: não ensina alimentos (learnFoods).
export const FREE_MEAL_NAME = 'Refeição livre'
export const FREE_MEAL_PRESETS = [500, 750, 1000] as const
export const FREE_MEAL_MIN = 50
export const FREE_MEAL_MAX = 3000
const SPLIT = { protein: 0.2, carbs: 0.45, fat: 0.35 }

const round1 = (n: number) => Math.round(n * 10) / 10

// Lê o que se escreveu («750», «750 kcal», «1.200»); fora de 50–3000, nada.
export function parseFreeKcal(input: string): number | null {
  const digits = input.replace(/[\s.]/g, '').replace(/kcal$/i, '')
  if (!/^\d+$/.test(digits)) return null
  const kcal = Number(digits)
  return kcal >= FREE_MEAL_MIN && kcal <= FREE_MEAL_MAX ? kcal : null
}

export function freeMealItem(kcal: number): MealItem {
  const total = Math.round(kcal)
  return {
    name: FREE_MEAL_NAME,
    grams: 0,
    kcal: total,
    protein: round1((total * SPLIT.protein) / 4),
    carbs: round1((total * SPLIT.carbs) / 4),
    fat: round1((total * SPLIT.fat) / 9),
    food_id: null,
    estimated: true,
  }
}

import type { VercelRequest, VercelResponse } from '@vercel/node'
import { z } from 'zod'
import { adminClient, HttpError, requireUser } from '../_lib/supabase.js'
import { respondError } from '../_lib/http.js'
import { MODELS, NO_THINKING, REQUEST_TEXT, structuredCall } from '../_lib/anthropic.js'
import { PROMPT_WORKOUT_SUGGEST, readPrompt } from '../_lib/prompts.js'
import { aiLimitReached } from '../_lib/meal-analysis.js'
import { nutritionalDay, shiftDate } from '../_lib/rules/nutritional-day.js'
import { SUGGEST_RECENT_DAYS, cleanSuggestion, suggestContext } from '../_lib/rules/splits.js'

// «Treino de <split>» (Treino): escolhido o split e o sítio (casa ou
// ginásio), a IA sugere 4–6 exercícios e o aquecimento, só para ler. Não
// grava nada: o «Feito» grava o treino com /api/workout/save.

const Body = z.object({
  favorite_id: z.string().uuid(),
  place: z.enum(['casa', 'ginasio']),
})

const AiSchema = z.object({
  aquecimento: z.string(),
  exercicios: z.array(z.object({ nome: z.string(), series: z.number(), reps: z.string(), nota: z.string() })),
})

export default async function suggest(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'Método não suportado.')
    const { user, db } = await requireUser(req)
    const body = Body.safeParse(req.body ?? {})
    if (!body.success) throw new HttpError(400, 'Escolhe o treino e onde o vais fazer.')
    const { favorite_id, place } = body.data

    const admin = adminClient()
    if (await aiLimitReached(admin, user.id, false)) {
      throw new HttpError(429, 'Chegaste ao limite da IA (Definições › Avançado).')
    }
    const [{ data: favorite }, { data: profile }] = await Promise.all([
      db.from('favorites').select('id,name,kind,workout').eq('id', favorite_id).eq('kind', 'workout').maybeSingle(),
      db.from('profile').select('goals,nutrition_day_cutoff_hour').single(),
    ])
    if (!favorite) throw new HttpError(404, 'Treino não encontrado.')
    const today = nutritionalDay(new Date(), Number(profile?.nutrition_day_cutoff_hour ?? 4))
    const { data: recent } = await db
      .from('workouts_active')
      .select('date,name,type')
      .gte('date', shiftDate(today, -(SUGGEST_RECENT_DAYS - 1)))
      .lte('date', today)
      .order('date', { ascending: false })
      .limit(40)

    const context = suggestContext({
      favorite: favorite as { name: string; workout?: { minutes?: number | null } | null },
      place,
      goals: profile?.goals,
      recent: (recent ?? []) as { date: string; name: string | null; type: string }[],
    })
    const { output } = await structuredCall(
      admin,
      { userId: user.id, kind: 'workout_suggest', request: REQUEST_TEXT },
      {
        model: MODELS.text,
        max_tokens: 1500,
        thinking: NO_THINKING,
        system: readPrompt(PROMPT_WORKOUT_SUGGEST),
        messages: [{ role: 'user', content: JSON.stringify(context) }],
      },
      AiSchema,
    )
    const suggestion = cleanSuggestion(output)
    if (suggestion.exercicios.length === 0) throw new HttpError(422, 'A IA não sugeriu nada. Pede outra sugestão.')
    res.status(200).json({ suggestion })
  } catch (err) {
    respondError(res, err)
  }
}

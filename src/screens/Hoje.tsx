import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import QualFoi from '../components/QualFoi'
import { useLocation, useParams } from 'wouter'
import { supabase } from '../lib/supabase'
import { postApi } from '../lib/api'
import { useReadyProfile, useProfile } from '../lib/profile'
import { useSheet } from '../lib/sheet'
import { useToast } from '../lib/toast'
import { emitDataChanged, onDataChanged } from '../lib/events'
import { activeUserId } from '../lib/scoped'
import { signedUrls } from '../lib/photos'
import { loadActiveDiet } from '../lib/diets'
import DietToday from '../components/DietToday'
import Sequencia from '../components/Sequencia'
import AvisarAnalise from '../components/AvisarAnalise'
import { localCalendarDate, nutritionalDay, shiftDate } from '../lib/day'
import { fmt1, fmtDayShort, fmtInt, fmtKcal, kcalLeftShown, timeOf, weekdayShort } from '../lib/format'
import { deleteMeal, logFavorite, retryAnalysis } from '../lib/meal-actions'
import { retryContext, retryIfDue, useAutoRetrying } from '../lib/analise-auto'
import { workoutTitle } from '../lib/workout-actions'
import { RETRY_TEXT, discardCapture, restoreCapture, retryCapture, useCaptures, type CaptureEntry } from '../lib/capture-queue'
import { BusyButton, runBusy } from '../lib/busy'
import { recomputeFrom } from '../lib/recompute'
import { DayAnswerButtons, MissingNote } from '../components/DiaResposta'
import { daysSinceMeasure } from '../../api/_lib/rules/composicao'
import { kcalOut, paceFromDiff, round10 } from '../../api/_lib/rules/gasto'
import { isDayComplete } from '../../api/_lib/rules/day-close'
import { weekSoFar, type WeekSoFarDay } from '../../api/_lib/rules/balanco'
import { planState, proteinReached } from '../../api/_lib/rules/balanco-graficos'
import { loadExpenditure, type ExpenditureContext } from '../lib/expenditure'
import { useAutoSync } from '../lib/intervals'
import { storedExerciseKcal } from '../../api/_lib/rules/targets'
import { strengthReason } from '../../api/_lib/rules/kcal-ginasio'
import { isMaintenanceWeek, maintenanceTarget, mondayOf } from '../../api/_lib/rules/manutencao'
import { SLOT_LABEL, SLOT_TIME, lisbonClock, slotOf } from '../../api/_lib/rules/momentos'
import { analysisStuck } from '../../api/_lib/rules/analise'
import { fmtSleep, hasSleep, poorNight, sleepDetail, type NightSleep } from '../../api/_lib/rules/sono'
import { splitStoredError } from '../../api/_lib/rules/resposta-ia'
import { isTransientFailure } from '../../api/_lib/rules/falhas'
import {
  askPastDay,
  dismissNudge,
  nextStep,
  type NextStepId,
  type NudgeState,
} from '../../api/_lib/rules/proximo-passo'
import type { Diet, Favorite, Meal, Slot, WeightRow, Workout } from '../lib/types'
import Segments from '../components/ui/Segments'
import Icon from '../components/ui/Icon'
import BottomSheet from '../components/ui/BottomSheet'
import PhotoButton from '../components/ui/PhotoButton'
import AttachPhotoButton from '../components/ui/AttachPhotoButton'
import { MAX_MEAL_PHOTOS } from '../lib/capture'
import WeekStrip from '../components/ui/WeekStrip'
import { mergeSessions } from '../../api/_lib/rules/sessoes'
import { daySteps, type DaySteps } from '../../api/_lib/rules/passos'
import PassosDia from '../components/PassosDia'
import { proteinPicks } from '../../api/_lib/rules/favoritos'
import { sharedFrom } from '../../api/_lib/rules/partilha'
import { orderSplitHint } from '../../api/_lib/rules/pedido'
import MesPronto from '../components/MesPronto'
import { hojeActionCard } from '../lib/cartao-hoje'
import { monthBanner } from '../../api/_lib/rules/mes'
import { dayBundleArgs, dayBundleMissing, parseDayBundle } from '../lib/dia-pacote'
import PrevisaoPeso from '../components/PrevisaoPeso'
import NumeroAnimado from '../components/ui/NumeroAnimado'
import { useListMotion } from '../lib/movimento-lista'
import { SLOPE_DAYS, TREND_DAYS, predictWeight, type PredictionMeal, type WeightPrediction } from '../../api/_lib/rules/previsao-peso'

interface DayData {
  date: string // o dia destes dados (ao mudar de dia, os antigos não aparecem por baixo do novo)
  meals: (Meal & { created_at: string })[]
  deleted: Meal[]
  workouts: Workout[]
  weights: WeightRow[]
  // Ontem: refeições contadas e as kcal, e as fotos ainda sem números.
  yesterday: { meals: number; kcal: number; uncounted: Meal[]; flags: string[] }
  // O plano base guardado no fecho deste dia (null: o de hoje), as respostas
  // «Foi tudo?» deste dia e os dias da semana até este.
  dayBase: number | null
  // O gasto guardado pelo fecho deste dia (K9: um dia passado mostra o mesmo do Balanço).
  dayOut: number | null
  flags: string[]
  week: WeekSoFarDay[]
  latestTdee: number | null
  favorites: Favorite[]
  diet: Diet | null
  photos: Record<string, string>
  weighedToday: boolean
  sleep: NightSleep | null
  lastNight: (NightSleep & { date: string }) | null
  steps: DaySteps | null
  importsToConfirm: string[]
  weightCount: number
  lastMeasureDate: string | null
  expenditure: ExpenditureContext | null
  hasAnyWeight: boolean
  hasAnyMeal: boolean
  // A previsão do peso de hoje (só no dia de hoje e com dados que cheguem).
  weightPrediction: WeightPrediction | null
  offline: boolean // não se sabe o dia (sem rede ou um pedido essencial falhou): «—»
  loadError: 'rede' | 'erro' | null
}

// P1: os dias já vistos, por pessoa e data. Abrir um dia mostra logo o que se
// tinha e atualiza por trás; voltar à app com menos de 30 s não recarrega.
const dayCache = new Map<string, { data: DayData; at: number }>()
const DAY_FRESH_MS = 30_000
const DAY_CACHE_MAX = 14

// P1: o dia num só pedido (day_bundle, migração 20261113000062). Sem a
// função, não se volta a pedi-la até a app recarregar: ficam os pedidos
// separados de antes.
let dayBundleUnavailable = false

type Answer = { data: unknown; error: { message: string } | null; status: number }

// O que o dia lê sempre igual (refeições, treinos, pesagem, véspera, dias,
// gasto, relógio): num só pedido, ou nos separados se a função faltar ou a
// resposta não servir. Devolve as respostas no formato dos pedidos separados.
async function loadDayCore(date: string): Promise<Record<'meals' | 'deleted' | 'workouts' | 'weights' | 'yMeals' | 'tdee' | 'health' | 'days', Answer>> {
  const args = dayBundleArgs(date, Date.now())
  if (!dayBundleUnavailable) {
    const { data, error, status } = await supabase.rpc('day_bundle', args)
    if (dayBundleMissing(error, status)) dayBundleUnavailable = true
    const bundle = error ? null : parseDayBundle(data, date)
    if (bundle) {
      const ok = (rows: unknown): Answer => ({ data: rows, error: null, status })
      return {
        meals: ok(bundle.meals),
        deleted: ok(bundle.deleted),
        workouts: ok(bundle.workouts),
        weights: ok(bundle.weights),
        yMeals: ok(bundle.yesterdayMeals),
        tdee: ok(bundle.tdee != null ? [{ tdee_est: bundle.tdee }] : []),
        health: ok(bundle.health),
        days: ok(bundle.days),
      }
    }
  }
  const yesterday = shiftDate(date, -1)
  const [meals, deleted, workouts, weights, yMeals, tdee, health, days] = await Promise.all([
    supabase.from('meals').select('*').eq('date', date).is('deleted_at', null).order('logged_at'),
    supabase
      .from('meals')
      .select('*')
      .eq('date', date)
      .not('deleted_at', 'is', null)
      .gte('deleted_at', args.p_deleted_since),
    supabase.from('workouts_active').select('*').eq('date', date).order('created_at'),
    supabase.from('weights').select('date,kg,measured_at,created_at').eq('date', date),
    supabase.from('meals').select('*').eq('date', yesterday).is('deleted_at', null).order('logged_at'),
    supabase
      .from('days')
      .select('tdee_est')
      .lt('date', date)
      .not('tdee_est', 'is', null)
      .order('date', { ascending: false })
      .limit(1),
    // O relógio (Garmin via intervals.icu) num só pedido: o sono da noite que
    // acabou neste dia e das três antes, e os passos do dia e dos 30 antes.
    supabase
      .from('health_daily')
      .select('*')
      .lte('date', date)
      .gte('date', args.p_health_from)
      .order('date', { ascending: false }),
    // Os dias desta semana até este (o plano base de cada um e a semana até
    // agora) e o de ontem («Foi tudo?»).
    supabase.from('days').select('*').gte('date', args.p_days_from).lte('date', date),
  ])
  return { meals, deleted, workouts, weights, yMeals, tdee, health, days }
}

// A previsão do peso (só hoje): as pesagens dos 7 dias até ontem, as
// refeições contadas de ontem e dos 7 dias antes, e os treinos de força de
// ontem (o nome do favorito fica no treino ao ligá-lo). Um pedido que falhe:
// sem previsão.
async function loadPredictionRows(date: string) {
  const yesterday = shiftDate(date, -1)
  const [weights, meals, workouts] = await Promise.all([
    supabase.from('weights').select('date,kg').gte('date', shiftDate(yesterday, -(SLOPE_DAYS - 1))).lt('date', date),
    supabase
      .from('meals_counted')
      .select('date,kcal,carbs,status,tags,items,order_people')
      .gte('date', shiftDate(yesterday, -TREND_DAYS))
      .lt('date', date),
    supabase.from('workouts_active').select('name,type').eq('date', yesterday).eq('type', 'strength'),
  ])
  if (weights.error || meals.error || workouts.error) return null
  return {
    weights: (weights.data ?? []).map((w) => ({ date: w.date as string, kg: Number(w.kg) })),
    meals: (meals.data ?? []) as PredictionMeal[],
    workouts: (workouts.data ?? []) as { name: string | null; type: string }[],
  }
}

function dayCacheKey(date: string): string {
  return `${activeUserId() ?? ''}:${date}`
}

function rememberDay(key: string, data: DayData) {
  dayCache.delete(key)
  dayCache.set(key, { data, at: Date.now() })
  while (dayCache.size > DAY_CACHE_MAX) dayCache.delete(dayCache.keys().next().value!)
}

// Os dados mudaram: tudo o que está guardado fica por recarregar (mas
// continua a aparecer enquanto isso).
function staleDays() {
  for (const entry of dayCache.values()) entry.at = 0
}

const WORKOUT_ICON = { bike: 'bike', strength: 'dumbbell', other: 'walk' } as const
// Os botões dos cartões (próximo passo e pessoa nova), sempre do mesmo
// tamanho e letra: o principal é laranja nos passos da comida (bg-eat) e
// preto nos outros (bg-cta), como na decisão 93; «Agora não»/«Saltar» é texto.
const STEP_PRIMARY = 'flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 text-[1rem] font-semibold'
const STEP_EAT = `${STEP_PRIMARY} bg-eat text-bg`
const STEP_CTA = `${STEP_PRIMARY} bg-cta text-on-cta`
const STEP_SECONDARY = 'flex min-h-12 items-center justify-center gap-2 rounded-xl bg-surface2 px-3 text-[0.9375rem]'
const STEP_LATER = 'min-h-11 px-3 text-[0.9375rem] text-dim'
const GAP_SLOTS: Slot[] = ['pequeno_almoco', 'almoco', 'jantar']

// A foto da refeição; registada de uma favorita sem foto (a foto foi junta
// depois), a da favorita.
function mealThumb(meal: Meal, favorites: Favorite[]): string | null {
  const own = meal.thumb_paths?.[0] ?? meal.photo_path
  if (own) return own
  return meal.favorite_id ? (favorites.find((f) => f.id === meal.favorite_id)?.photo_path ?? null) : null
}

function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number) as [number, number]
  return h * 60 + m
}

// A noite deste dia e, se faltar, a última registada nos 3 dias antes.
function pickNights(date: string, rows: (Partial<NightSleep> & { date: string })[]) {
  const withSleep = rows.filter((r) => hasSleep(r)) as (NightSleep & { date: string })[]
  const tonight = withSleep.find((r) => r.date === date) ?? null
  return { sleep: tonight, lastNight: tonight ? null : (withSleep.find((r) => r.date < date) ?? null) }
}

export default function Hoje() {
  const profile = useReadyProfile()
  useAutoSync()
  // H9: quantos «Qual foi?» há (o componente carrega-os; a fila decide se aparece).
  const [qualFoiCount, setQualFoiCount] = useState(0)
  const { update } = useProfile()
  const params = useParams<{ date?: string }>()
  const [, navigate] = useLocation()
  const sheet = useSheet()
  const toast = useToast()
  const now = new Date()
  const today = nutritionalDay(now, profile.nutrition_day_cutoff_hour)
  const date = params.date && params.date <= today ? params.date : today
  // A lista do dia: linhas que mudam de hora deslizam, as apagadas saem e as
  // repostas voltam ao mesmo sítio (lib/movimento-lista.ts).
  const listRef = useRef<HTMLDivElement>(null)
  useListMotion(listRef, date)
  const isToday = date === today
  const [data, setData] = useState<DayData | null>(null)
  const [planOpen, setPlanOpen] = useState(false)
  const [showDeleted, setShowDeleted] = useState(false)
  const captures = useCaptures()
  // Refeições com «Tentar outra vez» em curso (mostram «A analisar…» já).
  const [tapped, setRetrying] = useState<Set<string>>(new Set())
  // E as que o telemóvel está a tentar outra vez sozinho (lib/analise-auto.ts).
  const autoRetrying = useAutoRetrying()
  const retrying = useMemo(() => new Set([...tapped, ...autoRetrying]), [tapped, autoRetrying])
  // Sobe a cada pergunta pelo estado das fotos a analisar (sem recarregar o dia).
  const [pollTick, setPollTick] = useState(0)
  // Só a resposta do último pedido conta: ao mudar de dia depressa, a de um
  // dia anterior pode chegar depois.
  const loads = useRef(0)
  // H2: um pedido essencial falhou e ficaram os dados de antes.
  const [refreshFailed, setRefreshFailed] = useState(false)

  // `force`: os dados mudaram (recarrega sempre). Sem ele (voltar à app, abrir
  // o dia), não recarrega se o último carregamento tem menos de 30 s (P1).
  const load = useCallback(async (force = true) => {
    const key = dayCacheKey(date)
    const cached = dayCache.get(key)
    if (!force && cached && Date.now() - cached.at < DAY_FRESH_MS) return
    const request = ++loads.current
    const yesterday = shiftDate(date, -1)
    const calendarToday = localCalendarDate()
    const [
      {
        meals: { data: meals, error: mealsError, status: mealsStatus },
        deleted: { data: deleted },
        workouts: { data: workouts, error: workoutsError, status: workoutsStatus },
        weights: { data: weights },
        yMeals: { data: yMeals, error: yMealsError, status: yMealsStatus },
        tdee: { data: tdeeData },
        health: { data: health },
        days: { data: dayRows, error: daysError, status: daysStatus },
      },
      { data: favorites },
      { data: todayWeights },
      { count: weightCount },
      { count: mealCount },
      { data: imports },
      { data: lastMeasure },
      expenditure,
      diet,
      predictionRows,
    ] = await Promise.all([
      // Refeições, treinos, pesagem, véspera, dias e relógio (P1: num só pedido).
      loadDayCore(date),
      supabase.from('favorites').select('*').eq('kind', 'meal').eq('archived', false),
      // Pesou-se hoje (dia do calendário): quando é o dia que se vê, serve o pedido de cima.
      calendarToday === date
        ? Promise.resolve({ data: null })
        : supabase.from('weights').select('date').eq('date', calendarToday),
      supabase.from('weights').select('date', { count: 'exact', head: true }),
      supabase.from('meals_counted').select('id', { count: 'exact', head: true }),
      // Prints lidos à espera de «Guardar» (a tabela só existe com a migração 4),
      // até serem guardados ou descartados: nunca contam sozinhos.
      supabase
        .from('workout_imports')
        .select('id')
        .eq('status', 'por_confirmar')
        .order('created_at', { ascending: false })
        .limit(5),
      supabase.from('body_measurements').select('date').order('date', { ascending: false }).limit(1),
      loadExpenditure(profile, mondayOf(date)).catch(() => null),
      // A dieta que segue (migração 10; sem ela fica null).
      loadActiveDiet(),
      // A previsão do peso: só no dia de hoje e fora do modo calmo (que não mostra o peso).
      calendarToday === date && !profile.calm_mode ? loadPredictionRows(date).catch(() => null) : Promise.resolve(null),
    ])
    // H2: sem as refeições, os treinos ou os dias não se sabe o dia. Ficam os
    // dados de antes (com «Não consegui atualizar · Tentar»); sem nada antes,
    // o dia fica «—» em vez de zeros («O teu dia começa aqui» era falso).
    const essential = [
      { error: mealsError, status: mealsStatus },
      { error: workoutsError, status: workoutsStatus },
      { error: yMealsError, status: yMealsStatus },
      { error: daysError, status: daysStatus },
    ].find((r) => r.error != null)
    if (essential) {
      if (request !== loads.current) return
      const previous = dayCache.get(key)?.data
      if (previous) {
        setData(previous)
        setRefreshFailed(true)
        return
      }
    }
    const tdeeRows = tdeeData as { tdee_est: number | null }[] | null
    const mealRows = (meals ?? []) as (Meal & { created_at: string })[]
    const favoriteRows = (favorites ?? []) as Favorite[]
    const photos = await signedUrls(
      mealRows.map((m) => mealThumb(m, favoriteRows)).filter((p): p is string => !!p),
    )
    if (request !== loads.current) return
    const yesterdayRows = (yMeals ?? []) as Meal[]
    const yesterdayCounted = yesterdayRows.filter((m) => m.status === 'ok' || m.status === 'por_rever')
    const allDays = (dayRows ?? []) as (WeekSoFarDay & {
      base_kcal?: number | null
      kcal_out_est?: number | null
      flags?: unknown
    })[]
    const dayRow = allDays.find((d) => d.date === date)
    const yDay = allDays.find((d) => d.date === yesterday)
    const healthRows = (health ?? []) as (Partial<NightSleep> & { date: string; steps?: number | null; treadmill_km?: number | string | null })[]
    const dayWeights = ((weights ?? []) as WeightRow[]).map((w) => ({ ...w, kg: Number(w.kg) }))
    const latestTdee = tdeeRows?.[0]?.tdee_est != null ? Number(tdeeRows[0].tdee_est) : null
    const next: DayData = {
      date,
      meals: mealRows,
      deleted: (deleted ?? []) as Meal[],
      workouts: (workouts ?? []) as Workout[],
      weights: dayWeights,
      yesterday: {
        meals: yesterdayCounted.length,
        kcal: yesterdayCounted.reduce((a, m) => a + Number(m.kcal), 0),
        uncounted: yesterdayRows.filter((m) => m.status !== 'ok' && m.status !== 'por_rever'),
        flags: Array.isArray(yDay?.flags) ? (yDay.flags as string[]) : [],
      },
      dayBase: dayRow?.base_kcal != null ? Number(dayRow.base_kcal) : null,
      dayOut:
        dayRow?.kcal_out_est != null && Number.isFinite(Number(dayRow.kcal_out_est)) ? Number(dayRow.kcal_out_est) : null,
      flags: Array.isArray(dayRow?.flags) ? (dayRow.flags as string[]) : [],
      week: allDays.filter((d) => d.date >= mondayOf(date)),
      latestTdee,
      favorites: favoriteRows,
      diet,
      photos,
      weighedToday: calendarToday === date ? dayWeights.length > 0 : (todayWeights ?? []).length > 0,
      importsToConfirm: (imports ?? []).map((i) => i.id as string),
      weightCount: weightCount ?? 0,
      lastMeasureDate: (lastMeasure?.[0]?.date as string | undefined) ?? null,
      ...pickNights(
        date,
        healthRows.filter((r) => r.date >= shiftDate(date, -3)),
      ),
      steps: daySteps(healthRows, date, profile.height_cm),
      expenditure,
      hasAnyWeight: (weightCount ?? 0) > 0,
      hasAnyMeal: (mealCount ?? 0) > 0,
      weightPrediction: predictionRows
        ? predictWeight({
            today: date,
            weights: predictionRows.weights,
            meals: predictionRows.meals,
            tdee: latestTdee ?? (profile.expected_tdee || null),
            yesterdayWorkouts: predictionRows.workouts,
          })
        : null,
      offline: essential != null,
      loadError:
        essential == null
          ? null
          : isTransientFailure({ message: essential.error?.message, status: essential.status })
            ? 'rede'
            : 'erro',
    }
    setData(next)
    setRefreshFailed(false)
    // Um dia que não se conseguiu ler não fica guardado.
    if (!essential) rememberDay(key, next)
  }, [date])

  // Ao abrir um dia já visto, aparece logo o que se tinha e atualiza por trás.
  useEffect(() => {
    const cached = dayCache.get(dayCacheKey(date))
    if (cached) setData(cached.data)
    setRefreshFailed(false)
    void load(false)
  }, [load])

  // Os dados mudaram (uma folha gravou, a fila enviou uma foto) ou a app
  // voltou ao primeiro plano: uma só recarga ~300 ms depois da última (3
  // fotos da fila a sair eram 3 recargas completas; P1).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let forced = false
    const schedule = (force: boolean) => {
      forced = forced || force
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        const f = forced
        forced = false
        void load(f)
      }, 300)
    }
    const offData = onDataChanged(() => {
      // Os outros dias guardados também podem ter mudado: ficam para recarregar.
      staleDays()
      schedule(true)
    })
    const onVisible = () => {
      if (!document.hidden) schedule(false)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      if (timer) clearTimeout(timer)
      offData()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  // Fotos a analisar: pergunta só pelo estado delas de 3 em 3 s (de 15 em 15 s
  // depois de 2 min) e recarrega o dia quando alguma muda; as que pararam de
  // vez (com «Tentar») já não se perguntam. Uma análise que parou (o servidor
  // soltou-a depois de a IA demorar, ou a função morreu) pede outra tentativa
  // sozinha, também a de ontem e ao abrir a app mais tarde (até 12 h; regras
  // em rules/analise.ts, pedidos em lib/analise-auto.ts). Uma divisão do
  // «Também para …» («A meias») aplica-se logo a seguir à análise: até a
  // partilha acabar (`share_with` fica vazio), pergunta também por essas, para
  // as kcal da tua parte aparecerem sem reabrir.
  useEffect(() => {
    const now = Date.now()
    const analysing = [...(data?.meals ?? []), ...(data?.yesterday.uncounted ?? [])].filter((m) => m.status === 'a_analisar')
    const splitting = (data?.meals ?? []).filter(
      (m) =>
        (m.status === 'ok' || m.status === 'por_rever') &&
        (m.share_with?.length ?? 0) > 0 &&
        m.share_split != null &&
        now - Date.parse(m.analysis_started_at ?? m.created_at) < 5 * 60_000,
    )
    if (analysing.length === 0 && splitting.length === 0) return
    for (const meal of analysing) retryIfDue(meal, now)
    const watched = [...analysing.filter((m) => !analysisStuck(m, now, retryContext(m.id))), ...splitting]
    const oldest = Math.min(...watched.map((m) => Date.parse(m.created_at)))
    // `share_with` só se pede quando a refeição o trouxe (sem a migração não há).
    const columns: string = `id,status,analysis_started_at,analysis_attempts${splitting.length ? ',share_with' : ''}`
    let alive = true
    const timer =
      watched.length > 0
        ? setTimeout(async () => {
            // Em segundo plano não pergunta, mas a volta continua (antes
            // parava aqui de vez, e só voltar à app a recomeçava).
            if (document.hidden) return setPollTick((t) => t + 1)
            const { data: rows, error } = await supabase
              .from('meals')
              .select(columns)
              .in('id', watched.map((m) => m.id))
            if (!alive) return
            // Sem resposta (rede): pergunta outra vez na próxima volta.
            if (error) return setPollTick((t) => t + 1)
            const list = (rows ?? []) as unknown as (Pick<Meal, 'id' | 'status' | 'analysis_started_at' | 'analysis_attempts'> & {
              share_with?: string[] | null
            })[]
            const changed = watched.some((m) => {
              const row = list.find((r) => r.id === m.id)
              return (
                !row ||
                row.status !== m.status ||
                row.analysis_started_at !== m.analysis_started_at ||
                row.analysis_attempts !== m.analysis_attempts ||
                (splitting.includes(m) && (row.share_with?.length ?? 0) === 0)
              )
            })
            if (changed) void load(true)
            else setPollTick((t) => t + 1)
          }, now - oldest > 120_000 ? 15_000 : 3_000)
        : null
    // A rede voltou: a análise parada sem rede (com «Tentar») pede-se já.
    const onOnline = () => setPollTick((t) => t + 1)
    window.addEventListener('online', onOnline)
    return () => {
      alive = false
      if (timer) clearTimeout(timer)
      window.removeEventListener('online', onOnline)
    }
  }, [data, load, pollTick])

  const pickDay = (picked: string) => navigate(picked === today ? '/hoje' : `/hoje/${picked}`)

  // Ao mudar de dia, os números do dia anterior não ficam por baixo da data nova.
  if (!data || data.date !== date) {
    return (
      <div className="space-y-4 pt-1">
        <WeekStrip selected={date} today={today} onPick={pickDay} />
        <p className="pt-8 text-center text-[0.9375rem] text-dim">A carregar…</p>
      </div>
    )
  }

  // Só contam as refeições analisadas (ok e por rever); as outras avisam.
  const counted = data.meals.filter((m) => m.status === 'ok' || m.status === 'por_rever')
  const kcalIn = counted.reduce((acc, m) => acc + Number(m.kcal), 0)
  const proteinIn = counted.reduce((acc, m) => acc + Number(m.protein), 0)
  const carbsIn = counted.reduce((acc, m) => acc + Number(m.carbs), 0)
  const fatIn = counted.reduce((acc, m) => acc + Number(m.fat), 0)
  const nowMs = Date.now()
  // Parada de vez: sem tentativa automática (3.ª tentativa, mais de 12 h, sem
  // rede ou pedidos do telemóvel que não chegam ao servidor).
  const stuckNow = (m: Meal) => analysisStuck(m, nowMs, retryContext(m.id))
  const errorMeals = data.meals.filter((m) => !retrying.has(m.id) && (m.status === 'erro' || stuckNow(m)))
  const limitMeals = data.meals.filter((m) => m.status === 'sem_analise')
  const reviewMeals = data.meals.filter((m) => m.status === 'por_rever')
  // Uma captura sem dia escolhido fica no dia nutricional da hora da foto (ou
  // de quando foi registada), não no dia de hoje.
  const localCaptures = captures.filter(
    (c) => (c.date ?? nutritionalDay(new Date(c.taken_at ?? c.created_at), profile.nutrition_day_cutoff_hour)) === date,
  )
  const stillCounting =
    data.meals.filter((m) => m.status === 'a_analisar' && !stuckNow(m)).length +
    localCaptures.filter((c) => c.state === 'pendente').length
  // Regra 2 ao vivo: a meta do dia sobe com o treino. Regra 7: na semana de
  // pausa da dieta, a meta é o gasto estimado (ou a fórmula + treino), fixa. Um dia passado
  // usa o plano base desse dia (mudar o plano não reescreve os dias antigos).
  // Um treino partido em dois pelo relógio aparece (e conta) como um.
  const workoutKcals = mergeSessions(data.workouts).map((w) => ({
    workout: w,
    kcal: storedExerciseKcal([
      {
        type: w.type,
        minutes: w.minutes,
        watts: w.watts,
        deviceCalories: w.raw?.calories ?? null,
        kcal_est: w.kcal_est,
      },
    ]),
  }))
  const kcalExercise = workoutKcals.reduce((acc, w) => acc + w.kcal, 0)
  const maintenance =
    profile.maintenance_enabled !== false &&
    profile.maintenance_anchor != null &&
    isMaintenanceWeek(profile.maintenance_anchor, date)
  const dayBase = isToday ? profile.base_kcal : (data.dayBase ?? profile.base_kcal)
  // Sem gasto medido, a fórmula da pessoa mais o treino médio (K5), como no fecho.
  const plan = maintenance
    ? maintenanceTarget(
        data.latestTdee,
        data.expenditure ? data.expenditure.formula + data.expenditure.avgTraining : null,
      )
    : dayBase + kcalExercise
  const left = plan - kcalIn
  // O que se mostra: Plano − Comido com os números já arredondados (K16).
  const leftShown = kcalLeftShown(plan, kcalIn)
  // Gasto de hoje (só para mostrar): base sem treino + treino do dia. Um dia
  // passado usa o guardado pelo fecho, como o Balanço (K9): recalculado aqui,
  // com os pesos e o perfil de hoje, podia trocar o veredicto na margem.
  const outToday =
    !isToday && data.dayOut != null
      ? data.dayOut
      : data.expenditure
        ? kcalOut(data.expenditure.base, kcalExercise)
        : null
  const underSpend = outToday != null ? kcalIn < outToday : data.latestTdee != null && kcalIn < data.latestTdee
  // Contra o plano, com a regra do Balanço (decisões 289, 301 e 309): até 100
  // kcal acima é «no alvo» (sem âmbar), acima disso âmbar e, acima do gasto, o
  // vermelho do grave. `over` passa a querer dizer «acima do alvo».
  const state = planState(kcalIn, plan, outToday ?? data.latestTdee)
  const over = state === 'acima_alvo' || state === 'acima_gasto'
  const grave = state === 'acima_gasto'
  const inMargin = state === 'no_alvo'
  const proteinOk = proteinReached(proteinIn, profile.protein_g)
  // A semana até agora (só hoje): dias completos desde segunda mais hoje.
  const week = isToday ? weekSoFar(data.week, today, plan, kcalIn) : null
  const weekText =
    week == null
      ? null
      : Math.abs(week.diff) < 50
        ? 'certa com o plano'
        : `${fmtKcal(Math.abs(week.diff))} kcal ${week.diff > 0 ? 'abaixo' : 'acima'} do plano`
  const yesterdayComplete = isDayComplete({
    mealCount: data.yesterday.meals,
    kcalIn: data.yesterday.kcal,
    manuallyClosed: data.yesterday.flags.includes('dia_fechado'),
    missingSomething: data.yesterday.flags.includes('faltou_algo'),
    uncountedMeals: data.yesterday.uncounted.length,
  })
  // Um dia passado: as fotos ainda sem números, se ficou completo (regra 5)
  // e, incompleto e sem resposta, a pergunta «Foi tudo neste dia?».
  const uncountedMeals = data.meals.length - counted.length + localCaptures.length
  const dayComplete = isDayComplete({
    mealCount: counted.length,
    kcalIn,
    manuallyClosed: data.flags.includes('dia_fechado'),
    missingSomething: data.flags.includes('faltou_algo'),
    uncountedMeals,
  })
  const askDay =
    !data.offline &&
    askPastDay({ date, today, meals: counted.length, kcalIn, uncounted: uncountedMeals, flags: data.flags })
  // Sem rede não se sabe o que já se comeu: «—» em vez de zeros.
  const unknown = data.offline

  const clock = lisbonClock(now)
  const minutesOfDay = clock.hour * 60 + clock.minute
  const nudges = (profile.nudge_state ?? {}) as NudgeState
  // Sem rede os cartões não têm dados (e pesar ou medir precisa de rede).
  const step: NextStepId | null = isToday && !data.offline
    ? nextStep({
        today,
        minutesOfDay,
        weighedToday: data.weighedToday,
        yesterdayMeals: data.yesterday.meals,
        yesterdayAnswered:
          data.yesterday.flags.includes('dia_fechado') || data.yesterday.flags.includes('faltou_algo'),
        yesterdayComplete,
        yesterdayUncounted: data.yesterday.uncounted.length,
        mealsToday: counted.length,
        kcalToday: kcalIn,
        planKcal: plan,
        proteinToday: proteinIn,
        proteinTarget: profile.protein_g,
        mealsWithError: errorMeals.length,
        mealsOverLimit: limitMeals.length,
        mealsToReview: reviewMeals.length,
        workoutsToConfirm: data.importsToConfirm.length,
        measureDaysSince: daysSinceMeasure(data.lastMeasureDate, today),
        measureIntervalDays: profile.measure_interval_days ?? 14,
        weighings: data.weightCount,
        nudges,
      })
    : null
  // As que fecham a proteína sem passar das calorias que faltam.
  const proteinFavorites = proteinPicks(data.favorites, left)

  const hints = profile.dismissed_hints ?? []

  // Linha de lacuna: no máximo 1, só com um favorito habitual para esse momento.
  const nowSlot = slotOf(now)
  const gapFavorite =
    isToday &&
    GAP_SLOTS.includes(nowSlot) &&
    !hints.includes('lacuna') &&
    !data.diet &&
    minutesOfDay > minutesOf(SLOT_TIME[nowSlot]) + 30 &&
    !data.meals.some((m) => slotOf(new Date(m.logged_at)) === nowSlot)
      ? (data.favorites
          .filter((f) => f.default_slot === nowSlot)
          .sort((a, b) => b.use_count - a.use_count)[0] ?? null)
      : null

  async function retry(mealId: string) {
    setRetrying((prev) => new Set(prev).add(mealId))
    await retryAnalysis(mealId, toast)
    setRetrying((prev) => {
      const next = new Set(prev)
      next.delete(mealId)
      return next
    })
  }

  async function dismiss(id: NextStepId) {
    await update({ nudge_state: dismissNudge(nudges, id, today) as Record<string, unknown> })
  }

  async function dismissHint(hint: string) {
    await update({ dismissed_hints: [...hints, hint] })
  }

  // «Descartar» apaga a foto deste telemóvel: com Anular.
  async function discard(capture: CaptureEntry) {
    await discardCapture(capture.client_id)
    toast('Foto descartada', [{ label: 'Anular', run: () => restoreCapture(capture) }])
  }

  type Entry = { at: string; key: string; node: React.ReactNode }
  const entries: Entry[] = []
  // Sem sono desta noite (não dormiu com o relógio): diz qual foi a última.
  if (!data.sleep && data.lastNight) {
    const last = data.lastNight
    entries.push({
      at: `${date}T00:00:00Z`,
      key: 'sono',
      node: (
        <div className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 opacity-80">
          <span className="w-12 shrink-0 font-display text-[0.9375rem] font-semibold tracking-[0.04em] text-dim uppercase">
            Noite
          </span>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-dashed border-line text-dim">
            <Icon name="moon" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[1rem] font-semibold">Sem registo esta noite</span>
            <span className="block truncate text-[0.875rem] text-dim">
              Última: {last.date === shiftDate(date, -1) ? 'ontem' : weekdayShort(last.date)}
              {last.sleep_minutes != null ? `, ${fmtSleep(last.sleep_minutes)}` : ''}
              {sleepDetail(last) ? `, ${sleepDetail(last)}` : ''}
            </span>
          </span>
        </div>
      ),
    })
  }
  // O sono da noite abre o dia (antes da pesagem e das refeições).
  if (data.sleep) {
    const night = data.sleep
    entries.push({
      at: `${date}T00:00:00Z`,
      key: 'sono',
      node: (
        <div className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-2">
          <span className="w-12 shrink-0 font-display text-[0.9375rem] font-semibold tracking-[0.04em] text-dim uppercase">
            Noite
          </span>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-surface2 text-dim">
            <Icon name="moon" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[1rem] font-semibold">Sono</span>
            <span className={`block truncate text-[0.875rem] ${poorNight(night) ? 'text-attn' : 'text-dim'}`}>
              {sleepDetail(night) || 'do relógio'}
            </span>
          </span>
          {night.sleep_minutes != null && (
            <span className="num shrink-0 text-[1.375rem]">{fmtSleep(night.sleep_minutes)}</span>
          )}
        </div>
      ),
    })
  }
  // Os passos fecham o dia (hoje, até agora): os do relógio e os da
  // passadeira contra a média. Hoje aparece sempre, para juntar a passadeira.
  if (data.steps || isToday) {
    entries.push({
      at: isToday ? new Date().toISOString() : `${date}T23:59:59Z`,
      key: 'passos',
      node: <PassosDia date={date} isToday={isToday} steps={data.steps} heightCm={profile.height_cm ?? null} />,
    })
  }
  for (const w of data.weights) {
    const at = w.measured_at ?? w.created_at ?? `${w.date}T07:00:00Z`
    entries.push({
      at,
      key: `w-${w.date}`,
      node: (
        <button
          onClick={() => sheet.open('peso', { data: w.date, valor: fmt1(w.kg) })}
          className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 text-left"
        >
          <span className="w-12 shrink-0 font-display text-[1.0625rem] font-semibold text-dim tabular-nums">{timeOf(at)}</span>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-surface2 text-body">
            <Icon name="scale" />
          </span>
          <span className="flex-1 text-[1rem] font-semibold">Peso</span>
          <span className="num text-[1.375rem] text-body">
            {profile.calm_mode ? '✓' : `${fmt1(w.kg)} kg`}
          </span>
        </button>
      ),
    })
  }
  // A primeira foto a analisar oferece o aviso de quando acabar.
  const firstPending = data.meals.find(
    (m) => !retrying.has(m.id) && m.status === 'a_analisar' && !stuckNow(m),
  )?.id
  for (const meal of data.meals) {
    const slot = meal.slot ?? slotOf(new Date(meal.logged_at))
    const fresh = Date.now() - Date.parse(meal.created_at) < 60_000
    const thumbPath = mealThumb(meal, data.favorites)
    const thumb = thumbPath ? data.photos[thumbPath] : null
    const fromFavorite = meal.input_type === 'favorite' && meal.raw_text
    const title = fromFavorite ? meal.raw_text! : SLOT_LABEL[slot]
    const analysed = meal.status === 'ok' || meal.status === 'por_rever'
    const isRetrying = retrying.has(meal.id)
    const stuck = !isRetrying && stuckNow(meal)
    const failed = !isRetrying && (meal.status === 'erro' || stuck)
    const pending = isRetrying || (meal.status === 'a_analisar' && !stuck)
    // Partilhada por outra pessoa da casa: diz de quem é e, por rever, leva
    // a confirmar a porção (a qualquer hora, não só no Rever da noite).
    const from = analysed ? sharedFrom(meal.note) : null
    // Um pedido de entrega para 2 ainda por dividir diz-se logo na linha.
    const order = analysed ? orderSplitHint(meal) : null
    const subtitle = isRetrying
      ? 'A analisar outra vez…'
      : meal.status === 'erro'
        ? (splitStoredError(meal.analysis_error).message ?? 'Não consegui analisar')
        : stuck
          ? (splitStoredError(meal.analysis_error).message ?? 'Parou a meio')
          : meal.status === 'a_analisar'
            ? 'A analisar…'
            : meal.status === 'sem_analise'
              ? 'Sem análise (limite da IA)'
              : fromFavorite
                ? SLOT_LABEL[slot]
                : `${from ? `de ${from}: ` : ''}${order ? `Pedido para ${order}: ` : ''}${meal.items.map((i) => i.name).join(', ')}`
    entries.push({
      at: meal.logged_at,
      key: `m-${meal.id}`,
      node: (
        <div>
          <div className="flex items-center">
            <button
              onClick={() => sheet.open('refeicao', { id: meal.id })}
              className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 py-1 text-left"
            >
              <span className="w-12 shrink-0 font-display text-[1.0625rem] font-semibold text-dim tabular-nums">{timeOf(meal.logged_at)}</span>
              {thumb ? (
                <img
                  loading="lazy"
                  decoding="async"
                  src={thumb}
                  alt=""
                  className={`h-12 w-12 shrink-0 rounded-xl object-cover ${pending ? 'animate-pulse' : ''} ${failed ? 'opacity-60' : ''}`}
                />
              ) : (
                <span
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${
                    failed ? 'border-[1.5px] border-dashed border-eat text-eat' : 'bg-surface2 text-dim'
                  } ${pending ? 'animate-pulse' : ''}`}
                >
                  <Icon name={failed ? 'alert' : meal.input_type === 'barcode' ? 'barcode' : 'plate'} />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[1rem] font-semibold">
                  {title}
                  {meal.favorite_id && <span className="ml-1 text-attn">★</span>}
                </span>
                <span
                  className={`block truncate text-[0.875rem] ${failed ? 'text-eat' : meal.status === 'sem_analise' ? 'text-attn' : 'text-dim'}`}
                >
                  {subtitle}
                </span>
              </span>
              {analysed && (
                <span className="num flex shrink-0 items-center gap-1.5 text-[1.375rem]">
                  {meal.status === 'por_rever' && (
                    <span className="h-2 w-2 rounded-full bg-attn" aria-label="por confirmar" />
                  )}
                  {meal.is_estimate ? '≈ ' : ''}
                  {fmtKcal(Number(meal.kcal))}
                </span>
              )}
            </button>
            {failed && (
              <button
                onClick={() => void retry(meal.id)}
                aria-label="Tentar outra vez"
                className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-eat/50 px-3 font-display text-[0.9375rem] font-semibold tracking-[0.04em] text-eat uppercase"
              >
                <Icon name="retry" size={18} />
                Tentar
              </button>
            )}
            {pending && !isRetrying && (
              <button
                onClick={() => sheet.open('nota', { id: meal.id })}
                className="min-h-11 shrink-0 rounded-xl px-3 text-[0.8125rem] text-eat"
              >
                ＋ Nota
              </button>
            )}
          </div>
          {from && meal.status === 'por_rever' && (
            <button
              onClick={() => sheet.open('rever', { id: meal.id })}
              className="-my-1.5 ml-[72px] flex min-h-11 items-center text-[0.875rem] text-eat"
            >
              Confirma a tua porção
            </button>
          )}
          {fresh && analysed && (
            <p className="pl-[72px] text-[0.8125rem] text-dim">
              acabado de registar.{' '}
              <button
                className="inline-flex min-h-11 items-center text-eat"
                onClick={() => void runBusy('A anular…', () => deleteMeal(meal.id, toast))}
              >
                Anular
              </button>
            </p>
          )}
          {meal.id === firstPending && <AvisarAnalise className="-mt-1 pl-[72px]" />}
        </div>
      ),
    })
  }
  // Capturas que ainda não chegaram ao servidor (sem rede ou a enviar).
  for (const capture of localCaptures) {
    entries.push({
      at: capture.taken_at ?? capture.created_at,
      key: `c-${capture.client_id}`,
      node: (
        <div className="flex min-h-14 items-center gap-3 px-2 py-1">
          <span className="w-12 shrink-0 font-display text-[1.0625rem] font-semibold text-dim tabular-nums">
            {timeOf(capture.taken_at ?? capture.created_at)}
          </span>
          {capture.preview ? (
            <img loading="lazy" decoding="async" src={capture.preview} alt="" className="h-12 w-12 shrink-0 animate-pulse rounded-xl object-cover" />
          ) : (
            <span className="flex h-12 w-12 shrink-0 animate-pulse items-center justify-center rounded-xl bg-surface2 text-dim">
              <Icon name="pencil" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[1rem] font-semibold">{capture.text ?? 'Foto'}</span>
            <span className={`block truncate text-[0.875rem] ${capture.state === 'erro' ? 'text-eat' : 'text-dim'}`}>
              {capture.state === 'erro'
                ? (capture.error ?? 'Não consegui enviar.')
                : !navigator.onLine
                  ? 'À espera de rede, fica guardada'
                  : (capture.attempts ?? 0) > 0
                    ? (capture.error ?? RETRY_TEXT)
                    : 'A enviar…'}
            </span>
          </span>
          {(capture.state === 'erro' || (capture.attempts ?? 0) > 0) && (
            <span className="flex shrink-0 gap-1">
              <button onClick={() => void retryCapture(capture.client_id)} className="min-h-11 px-2 text-[0.8125rem] text-eat">
                Tentar
              </button>
              <button onClick={() => void discard(capture)} className="min-h-11 px-2 text-[0.8125rem] text-dim">
                Descartar
              </button>
            </span>
          )}
        </div>
      ),
    })
  }
  for (const { workout, kcal } of workoutKcals) {
    entries.push({
      at: workout.started_at ?? workout.created_at,
      key: `t-${workout.id}`,
      node: (
        <button
          onClick={() =>
            sheet.open('confirmar-treino', {
              id: workout.id,
              ...(workout.parts.length > 1 ? { partes: workout.parts.map((p) => p.id).join(',') } : {}),
            })
          }
          className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 text-left"
        >
          <span className="w-12 shrink-0 font-display text-[1.0625rem] font-semibold text-dim tabular-nums">
            {timeOf(workout.started_at ?? workout.created_at)}
          </span>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-burn text-bg">
            <Icon name={WORKOUT_ICON[workout.type]} size={26} />
          </span>
          <span className="flex-1 text-[1rem] font-semibold">
            {workoutTitle(workout)}
            {workout.minutes != null && `, ${workout.minutes} min`}
            {workout.distance_km != null && `, ${String(workout.distance_km).replace('.', ',')} km`}
          </span>
          {kcal > 0 && (
            <span className="num shrink-0 text-[1.375rem] text-burn">
              {workout.kcal_estimated ? '≈ ' : ''}+{fmtKcal(kcal)}
            </span>
          )}
        </button>
      ),
    })
  }
  entries.sort((a, b) => a.at.localeCompare(b.at))
  // O sono e os passos sozinhos não contam como dia registado: continua o
  // convite a começar.
  const watchOnly = entries.filter((e) => e.key === 'sono' || e.key === 'passos')
  const empty = watchOnly.length === entries.length
  // H9: um só cartão de ação entre o cartão do plano e a lista do dia.
  const actionCard = hojeActionCard({
    isToday,
    offline: data.offline,
    askPastDay: askDay,
    missingMarked: data.flags.includes('faltou_algo'),
    step,
    qualFoi: qualFoiCount,
    monthReady: monthBanner(today, hints) != null,
    hasAnyWeight: data.hasAnyWeight,
    hasAnyMeal: data.hasAnyMeal,
    dismissedHints: hints,
    dayEmpty: empty,
  })

  return (
    <div className="pc-colunas space-y-4 pt-1">
      <div className="pc-toda">
        <WeekStrip selected={date} today={today} onPick={pickDay} />
      </div>

      {data.offline && (
        <div
          className="flex items-center gap-2 rounded-xl border border-attn/50 bg-attn/10 py-1 pr-1 pl-3 text-[0.9375rem]"
          role="status"
        >
          <p className="flex-1 py-1">
            {data.loadError === 'erro'
              ? 'Não consegui carregar o dia.'
              : 'Sem rede: não consigo mostrar o dia. O que registares no ＋ fica guardado e segue quando houver rede.'}
          </p>
          <button
            onClick={() => void runBusy('A carregar…', () => load(true))}
            className="min-h-11 shrink-0 rounded-lg px-3 font-semibold underline"
          >
            Tentar
          </button>
        </div>
      )}
      {/* H2: um pedido falhou ao atualizar; fica o que se tinha (não um dia vazio). */}
      {refreshFailed && !data.offline && (
        <div className="flex items-center gap-2 text-[0.9375rem] text-dim" role="status">
          <p className="flex-1">Não consegui atualizar</p>
          <button
            onClick={() => void runBusy('A atualizar…', () => load(true))}
            className="min-h-11 shrink-0 rounded-lg px-3 font-semibold text-ink underline"
          >
            Tentar
          </button>
        </div>
      )}

      <button
        onClick={() => setPlanOpen(true)}
        className="block w-full rounded-[18px] border border-line bg-surface px-[18px] pt-4 pb-4 text-left"
      >
        <div className="flex items-center justify-between">
          {/* Num dia passado completo, o número grande é o que ficou do plano (o comido está por baixo);
              incompleto, continua a ser o que se comeu (não é «ficaste abaixo» quando faltou registar). */}
          <p className="label">
            {!isToday
              ? !dayComplete || unknown
                ? 'Comeste'
                : grave
                  ? '! Acima do gasto'
                  : over
                    ? 'Passaste o plano'
                    : inMargin
                      ? 'Dia no alvo'
                      : 'Ficaste abaixo do plano'
              : grave && !unknown
                ? '! Acima do gasto'
                : over && !unknown
                  ? 'Passaste o plano'
                  : inMargin && !unknown
                    ? 'No plano'
                    : `${counted.length === 0 || unknown ? 'Podes comer' : 'Podes comer mais'}${stillCounting > 0 && !unknown ? ' cerca de' : ''}`}
          </p>
          <p className="label">Ver o plano</p>
        </div>
        <p className="mt-0.5 flex items-baseline gap-2">
          <span
            className={`num leading-[0.92] ${
              // Sem rede, um traço (mais pequeno: a 96 px parecia uma barra).
              unknown
                ? 'text-[4rem] font-semibold text-dim'
                : inMargin && (isToday || dayComplete)
                  ? // Até 100 kcal acima: o número sem alarme, mais pequeno.
                    'text-[4rem] font-semibold text-ink'
                  : `text-[6rem] font-extrabold ${over && (isToday || dayComplete) ? (grave ? 'text-pain' : 'text-attn') : !isToday ? 'text-ink' : 'text-eat'}`
            } ${isToday && stillCounting && !unknown ? 'opacity-80' : ''}`}
          >
            {unknown ? (
              '—'
            ) : !isToday && !dayComplete ? (
              <NumeroAnimado value={kcalIn} format={fmtKcal} />
            ) : over || inMargin ? (
              <NumeroAnimado value={-leftShown} format={(n) => `+${fmtKcal(n)}`} />
            ) : (
              <NumeroAnimado value={leftShown} format={fmtKcal} />
            )}
          </span>
          <span className="num text-[1.375rem] text-dim">
            {inMargin && !unknown && (isToday || dayComplete) ? 'KCAL, DENTRO DA MARGEM' : 'KCAL'}
          </span>
        </p>
        {isToday && inMargin && !unknown && (
          <p className="mt-1 text-[0.9375rem] text-dim">Até 100 kcal acima do plano, o dia conta como no alvo.</p>
        )}
        {isToday && over && (
          <p className="mt-1 text-[0.9375rem] text-dim">
            {underSpend
              ? 'Mas continuas a comer menos do que gastas.'
              : `A semana conta mais do que o dia.${weekText ? ` Com hoje, a semana está ${weekText}.` : ''}`}
          </p>
        )}
        {stillCounting > 0 && (
          <p className="mt-1 text-[0.875rem] text-dim">
            ainda a contar {stillCounting} {stillCounting === 1 ? 'foto' : 'fotos'}
          </p>
        )}
        {!unknown && (
          <div className="mt-3">
            <Segments
              value={kcalIn}
              max={plan}
              tone="eat"
              label="Comer"
              overStyle={grave ? 'danger' : over ? 'warn' : 'fill'}
            />
          </div>
        )}
        <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-line pt-3">
          {!isToday && !dayComplete && !unknown ? (
            // O comido já é o número grande: aqui fica que o dia não conta (ainda).
            <div>
              <p className="label text-[0.75rem]">Dia</p>
              <p className="pt-1 text-[1.0625rem] leading-tight text-dim">
                {data.flags.includes('faltou_algo') ? 'faltou algo' : 'incompleto'}
              </p>
            </div>
          ) : (
            <div>
              <p className="label text-[0.75rem]">Comido</p>
              <p className={`num text-[1.625rem] leading-tight ${unknown ? 'text-dim' : ''}`}>{unknown ? '—' : fmtKcal(kcalIn)}</p>
            </div>
          )}
          <div>
            <p className="label text-[0.75rem]">Treino</p>
            <p
              className={`num text-[1.625rem] leading-tight ${kcalExercise > 0 && !maintenance && !unknown ? 'text-burn' : 'text-dim'}`}
            >
              {kcalExercise > 0 && !maintenance && !unknown ? `+${fmtKcal(kcalExercise)}` : '—'}
            </p>
          </div>
          <div>
            <p className="label text-[0.75rem]">Plano</p>
            <p className="num text-[1.625rem] leading-tight">{fmtKcal(plan)}</p>
          </div>
        </div>
        <div className="mt-3.5 flex items-baseline justify-between">
          <p className="label text-[0.75rem]">Proteína</p>
          <p className="num text-[1.125rem]">
            {unknown ? '—' : fmtInt(proteinIn)} <span className="text-dim">/ {fmtInt(profile.protein_g)} g</span>
            {proteinOk && !unknown && <span className="text-ok"> ✓</span>}
          </p>
        </div>
        {!unknown && (
          <div className="mt-1.5">
            <Segments
              value={proteinIn}
              max={profile.protein_g}
              count={14}
              height={6}
              tone="protein"
              label="Proteína"
              overStyle="fill"
            />
          </div>
        )}
        {maintenance && (
          <span className="mt-3 inline-block rounded-lg border border-line px-3 py-1 font-display text-[0.8125rem] font-semibold tracking-[0.1em] text-burn uppercase">
            Semana de pausa da dieta
          </span>
        )}
      </button>

      {actionCard === 'foi_tudo' && (
        <div className="space-y-3 rounded-[18px] border border-line bg-surface p-4">
          <p className="text-[1.0625rem]">
            Registaste {counted.length} {counted.length === 1 ? 'refeição' : 'refeições'} ({fmtKcal(kcalIn)}&nbsp;kcal). Foi
            tudo a {fmtDayShort(date)}?
          </p>
          <DayAnswerButtons date={date} today={today} />
        </div>
      )}

      {/* Marcado «faltou algo» (às vezes um toque sem querer): diz-se e volta-se atrás. */}
      {actionCard === 'faltou_algo' && <MissingNote date={date} today={today} />}

      {actionCard === 'mes' && <MesPronto today={today} />}

      {/* Um treino que chegou sozinho: qual foi? (só com plano de treino; decisão 306) */}
      {isToday && !data.offline && (
        <QualFoi today={today} max={1} hidden={actionCard !== 'qual_foi'} onCount={setQualFoiCount} />
      )}

      {(actionCard === 'primeira_pesagem' || actionCard === 'primeira_foto') && (
        <div className="space-y-3 rounded-2xl border border-line p-4">
          {actionCard === 'primeira_pesagem' ? (
            <>
              <p className="text-[1.0625rem] font-semibold">Pesa-te</p>
              <p className="text-[0.9375rem] text-dim">
                De manhã, antes de comer.
              </p>
              <div className="flex gap-2">
                <button onClick={() => sheet.open('peso')} className={`${STEP_CTA} flex-1`}>
                  Pesar
                </button>
                {/* «Saltar» esconde de vez; «Agora não» (próximo passo) só até amanhã. */}
                <button onClick={() => void dismissHint('primeira_pesagem')} className={STEP_LATER}>
                  Saltar
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-[1.0625rem] font-semibold">Fotografa a próxima refeição</p>
              <p className="text-[0.9375rem] text-dim">Toca em + e tira uma foto ao prato. Eu faço as contas.</p>
              <div className="-mt-1 flex justify-end">
                <button onClick={() => void dismissHint('primeira_foto')} className={STEP_LATER}>
                  Saltar
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {step && actionCard === step && (
        <NextStepCard
          id={step}
          yesterdayMeals={data.yesterday.meals}
          yesterdayKcal={data.yesterday.kcal}
          yesterdayUncounted={data.yesterday.uncounted}
          retrying={retrying}
          favorites={proteinFavorites}
          gap={{ protein: Math.max(0, Math.round(profile.protein_g - proteinIn)), kcal: Math.round(left) }}
          onWeigh={() => sheet.open('peso')}
          today={today}
          onFavorite={(fav) => void runBusy('A registar…', () => logFavorite(fav, null, toast))}
          onDismiss={() => void dismiss(step)}
          errorMeals={errorMeals}
          onRetry={(id) => void retry(id)}
          limitMeal={limitMeals[0] ?? null}
          limitAnalysing={limitMeals[0] != null && retrying.has(limitMeals[0].id)}
          reviewCount={reviewMeals.length}
          onOpenMeal={(id) => sheet.open('refeicao', { id })}
          onAnalyse={async (id, body) => {
            // Corre por trás, como «Tentar»: a refeição mostra «A analisar outra vez…».
            if (retrying.has(id)) return
            setRetrying((prev) => new Set(prev).add(id))
            try {
              await postApi('/api/meal/analyse', { meal_id: id, ...body })
            } catch (err) {
              toast(err instanceof Error ? err.message : 'Não consegui analisar.')
            }
            setRetrying((prev) => {
              const next = new Set(prev)
              next.delete(id)
              return next
            })
            emitDataChanged()
          }}
          onReview={() => {
            // Uma só: a folha da refeição (a partilhada, no Rever, que tem a porção).
            const only = reviewMeals.length === 1 ? reviewMeals[0]! : null
            if (only && !sharedFrom(only.note)) sheet.open('refeicao', { id: only.id })
            else sheet.open('rever')
          }}
          onRaiseLimit={() => navigate('/definicoes/avancado')}
          onConfirmWorkout={() => sheet.open('confirmar-treino', { import: data.importsToConfirm[0]! })}
          measureDaysSince={daysSinceMeasure(data.lastMeasureDate, today)}
          onMeasure={() => sheet.open('medidas')}
        />
      )}

      {/* A previsão do peso de hoje: antes da pesagem, o cartão; depois, o previsto e a diferença. */}
      {isToday && data.weightPrediction && (
        <PrevisaoPeso prediction={data.weightPrediction} actualKg={
            [...data.weights].sort((x, y) => (x.measured_at ?? x.created_at ?? '').localeCompare(y.measured_at ?? y.created_at ?? ''))[0]?.kg ??
            null
          } />
      )}


      {empty && watchOnly.length > 0 && (
        <div className="-mx-2 divide-y divide-line/60">
          {watchOnly.map((e) => (
            <div key={e.key}>{e.node}</div>
          ))}
        </div>
      )}
      {empty && data.offline && !isToday ? null : empty ? (
        <div className="space-y-4 rounded-2xl border border-line p-5 text-center">
          <p className="text-[0.9375rem] text-dim">
            {data.offline
              ? data.loadError === 'erro'
                ? 'Não consegui carregar o dia. O que registares no ＋ fica guardado.'
                : 'Sem rede: tira a foto na mesma, fica guardada e segue quando houver rede.'
              : isToday
                ? 'O teu dia começa aqui. Toca em + e tira uma foto ao que comes. Eu faço as contas.'
                : `Nada registado em ${weekdayShort(date)}. Toca em + para registar nesse dia.`}
          </p>
          {isToday && (
            <>
              <PhotoButton
                source="camera"
                className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-eat text-[1.0625rem] font-semibold text-bg"
              >
                Fotografar
              </PhotoButton>
              {/* Pesar precisa de rede (grava logo no servidor). */}
              {!data.weighedToday && !data.offline && (
                <button onClick={() => sheet.open('peso')} className="min-h-11 text-[0.9375rem] text-eat">
                  Ou pesa-te primeiro
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <div>
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <p className="label">O dia</p>
            {isToday && <Sequencia today={today} />}
          </div>
          <div ref={listRef} className="relative -mx-2 divide-y divide-line/60">
            {entries.map((e) => (
              <div key={e.key} data-flip-key={e.key}>
                {e.node}
              </div>
            ))}
          </div>
        </div>
      )}

      {data.diet && date <= today && (
        <DietToday diet={data.diet} favorites={data.favorites} meals={data.meals} date={date} today={today} />
      )}

      {gapFavorite && (
        <div className="flex items-center gap-2 rounded-2xl border border-dashed border-line px-3 py-2 text-[0.9375rem]">
          <span className="flex-1 text-dim">Ainda sem {SLOT_LABEL[nowSlot].toLowerCase()}</span>
          <button
            onClick={() => void runBusy('A registar…', () => logFavorite(gapFavorite, null, toast))}
            className="min-h-11 rounded-full bg-surface2 px-3"
          >
            {gapFavorite.name}
          </button>
          <PhotoButton source="camera" className="flex min-h-11 items-center rounded-full bg-surface2 px-3" aria-label="Fotografar">
            <Icon name="camera" size={20} />
          </PhotoButton>
          <button onClick={() => void dismissHint('lacuna')} className="min-h-11 min-w-11 text-[0.8125rem] text-dim" aria-label="Não mostrar isto">
            ✕
          </button>
        </div>
      )}

      {data.deleted.length > 0 && (
        <div className="space-y-2">
          <button onClick={() => setShowDeleted(!showDeleted)} className="min-h-11 text-[0.8125rem] text-dim" aria-expanded={showDeleted}>
            Apagados ({data.deleted.length}) <Icon name="chevron" size={16} className={`ml-1 inline-block align-[-2px] transition-transform duration-300 ${showDeleted ? 'rotate-90' : ''}`} />
          </button>
          {showDeleted &&
            data.deleted.map((meal) => (
              <div key={meal.id} className="flex items-center justify-between rounded-xl bg-surface2 px-3 py-2 text-[0.9375rem]">
                <span className="min-w-0 truncate text-dim">
                  {timeOf(meal.logged_at)} {meal.items.map((i) => i.name).join(', ') || 'Refeição'}
                </span>
                <BusyButton
                  busy="A repor…"
                  className="min-h-11 shrink-0 pl-3 text-eat"
                  onClick={async () => {
                    try {
                      await postApi('/api/meal/restore', { meal_id: meal.id })
                      emitDataChanged()
                      recomputeFrom(meal.date, today)
                    } catch {
                      toast('Não consegui repor.')
                    }
                  }}
                >
                  Repor
                </BusyButton>
              </div>
            ))}
        </div>
      )}

      {planOpen && (
        <BottomSheet title={isToday ? 'O plano de hoje' : `O plano de ${fmtDayShort(date)}`} onClose={() => setPlanOpen(false)} closeOnBack>
          <div className="space-y-4 pb-2 text-[0.9375rem]">
            {outToday != null && (
              <div className="space-y-1">
                <p className="text-[1.0625rem]">
                  Gastas cerca de {fmtKcal(round10(outToday))}&nbsp;kcal {isToday ? 'hoje' : 'nesse dia'}
                  {data.expenditure?.learning ? ' (a aprender)' : ''}.
                </p>
                {!maintenance && paceFromDiff(plan - outToday) < 0 && (
                  <p>
                    O plano deixa-te comer {fmtKcal(plan)}&nbsp;kcal para perderes cerca de{' '}
                    {fmt1(Math.abs(paceFromDiff(plan - outToday)))}&nbsp;kg por semana.
                  </p>
                )}
              </div>
            )}
            {maintenance ? (
              <p>
                Esta semana o plano é comer o que gastas ({fmtKcal(plan)}&nbsp;kcal) para o corpo descansar da dieta.
              </p>
            ) : (
              // Os mesmos números do cartão (a 10), com a unidade.
              <p className="tabular-nums">
                Plano: {fmtKcal(dayBase)}
                {kcalExercise > 0 && (
                  <>
                    {' '}
                    + <span className="text-burn">{fmtKcal(kcalExercise)} do treino</span> = {fmtKcal(plan)}
                  </>
                )}
                &nbsp;kcal
              </p>
            )}
            {unknown ? (
              // Sem rede não se sabe o que já se comeu: nada de «Comeste 0».
              <p className="text-dim">Sem rede: o que comeste aparece quando houver rede.</p>
            ) : (
              <p className="tabular-nums">
                Comeste {fmtKcal(kcalIn)}&nbsp;kcal
                {isToday && state === 'dentro' && <>. Podes comer mais {fmtKcal(leftShown)}&nbsp;kcal</>}
                {inMargin && <>, {fmtKcal(-leftShown)}&nbsp;kcal acima do plano, no alvo</>}
                {over && <>. Passaste {fmtKcal(-leftShown)}&nbsp;kcal do plano</>}
              </p>
            )}
            {week && weekText && (
              <p className="tabular-nums">
                Esta semana, com hoje: {weekText}{' '}
                <span className="text-dim">
                  ({week.days} {week.days === 1 ? 'dia completo' : 'dias completos'} e hoje)
                </span>
              </p>
            )}
            {!unknown && (
              <p className="text-dim tabular-nums">
                <span className="text-protein">Proteína {fmtInt(proteinIn)} de {fmtInt(profile.protein_g)} g</span>,
                hidratos {fmtInt(carbsIn)} g, gordura {fmtInt(fatIn)} g
              </p>
            )}
            {workoutKcals.length > 0 && (
              <ul className="space-y-1 text-dim">
                {workoutKcals.map(({ workout, kcal }) => (
                  <li key={workout.id} className="tabular-nums">
                    {workoutTitle(workout)}: {workout.kcal_estimated ? '≈ ' : ''}+{fmtKcal(kcal)}&nbsp;kcal{' '}
                    {workout.type === 'bike' && workout.watts != null
                      ? `pela potência (${workout.watts} W × ${workout.minutes} min)`
                      : workout.type === 'strength'
                        ? strengthReason(workout.kcal_rule)
                        : workout.type === 'bike' && workout.kcal_rule === 'device'
                          ? 'as calorias do relógio (já contam com os watts)'
                          : workout.kcal_rule === 'device_x0.7' || workout.raw?.calories != null
                            ? '70 % das calorias do relógio'
                          : workout.type === 'bike'
                            ? 'sem potência nem calorias do relógio'
                            : 'pelo tempo e pelo teu peso'}
                  </li>
                ))}
              </ul>
            )}
            {kcalExercise === 0 && !maintenance && !unknown && (
              <p className="text-dim">Um treino aumenta o que podes comer.</p>
            )}
            <details className="text-dim">
              <summary className="min-h-11 cursor-pointer py-2">Como sei quanto gastas?</summary>
              <p className="mt-1">
                Primeiro por uma fórmula com a tua altura, peso e idade. Depois de 10 dias completos, pelo que comes e pelo
                que o teu peso faz.
              </p>
            </details>
          </div>
        </BottomSheet>
      )}
    </div>
  )
}

function NextStepCard({
  id,
  yesterdayMeals,
  yesterdayKcal,
  yesterdayUncounted,
  retrying,
  favorites,
  gap,
  onWeigh,
  today,
  onFavorite,
  onDismiss,
  errorMeals,
  onRetry,
  limitMeal,
  limitAnalysing,
  reviewCount,
  onOpenMeal,
  onAnalyse,
  onReview,
  onRaiseLimit,
  onConfirmWorkout,
  measureDaysSince,
  onMeasure,
}: {
  id: NextStepId
  yesterdayMeals: number
  yesterdayKcal: number
  yesterdayUncounted: Meal[]
  retrying: Set<string>
  favorites: Favorite[]
  gap: { protein: number; kcal: number }
  onWeigh: () => void
  today: string
  onFavorite: (favorite: Favorite) => void
  onDismiss: () => void
  errorMeals: Meal[]
  onRetry: (id: string) => void
  limitMeal: Meal | null
  limitAnalysing: boolean
  reviewCount: number
  onOpenMeal: (id: string) => void
  onAnalyse: (id: string, body: Record<string, boolean>) => Promise<void>
  onReview: () => void
  onRaiseLimit: () => void
  onConfirmWorkout: () => void
  measureDaysSince: number | null
  onMeasure: () => void
}) {
  const errorMeal = errorMeals[0] ?? null
  const female = useReadyProfile().sex === 'f'
  const later = (
    <button onClick={onDismiss} className={STEP_LATER}>
      Agora não
    </button>
  )
  const chips = favorites.length > 0 && (
    <div className="flex flex-wrap gap-2">
      {favorites.map((fav) => (
        <button key={fav.id} onClick={() => onFavorite(fav)} className="min-h-11 rounded-full bg-surface2 px-3 text-[0.9375rem]">
          {fav.name} <span className="text-protein tabular-nums">{fmtInt(Number(fav.protein))} g prot.</span>
        </button>
      ))}
    </div>
  )

  return (
    <div
      className={`space-y-3 rounded-[18px] border p-4 ${
        id === 'erro' ? 'border-eat/40 bg-eat/10' : 'border-line bg-surface'
      }`}
    >
      {id === 'erro' && errorMeal && (
        <>
          <p className="font-display text-[0.75rem] font-bold tracking-[0.16em] text-eat uppercase">
            {errorMeals.length > 1 ? `${errorMeals.length} refeições por analisar` : 'Não consegui analisar'}
          </p>
          <div className="-mt-2">
            <p className="text-[1.0625rem] font-medium">A refeição das {timeOf(errorMeal.logged_at)} ficou sem números.</p>
            <p className="text-[0.875rem] text-dim">
              {splitStoredError(errorMeal.analysis_error).message ??
                (errorMeal.status === 'erro' ? 'A análise falhou.' : 'A análise parou a meio.')}
            </p>
          </div>
          <button onClick={() => errorMeals.forEach((m) => onRetry(m.id))} className={`${STEP_EAT} w-full`}>
            <Icon name="retry" size={20} />
            {errorMeals.length > 1 ? `Tentar as ${errorMeals.length} outra vez` : 'Tentar outra vez'}
          </button>
          <div className="grid grid-cols-2 gap-2">
            {(errorMeal.photo_paths?.length ?? 0) < MAX_MEAL_PHOTOS ? (
              <AttachPhotoButton meal={errorMeal} className={STEP_SECONDARY}>
                <Icon name="camera" size={18} />
                Juntar foto
              </AttachPhotoButton>
            ) : (
              <span />
            )}
            <button onClick={() => onOpenMeal(errorMeal.id)} className={STEP_SECONDARY}>
              Escrever
            </button>
          </div>
        </>
      )}
      {id === 'treino' && (
        <>
          <p className="text-[1.0625rem]">Li o print do relógio. Falta confirmar o treino.</p>
          <button onClick={onConfirmWorkout} className={`${STEP_CTA} w-full`}>
            Confirmar treino
          </button>
        </>
      )}
      {id === 'limite' && limitMeal && (
        <>
          <p className="text-[1.0625rem]">
            Chegaste ao limite da IA que definiste. A foto das {timeOf(limitMeal.logged_at)} está guardada.
          </p>
          <button
            disabled={limitAnalysing}
            onClick={() => void onAnalyse(limitMeal.id, { force: true })}
            className={`${STEP_EAT} w-full disabled:opacity-50`}
          >
            {limitAnalysing ? 'A analisar…' : 'Analisar esta mesmo assim'}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={onRaiseLimit} className={STEP_SECONDARY}>
              Subir limite
            </button>
            <button onClick={() => onOpenMeal(limitMeal.id)} className={STEP_SECONDARY}>
              Escrever
            </button>
          </div>
        </>
      )}
      {id === 'rever' && (
        <>
          <p className="text-[1.0625rem]">
            {reviewCount} {reviewCount === 1 ? 'refeição por confirmar' : 'refeições por confirmar'}. Já contam; confirmar é
            opcional.
          </p>
          <div className="flex items-center gap-2">
            <button onClick={onReview} className={`${STEP_EAT} flex-1`}>
              Rever
            </button>
            {later}
          </div>
        </>
      )}
      {id === 'medir' && (
        <>
          <p className="text-[1.0625rem]">
            {measureDaysSince == null
              ? `Mede ${female ? 'a cintura, a anca e o pescoço' : 'a cintura e o pescoço'}: 2 minutos com uma fita métrica chegam para estimar a gordura e a massa magra.`
              : `Medições: há ${measureDaysSince} dias. São 2 minutos.`}
          </p>
          <div className="flex items-center gap-2">
            <button onClick={onMeasure} className={`${STEP_CTA} flex-1`}>
              Medir
            </button>
            {later}
          </div>
        </>
      )}
      {id === 'pesar' && (
        <>
          <p className="text-[1.0625rem]">Bom dia. Pesa-te?</p>
          <div className="flex items-center gap-2">
            <button onClick={onWeigh} className={`${STEP_CTA} flex-1`}>
              Pesar
            </button>
            {later}
          </div>
        </>
      )}
      {id === 'ontem' && yesterdayUncounted.length > 0 && (
        <>
          <p className="text-[1.0625rem]">
            {yesterdayUncounted.length === 1
              ? 'Ontem ficou uma refeição sem números.'
              : `Ontem ficaram ${yesterdayUncounted.length} refeições sem números.`}
          </p>
          <p className="-mt-2 text-[0.875rem] text-dim">Até ter números, ontem fica fora das contas do gasto.</p>
          <div className="divide-y divide-line/60">
            {yesterdayUncounted.map((meal) => {
              const analysing =
                retrying.has(meal.id) || (meal.status === 'a_analisar' && !analysisStuck(meal, Date.now(), retryContext(meal.id)))
              return (
                <div key={meal.id} className="flex min-h-12 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[0.9375rem]">
                    {timeOf(meal.logged_at)} {SLOT_LABEL[meal.slot ?? slotOf(new Date(meal.logged_at))]}
                  </span>
                  {analysing ? (
                    <span className="text-[0.875rem] text-dim">A analisar…</span>
                  ) : (
                    <>
                      <button
                        onClick={() =>
                          meal.status === 'sem_analise' ? void onAnalyse(meal.id, { force: true }) : onRetry(meal.id)
                        }
                        className="min-h-11 rounded-xl border border-eat/50 px-3 text-[0.875rem] font-semibold text-eat"
                      >
                        {meal.status === 'sem_analise' ? 'Analisar' : 'Tentar'}
                      </button>
                      <button onClick={() => onOpenMeal(meal.id)} className="min-h-11 rounded-xl bg-surface2 px-3 text-[0.875rem]">
                        Escrever
                      </button>
                    </>
                  )}
                </div>
              )
            })}
          </div>
          <div className="flex justify-end">{later}</div>
        </>
      )}
      {id === 'ontem' && yesterdayUncounted.length === 0 && (
        <>
          <p className="text-[1.0625rem]">
            Ontem registaste {yesterdayMeals} {yesterdayMeals === 1 ? 'refeição' : 'refeições'} ({fmtKcal(yesterdayKcal)}
            &nbsp;kcal). Foi tudo?
          </p>
          <DayAnswerButtons date={shiftDate(today, -1)} today={today} />
        </>
      )}
      {id === 'pouco' && (
        <>
          <p className="text-[1.0625rem]">Hoje comeste pouco. Um lanche com proteína ajuda a manter o músculo.</p>
          {chips}
          <div className="flex justify-end">{later}</div>
        </>
      )}
      {id === 'proteina' && (
        <>
          <p className="text-[1.0625rem]">
            {gap.kcal > 0
              ? `Faltam ${fmtInt(gap.protein)} g de proteína e cabem ${fmtKcal(gap.kcal)} kcal.`
              : `Faltam ${fmtInt(gap.protein)} g de proteína e as calorias de hoje já chegaram: escolhe algo leve.`}
          </p>
          {chips}
          <div className="flex justify-end">{later}</div>
        </>
      )}
    </div>
  )
}

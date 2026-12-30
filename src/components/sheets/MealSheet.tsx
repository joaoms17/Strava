import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import BottomSheet from '../ui/BottomSheet'
import WhenPicker from '../ui/WhenPicker'
import { whenLabel, type When } from '../../lib/when'
import { supabase } from '../../lib/supabase'
import { postApi } from '../../lib/api'
import { useSheet } from '../../lib/sheet'
import { useToast } from '../../lib/toast'
import { BusyButton, runBusy } from '../../lib/busy'
import { useProfile, useReadyProfile } from '../../lib/profile'
import { emitDataChanged } from '../../lib/events'
import { signedUrls } from '../../lib/photos'
import { MAX_MEAL_PHOTOS } from '../../lib/capture'
import AttachPhotoButton from '../ui/AttachPhotoButton'
import PhotoViewer from '../ui/PhotoViewer'
import PerguntasIA from '../PerguntasIA'
import ItemList from '../ItemList'
import Icon from '../ui/Icon'
import ErrorReason from '../ui/ErrorReason'
import { chip } from '../ui/Chips'
import AiCheck from '../AiCheck'
import AvisarAnalise from '../AvisarAnalise'
import { LeftoversButton, LeftoversNote } from '../Sobras'
import { analysisStuck } from '../../../api/_lib/rules/analise'
import { retryContext, retryIfDue, useAutoRetrying } from '../../lib/analise-auto'
import { splitStoredError } from '../../../api/_lib/rules/resposta-ia'
import { nutritionalDay, shiftDate } from '../../lib/day'
import { fmtDayShort, fmtInt, fmtKcal, timeOf } from '../../lib/format'
import { changePortion, deleteMeal, repeatMeal, shareMeals } from '../../lib/meal-actions'
import { deleteFavorite, favoriteFromMeal } from '../../lib/favorites'
import { diffText } from '../../lib/meal-diff'
import { usePeople, type Person } from '../../lib/people'
import { useAccounts } from '../../lib/accounts'
import { PortionRow, ScopeToggle, ShareChooser } from '../Porcao'
import { favoriteName, patternKey, similarCount, SIMILAR_MIN_COUNT } from '../../../api/_lib/rules/favoritos'
import { mealTotals } from '../../../api/_lib/rules/meal-totals'
import { proteinMealOk } from '../../../api/_lib/rules/targets'
import { SLOTS, SLOT_LABEL, slotOf } from '../../../api/_lib/rules/momentos'
import { canChangePortion, factorOf, joinNames, sameFactor, slotScope, slotScopeLabel, splitText } from '../../../api/_lib/rules/porcoes'
import { orderSplitHint } from '../../../api/_lib/rules/pedido'
import type { Meal, MealItem, Slot } from '../../lib/types'
import Esqueleto from '../ui/Esqueleto'

const MAIN_SLOTS: Slot[] = ['pequeno_almoco', 'almoco', 'jantar']
type Mode = 'view' | 'favorite' | 'when' | 'correct' | 'write' | 'share'

// Ver, confirmar, corrigir, repetir, guardar como favorito ou apagar uma
// refeição, com os itens sempre visíveis.
export default function MealSheet() {
  const profile = useReadyProfile()
  const { update } = useProfile()
  const sheet = useSheet()
  const toast = useToast()
  const [, navigate] = useLocation()
  const id = sheet.params.get('id')
  const [meal, setMeal] = useState<Meal | null | undefined>(undefined)
  const [photos, setPhotos] = useState<string[]>([])
  const [viewer, setViewer] = useState<{ start: number; origin: { x: number; y: number } } | null>(null)
  const [favoriteId, setFavoriteId] = useState<string | null>(null)
  const [suggest, setSuggest] = useState(false)
  const [items, setItems] = useState<MealItem[]>([])
  const [mode, setMode] = useState<Mode>('view')
  // Partilhada agora mesmo nesta folha (o servidor só o diz ao abrir).
  const [shared, setShared] = useState<string[]>([])
  // «Partilhar com …» tocado: a escolha de como comeram.
  const [sharing, setSharing] = useState<Person | null>(null)
  const [peopleTick, setPeopleTick] = useState(0)
  // As refeições analisadas do mesmo dia e momento (a aberta primeiro), para
  // «Todo o jantar (5)», e os dois interruptores da porção (desligados).
  const [slotMeals, setSlotMeals] = useState<Meal[]>([])
  const [allSlot, setAllSlot] = useState(false)
  const [alsoCopies, setAlsoCopies] = useState(false)
  const { accounts, currentId } = useAccounts()
  const me = accounts.find((a) => a.user_id === currentId)?.name ?? 'Eu'
  const [name, setName] = useState('')
  const [slot, setSlot] = useState<Slot>('almoco')
  const [text, setText] = useState('')
  // «Tentar outra vez» e «Analisar mesmo assim» correm por trás (como no Hoje):
  // a folha mostra «A analisar…» e pode fechar-se.
  const [reanalysing, setReanalysing] = useState(false)
  // A outra tentativa que o telemóvel pede sozinho (como no Hoje).
  const autoRetrying = useAutoRetrying()
  const today = nutritionalDay(new Date(), profile.nutrition_day_cutoff_hour)
  // A escolha de como comeram, à vista quando se abre (pela dica «Pedido para 2»
  // fica por baixo dos alimentos).
  const chooser = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (mode === 'share') chooser.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [mode])

  // O que se está a editar não volta atrás quando a folha recarrega sozinha
  // (de 3 em 3 s enquanto analisa ou a partilha está por aplicar, H5): as
  // gramas mexidas, o nome e a refeição da favorita a meio.
  const editing = useRef({ mode: 'view' as Mode, items: [] as MealItem[], loaded: [] as MealItem[] })
  editing.current.mode = mode
  editing.current.items = items

  async function load() {
    if (!id) return
    const [{ data }, { data: favs }] = await Promise.all([
      supabase.from('meals').select('*').eq('id', id).maybeSingle(),
      supabase.from('favorites').select('id').eq('source_meal_id', id).eq('archived', false).limit(1),
    ])
    const row = (data ?? null) as Meal | null
    setMeal(row)
    if (!row) return
    const edited = JSON.stringify(editing.current.items) !== JSON.stringify(editing.current.loaded)
    editing.current.loaded = row.items
    if (!edited) setItems(row.items)
    setFavoriteId(row.favorite_id ?? favs?.[0]?.id ?? null)
    if (editing.current.mode !== 'favorite') {
      setName(favoriteName(row.items))
      setSlot(row.slot ?? slotOf(new Date(row.logged_at)))
    }
    void loadSlot(row)
    const paths = row.photo_paths?.length ? row.photo_paths : row.photo_path ? [row.photo_path] : []
    if (paths.length) {
      const urls = await signedUrls(paths)
      setPhotos(paths.map((p) => urls[p]).filter((u): u is string => !!u))
    }
    // Sugestão de favorito: a 3.ª refeição parecida no mesmo momento, em 30 dias.
    if (!row.favorite_id && !favs?.length && row.items.length && (row.status === 'ok' || row.status === 'por_rever')) {
      const key = patternKey(row.items)
      if (!(profile.dismissed_hints ?? []).includes(key)) {
        const { data: recent } = await supabase
          .from('meals_counted')
          .select('id,items')
          .eq('slot', row.slot ?? slotOf(new Date(row.logged_at)))
          .gte('date', shiftDate(today, -30))
          .neq('id', row.id)
          .limit(60)
        const others = ((recent ?? []) as Pick<Meal, 'items'>[]).map((m) => m.items)
        setSuggest(similarCount(row.items, others) >= SIMILAR_MIN_COUNT)
      }
    }
  }

  // O jantar de entrega em 5 fotos: as outras analisadas do mesmo momento.
  async function loadSlot(row: Meal) {
    if (!canChangePortion(row)) {
      setSlotMeals([])
      return
    }
    const { data } = await supabase
      .from('meals')
      .select('*')
      .eq('date', row.date)
      .is('deleted_at', null)
      .in('status', ['ok', 'por_rever'])
    setSlotMeals(slotScope(row, (data ?? []) as Meal[]))
  }

  useEffect(() => {
    void load()
  }, [id])

  // Enquanto analisa, os números chegam sozinhos.
  const analysing = meal?.status === 'a_analisar'
  // Analisada, com a divisão do «Também para …» ainda por aplicar (vem logo a
  // seguir): continua a perguntar, para a porção e as kcal ficarem certas.
  const splitPending =
    !!meal &&
    (meal.status === 'ok' || meal.status === 'por_rever') &&
    (meal.share_with?.length ?? 0) > 0 &&
    meal.share_split != null &&
    Date.now() - Date.parse(meal.analysis_started_at ?? meal.created_at) < 5 * 60_000
  // As outras pessoas da app, para «Partilhar com …» (comeram o mesmo), e com
  // quem já está partilhada; outra vez quando a análise acaba (o «Também para
  // …» do ＋ partilha nessa altura).
  const slotIds = slotMeals.length > 1 ? slotMeals.map((m) => m.id) : []
  const people = usePeople(id, `${analysing}:${splitPending}:${peopleTick}`, slotIds)
  useEffect(() => {
    if (!analysing && !splitPending) return
    const timer = setInterval(() => {
      if (!document.hidden) void load()
    }, 3000)
    return () => clearInterval(timer)
  }, [analysing, splitPending, id])
  // Parada (o servidor soltou-a depois de a IA demorar): pede outra tentativa
  // sozinha, uma de cada vez com o Hoje (lib/analise-auto.ts).
  // Uma apagada (aberta pelas apagadas) não se pede: o servidor recusa-a.
  useEffect(() => {
    if (meal?.status === 'a_analisar' && meal.deleted_at == null) retryIfDue(meal)
  }, [meal])

  if (meal === undefined) {
    return (
      <BottomSheet onClose={sheet.close}>
        <p className="py-8 text-center text-[0.9375rem] text-dim">A carregar…</p>
      </BottomSheet>
    )
  }
  if (meal === null) {
    return (
      <BottomSheet title="Refeição" onClose={sheet.close}>
        <p className="py-6 text-center text-[0.9375rem] text-dim">Esta refeição já não existe.</p>
      </BottomSheet>
    )
  }

  const current = meal
  const mealSlot = current.slot ?? slotOf(new Date(current.logged_at))
  const analysed = current.status === 'ok' || current.status === 'por_rever'
  const retryingNow = reanalysing || autoRetrying.has(current.id)
  const stuck = !retryingNow && analysisStuck(current, Date.now(), retryContext(current.id))
  const failed = current.status === 'erro' || stuck
  const dirty = JSON.stringify(items) !== JSON.stringify(current.items)
  const totals = mealTotals(items)
  const proteinOk = MAIN_SLOTS.includes(mealSlot) && proteinMealOk(totals.protein, profile.protein_per_meal_g)
  // «Também para …» do ＋, à espera do fim da análise.
  const shareWith = current.share_with ?? []
  const goingTo = people.filter((p) => shareWith.includes(p.user_id) && !p.shared)
  // E como comeram («a meias»), só com uma pessoa.
  const goingSplit = goingTo.length === 1 ? splitText(current.share_split, me, goingTo[0]!.name) : null
  // Analisada há mais de 2 min e ainda com «Também para …»: a cópia falhou
  // (o servidor deixa a marca só para quem não a recebeu, M13).
  const shareStuck =
    analysed && goingTo.length > 0 && !splitPending && Date.now() - Date.parse(current.analysis_started_at ?? current.created_at) > 2 * 60_000
  // Mexer nos alimentos de uma refeição por rever também a confirma.
  const confirming = current.status === 'por_rever'
  // A porção: nesta ou em todo o momento («Todo o jantar (5)») e, quando há
  // cópias partilhadas dessas refeições, também nelas («Também na de Joana»).
  const factor = factorOf(current.portion_factor)
  const inSlot = slotMeals.length > 1 && allSlot ? slotMeals.map((m) => m.id) : [current.id]
  const copiesIn = (p: Person) =>
    inSlot.filter((mealId) => (p.shared_in ?? (p.shared ? [current.id] : [])).includes(mealId) || (mealId === current.id && shared.includes(p.user_id)))
  const copyPeople = people.filter((p) => copiesIn(p).length > 0)
  const copyCount = copyPeople.reduce((n, p) => n + copiesIn(p).length, 0)
  const others = inSlot.filter((mealId) => mealId !== current.id)
  // Pedido de entrega para 2 que a pessoa ainda não dividiu: a dica por cima
  // da porção, com «A meias» à mão (a escolha de partilhar abre-se daqui).
  const sharedNow = shared.length > 0 || people.some((p) => p.shared)
  const orderPeople = sharedNow ? null : orderSplitHint(current)
  const shareCandidates = people.filter((p) => !p.from && !p.shared && !shared.includes(p.user_id) && !shareWith.includes(p.user_id))
  const halfWith = orderPeople === 2 && shareCandidates.length === 1 ? shareCandidates[0]! : null
  const scopeToggle =
    slotMeals.length > 1 ? (
      <ScopeToggle on={allSlot} onChange={setAllSlot}>
        {slotScopeLabel(mealSlot, slotMeals.length)}
      </ScopeToggle>
    ) : null

  async function call<T>(path: string, body: unknown): Promise<T | null> {
    try {
      return await postApi<T>(path, body)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não consegui gravar. Tenta outra vez.')
      return null
    }
  }

  async function afterWrite(updated: Meal | undefined) {
    emitDataChanged()
    if (updated) {
      setMeal(updated)
      setItems(updated.items)
      editing.current.loaded = updated.items
    }
  }

  async function saveItems() {
    const result = await call<{ meal: Meal; previous: { items: MealItem[] } }>('/api/meal/update', {
      meal_id: current.id,
      items,
      ...(confirming ? { confirm: true } : {}),
    })
    if (!result) return
    await afterWrite(result.meal)
    const mealId = current.id
    toast(`${confirming ? 'Confirmado' : 'Guardado'}, ${diffText(result.previous.items, result.meal.items)}`, [
      {
        label: 'Anular',
        run: async () => {
          // Anular volta aos alimentos de antes e, se estava por rever, a por rever.
          await postApi('/api/meal/update', {
            meal_id: mealId,
            items: result.previous.items,
            undo: true,
            ...(confirming ? { confirm: false } : {}),
          }).catch(() => null)
          emitDataChanged()
        },
      },
    ])
    sheet.close()
  }

  async function undo(body: Record<string, unknown>) {
    const result = await call<{ meal: Meal }>('/api/meal/update', { meal_id: current.id, ...body })
    if (result) await afterWrite(result.meal)
  }

  async function correct(correction: string) {
    const result = await call<{ meal: Meal; previous: { items: MealItem[]; status: string } }>('/api/meal/correct', {
      meal_id: current.id,
      text: correction,
    })
    if (!result) return false
    await afterWrite(result.meal)
    setMode('view')
    setText('')
    // Anular volta aos itens e, se estava por rever, a por rever (M11).
    const wasPending = result.previous.status === 'por_rever'
    toast(diffText(result.previous.items, result.meal.items), [
      { label: 'Anular', run: () => undo({ items: result.previous.items, undo: true, ...(wasPending ? { confirm: false } : {}) }) },
    ])
    return true
  }

  // «Analisar outra vez» numa foto lida pelo modelo de reserva (M2): relê as
  // fotos de raiz e mostra o antes → depois, com Anular. Se falhar, fica como estava.
  async function rereadPhoto() {
    if (reanalysing) return
    setReanalysing(true)
    toast('A ler a foto outra vez…')
    const result = await call<{
      meal: Meal
      limit?: boolean
      reread_error?: string
      previous?: { items: MealItem[]; status: 'ok' | 'por_rever'; model_reserve: boolean }
    }>('/api/meal/analyse', { meal_id: current.id, reread: true })
    setReanalysing(false)
    if (!result) return
    await afterWrite(result.meal)
    if (result.limit) {
      toast('Chegaste ao limite da IA de hoje. Tenta outra vez amanhã.')
      return
    }
    const previous = result.previous
    if (result.reread_error || !previous) {
      toast(`Não consegui ler outra vez: ${result.reread_error ?? 'tenta mais logo'}. Ficou como estava.`)
      return
    }
    const mealId = current.id
    const paths = { photo_paths: current.photo_paths ?? [], thumb_paths: current.thumb_paths ?? [], image_hashes: current.image_hashes ?? [] }
    toast(`Lida outra vez: ${diffText(previous.items, result.meal.items)}`, [
      {
        label: 'Anular',
        run: async () => {
          const undone = await call<{ meal: Meal }>('/api/meal/detach', {
            meal_id: mealId,
            items: previous.items,
            status: previous.status,
            model_reserve: previous.model_reserve,
            ...paths,
          })
          if (undone) await afterWrite(undone.meal)
        },
      },
    ])
  }

  // Responder às perguntas da IA: o modelo volta a ler a foto com as
  // respostas e faz a estimativa final (com o antes → depois e Anular).
  async function answerQuestions(answers: (string | null)[]) {
    const result = await call<{
      meal: Meal
      limit?: boolean
      reread_error?: string
      previous?: { items: MealItem[]; status: 'ok' | 'por_rever'; model_reserve: boolean }
    }>('/api/meal/answer', { meal_id: current.id, answers })
    if (!result) return
    await afterWrite(result.meal)
    if (result.limit) {
      toast('Chegaste ao limite da IA de hoje. As respostas ficaram guardadas.')
      return
    }
    const previous = result.previous
    if (result.reread_error || !previous) {
      toast(`Não consegui estimar outra vez: ${result.reread_error ?? 'tenta mais logo'}.`)
      return
    }
    toast(`Estimado com as tuas respostas: ${diffText(previous.items, result.meal.items)}`, [
      { label: 'Anular', run: () => undo({ items: previous.items, undo: true, ...(previous.status === 'por_rever' ? { confirm: false } : {}) }) },
    ])
  }

  async function analyse(body: Record<string, unknown>, message: string) {
    if (reanalysing) return
    setReanalysing(true)
    toast(message)
    const result = await call<{ meal: Meal; limit?: boolean }>('/api/meal/analyse', { meal_id: current.id, ...body })
    setReanalysing(false)
    if (!result) return
    await afterWrite(result.meal)
    if (result.limit) toast('Chegaste ao limite da IA. Podes analisar esta mesmo assim.')
  }

  async function writeInstead() {
    const note = text.trim()
    if (!note) return
    const saved = await call<{ meal: Meal }>('/api/meal/update', { meal_id: current.id, note })
    if (!saved) return
    setText('')
    setMode('view')
    void analyse({ reset: true, force: current.status === 'sem_analise' }, 'A analisar com o que escreveste…')
  }

  async function moveTo(date: string, newSlot: Slot) {
    const result = await call<{ meal: Meal; previous: { logged_at: string; slot: Slot | null } }>('/api/meal/update', {
      meal_id: current.id,
      date,
      slot: newSlot,
    })
    if (!result) return
    await afterWrite(result.meal)
    setMode('view')
    // Anular volta à hora e ao momento de antes (o servidor não o deduz pela hora, M6).
    const before = result.previous
    toast(`Passou para ${SLOT_LABEL[newSlot].toLowerCase()}${date !== today ? ` de ${fmtDayShort(date)}` : ''}`, [
      { label: 'Anular', run: () => undo({ logged_at: before.logged_at, ...(before.slot ? { slot: before.slot } : {}) }) },
    ])
  }

  // Com a divisão escolhida e, com «Todo o jantar», as do momento todas.
  async function shareTo(person: Person, split: number | null) {
    const result = await shareMeals({
      meal: current,
      person,
      mealIds: others,
      split,
      me,
      today,
      toast,
      onUndone: () => {
        setShared((list) => list.filter((userId) => userId !== person.user_id))
        setPeopleTick((n) => n + 1)
        void load()
      },
    })
    if (!result) return
    setShared([...shared, person.user_id])
    setPeopleTick((n) => n + 1)
    setSharing(null)
    setMode('view')
    updateRows(result.meals)
  }

  // As linhas que o servidor mudou (porção, divisão): a aberta e as do momento.
  function updateRows(rows: Meal[]) {
    const mine = rows.find((m) => m.id === current.id)
    if (mine) {
      setMeal(mine)
      setItems(mine.items)
      editing.current.loaded = mine.items
    }
    if (rows.length) setSlotMeals((list) => list.map((m) => rows.find((r) => r.id === m.id) ?? m))
  }

  async function pickPortion(next: number) {
    const withShared = alsoCopies && copyPeople.length > 0
    if (sameFactor(next, factor) && others.length === 0 && !withShared) return
    const result = await changePortion({
      meal: current,
      factor: next,
      mealIds: others,
      withShared,
      today,
      toast,
      onUndone: () => void load(),
    })
    if (result) updateRows(result.meals)
  }

  async function confirm() {
    const result = await call<{ meal: Meal }>('/api/meal/update', { meal_id: current.id, confirm: true })
    if (!result) return
    await afterWrite(result.meal)
    toast('Confirmado', [{ label: 'Anular', run: () => undo({ confirm: false }) }])
    // O aviso tem Anular; a folha volta a abrir-se pela refeição.
    sheet.close()
  }

  async function saveFavorite() {
    const favName = name.trim() || favoriteName(current.items)
    let created: { id: string; photoPath: string | null }
    try {
      created = await favoriteFromMeal(current, favName, slot)
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não consegui guardar a favorita.')
      return
    }
    setFavoriteId(created.id)
    setSuggest(false)
    setMode('view')
    emitDataChanged()
    toast(`Guardada nas favoritas: ${favName}`, [
      {
        label: 'Anular',
        run: async () => {
          await deleteFavorite(created.id, created.photoPath)
          emitDataChanged()
        },
      },
    ])
  }

  async function restore() {
    const result = await call<{ meal: Meal }>('/api/meal/restore', { meal_id: current.id })
    if (!result) return
    emitDataChanged()
    sheet.close()
  }

  const primary = 'min-h-14 w-full rounded-2xl bg-eat text-[1.0625rem] font-semibold text-bg disabled:opacity-40'
  const secondary = 'min-h-12 rounded-xl bg-surface2 text-[0.9375rem] disabled:opacity-40'

  let footer = null
  if (current.deleted_at != null) {
    footer = (
      <BusyButton busy="A repor…" onClick={restore} className={primary}>
        Repor esta refeição
      </BusyButton>
    )
  } else if (mode === 'favorite') {
    footer = (
      <div className="grid grid-cols-[1fr_2fr] gap-2">
        <button onClick={() => setMode('view')} className={secondary}>
          Cancelar
        </button>
        <BusyButton busy="A guardar…" onClick={saveFavorite} className={primary}>
          Guardar favorita
        </BusyButton>
      </div>
    )
  } else if (analysed && dirty) {
    footer = (
      <div className="grid grid-cols-[1fr_2fr] gap-2">
        <button onClick={() => setItems(current.items)} className={secondary}>
          Desfazer
        </button>
        <BusyButton busy={confirming ? 'A confirmar…' : 'A guardar…'} onClick={saveItems} className={primary}>
          {confirming ? 'Guardar e confirmar' : 'Guardar alterações'}
        </BusyButton>
      </div>
    )
  } else if (analysed) {
    footer = (
      <div className="space-y-2">
        {current.status === 'por_rever' && (
          <BusyButton busy="A confirmar…" onClick={confirm} className={primary}>
            Está certo
          </BusyButton>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() =>
              favoriteId
                ? // Já é favorita: abre-a (nome, foto, refeição habitual), em vez de não fazer nada (H11).
                  navigate(`/favoritos?abrir=${favoriteId}`, { replace: true })
                : setMode('favorite')
            }
            aria-pressed={favoriteId != null}
            className={`${secondary} ${favoriteId ? 'text-attn' : ''}`}
          >
            {favoriteId ? '★ Favorita' : '☆ Favorita'}
          </button>
          <button
            onClick={() => {
              sheet.close()
              void runBusy('A registar…', () => repeatMeal(current.id, null, 'Registado hoje', toast))
            }}
            className={secondary}
          >
            Repetir hoje
          </button>
        </div>
        {/* Apagar à parte, longe dos outros dois: um toque ao lado não apaga (H11). */}
        <div className="flex justify-center pt-2">
          <button
            onClick={() => {
              sheet.close()
              void runBusy('A apagar…', () => deleteMeal(current.id, toast))
            }}
            className="min-h-11 px-4 text-[0.9375rem] text-pain"
          >
            Apagar refeição
          </button>
        </div>
      </div>
    )
  } else {
    footer = (
      <button
        onClick={() => {
          sheet.close()
          void runBusy('A apagar…', () => deleteMeal(current.id, toast))
        }}
        className={`${secondary} w-full text-pain`}
      >
        Apagar
      </button>
    )
  }

  return (
    <BottomSheet
      title={
        <span>
          {SLOT_LABEL[mealSlot]}, <span className="tabular-nums">{timeOf(current.logged_at)}</span>
          {current.date !== today && <span className="text-dim">, {fmtDayShort(current.date)}</span>}
        </span>
      }
      onClose={sheet.close}
      footer={footer}
    >
      <div className="space-y-4 pb-2">
        {current.deleted_at && (
          <p className="rounded-xl bg-surface2 px-3 py-2 text-[0.9375rem] text-dim">Apagada — não conta para as contas.</p>
        )}
        {photos.length > 0 && (
          <div className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4">
            {photos.map((url, i) => (
              <button
                key={url}
                type="button"
                aria-label={photos.length > 1 ? `Ver foto ${i + 1} em ecrã inteiro` : 'Ver foto em ecrã inteiro'}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect()
                  setViewer({ start: i, origin: { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
                }}
                className={`h-60 shrink-0 snap-center overflow-hidden rounded-2xl ${photos.length > 1 ? 'w-[85%]' : 'w-full'}`}
              >
                <img src={url} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}
        {viewer && photos.length > 0 && (
          <PhotoViewer urls={photos} start={Math.min(viewer.start, photos.length - 1)} origin={viewer.origin} onClose={() => setViewer(null)} />
        )}
        {current.raw_text && current.input_type !== 'favorite' && (
          <p className="text-[0.9375rem] text-dim">«{current.raw_text}»</p>
        )}
        {current.note && <p className="text-[0.9375rem]">Nota: {current.note}</p>}

        {(retryingNow || (current.status === 'a_analisar' && !stuck)) && (
          <div className="space-y-3">
            <Esqueleto label="A analisar…" rows={Math.min(4, Math.max(2, current.items.length || 3))} />
            <p className="text-[0.8125rem] text-dim">Os números chegam sozinhos. Podes fechar e continuar.</p>
            <AvisarAnalise className="-mt-2" />
            {goingTo.length > 0 && (
              <p className="text-[0.8125rem] text-dim">
                Depois vai também para {joinNames(goingTo.map((p) => p.name))}
                {goingSplit ? `, ${goingSplit}` : ''}.
              </p>
            )}
            <button onClick={() => sheet.open('nota', { id: current.id })} className={`${secondary} w-full`}>
              ＋ Nota
            </button>
          </div>
        )}

        {!retryingNow && (failed || current.status === 'sem_analise') && current.deleted_at == null && (
          <div className="space-y-3">
            {failed ? (
              <ErrorReason
                stored={current.analysis_error}
                fallback={stuck ? 'A análise parou a meio.' : 'Não consegui analisar esta refeição.'}
              />
            ) : (
              <p className="text-[1.0625rem]">Chegaste ao limite da IA que definiste. A foto está guardada.</p>
            )}
            {goingTo.length > 0 && (
              <p className="text-[0.8125rem] text-dim">
                Vai para {goingTo.map((p) => p.name).join(' e ')} quando for analisada.
              </p>
            )}
            {failed && (
              <button
                onClick={() => void analyse({ reset: true }, 'A analisar outra vez…')}
                className={`${primary} flex items-center justify-center gap-2`}
              >
                <Icon name="retry" size={20} />
                Tentar outra vez
              </button>
            )}
            <div className="grid grid-cols-2 gap-2">
              {failed ? (
                (current.photo_paths?.length ?? 0) < MAX_MEAL_PHOTOS ? (
                  <AttachPhotoButton
                    meal={current}
                    onDone={() => void load()}
                    className={`${secondary} flex items-center justify-center gap-2`}
                  >
                    <Icon name="camera" size={18} />
                    Juntar foto
                  </AttachPhotoButton>
                ) : (
                  <span />
                )
              ) : (
                <button
                  onClick={() => void analyse({ force: true }, 'A analisar outra vez…')}
                  className={secondary}
                >
                  Analisar esta mesmo assim
                </button>
              )}
              <button onClick={() => setMode('write')} className={secondary}>
                Escrever o que era
              </button>
            </div>
            {failed && <AiCheck compact />}
            {mode === 'write' && (
              <div className="space-y-2">
                <textarea
                  rows={2}
                  autoFocus
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Ex.: bitoque com batata frita e ovo"
                  className="w-full rounded-xl border border-line bg-bg px-3 py-2 text-[1.0625rem] placeholder:text-dim focus:border-eat focus:outline-none"
                />
                <div className="grid grid-cols-[1fr_2fr] gap-2">
                  <button
                    onClick={() => {
                      setText('')
                      setMode('view')
                    }}
                    className={secondary}
                  >
                    Cancelar
                  </button>
                  <BusyButton busy="A guardar…" disabled={!text.trim()} onClick={writeInstead} className={primary}>
                    Enviar
                  </BusyButton>
                </div>
              </div>
            )}
          </div>
        )}

        {analysed && (
          <>
            <div>
              <p className="num text-[2rem]">
                {current.is_estimate ? '≈ ' : ''}
                {fmtKcal(totals.kcal)} kcal
              </p>
              <p className="text-[0.9375rem] text-dim tabular-nums">
                <span className={proteinOk ? 'text-protein' : ''}>Proteína {fmtInt(totals.protein)} g</span>, hidratos{' '}
                {fmtInt(totals.carbs)} g, gordura {fmtInt(totals.fat)} g
              </p>
            </div>
            {current.model_reserve && current.deleted_at == null && !reanalysing && (
              <div className="space-y-2 rounded-xl bg-surface2 px-3 py-2">
                <p className="text-[0.875rem] text-dim">
                  A IA principal não respondeu a tempo ou chegou ao limite de hoje; esta foto foi lida por outra que
                  acerta menos nas porções. Confirma as quantidades ou analisa outra vez mais logo.
                </p>
                <button onClick={() => void rereadPhoto()} className="min-h-11 text-[0.9375rem] text-eat">
                  Analisar outra vez
                </button>
              </div>
            )}
            {current.analysis_error && (current.photo_paths?.length ?? 0) > 0 && current.deleted_at == null && (
              <p className="text-[0.875rem] text-attn">
                A foto nova não foi analisada. {splitStoredError(current.analysis_error).message} Junta o que faltava
                em «Corrigir por texto».
              </p>
            )}

            {shareStuck && current.deleted_at == null && (
              <p className="text-[0.875rem] text-attn">
                Não consegui partilhar com {joinNames(goingTo.map((p) => p.name))}. Toca em «Partilhar com …» para tentar
                outra vez.
              </p>
            )}

            {/* Quantidade (H11): as maneiras de mexer no quanto comeste num só
                bloco — a porção e as gramas de cada item; corrigir por texto,
                o que sobrou e a divisão ao partilhar como ações secundárias. */}
            <section aria-label="Quantidade" className="space-y-3">
              <p className="label">Quantidade</p>
              {mode === 'view' && !dirty && !reanalysing && !splitPending && canChangePortion(current) && (
                <div className="space-y-2">
                  {orderPeople != null && (
                    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2">
                      <p className="text-[0.9375rem]">
                        <span className="font-semibold">Pedido para {orderPeople}</span> ,{' '}
                        {orderPeople === 2 ? 'divide em ½' : 'escolhe a tua porção'}
                      </p>
                      {halfWith && (
                        <button
                          onClick={() => {
                            setSharing(halfWith)
                            setMode('share')
                          }}
                          className="min-h-11 text-[0.9375rem] text-eat"
                        >
                          ou partilha a meias
                        </button>
                      )}
                    </div>
                  )}
                  {(scopeToggle || copyPeople.length > 0) && (
                    <div className="flex flex-wrap gap-2">
                      {scopeToggle}
                      {copyPeople.length > 0 && (
                        <ScopeToggle on={alsoCopies} onChange={setAlsoCopies}>
                          Também {copyCount > 1 ? 'nas' : 'na'} de {joinNames(copyPeople.map((p) => p.name))}
                        </ScopeToggle>
                      )}
                    </div>
                  )}
                  <PortionRow value={factor} onPick={pickPortion} />
                </div>
              )}
              {current.deleted_at == null && current.questions && (
                <PerguntasIA key={current.id} questions={current.questions} onAnswer={answerQuestions} />
              )}
              <ItemList items={items} onChange={setItems} readOnly={current.deleted_at != null} />
              {/* Só nas refeições analisadas: numa que falhou, «Tentar outra vez»
                  trocaria os alimentos juntados. */}
              {current.deleted_at == null && (current.status === 'ok' || current.status === 'por_rever') && (
                <button
                  onClick={() => sheet.open('barras', { refeicao: current.id })}
                  disabled={dirty}
                  className="min-h-11 w-full rounded-xl border border-line text-[0.9375rem] text-eat disabled:text-dim"
                >
                  {dirty ? 'Guarda as alterações para juntar alimentos' : '＋ Alimento'}
                </button>
              )}
              <LeftoversNote meal={current} />
              {current.deleted_at == null && (
                <>
                  {mode === 'share' && sharing && (
                    <div ref={chooser} className="scroll-mb-4">
                      <ShareChooser
                        me={me}
                        other={sharing.name}
                        scope={scopeToggle}
                        onPick={(split) => shareTo(sharing, split)}
                        onCancel={() => {
                          setSharing(null)
                          setMode('view')
                        }}
                      />
                    </div>
                  )}
                  {mode === 'correct' && (
                    <div className="space-y-2">
                      <input
                        autoFocus
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        placeholder="Ex.: o arroz era metade, sem queijo"
                        enterKeyHint="send"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && text.trim()) void runBusy('A corrigir…', () => correct(text.trim()))
                        }}
                        className="h-12 w-full rounded-xl border border-line bg-bg px-3 text-[1.0625rem] placeholder:text-dim focus:border-eat focus:outline-none"
                      />
                      <div className="grid grid-cols-[1fr_2fr] gap-2">
                        <button
                          onClick={() => {
                            setText('')
                            setMode('view')
                          }}
                          className={secondary}
                        >
                          Cancelar
                        </button>
                        <BusyButton busy="A corrigir…" disabled={!text.trim()} onClick={() => correct(text.trim())} className={primary}>
                          Corrigir
                        </BusyButton>
                      </div>
                    </div>
                  )}
                  {mode === 'view' && (
                    <div className="grid grid-cols-2 gap-2 text-[0.9375rem] [&>*]:flex [&>*]:min-h-11 [&>*]:items-center [&>*]:justify-center [&>*]:rounded-xl [&>*]:border [&>*]:border-line [&>*]:px-3 [&>*]:text-center [&>*]:leading-tight">
                      <button onClick={() => setMode('correct')} className="text-eat">
                        Corrigir por texto
                      </button>
                      <LeftoversButton meal={current} onDone={() => void load()} className="text-eat" />
                      {people.map((p) =>
                        // Uma cópia não se partilha de volta com quem a partilhou.
                        p.from ? null : p.shared || shared.includes(p.user_id) || (shareWith.includes(p.user_id) && !shareStuck) ? (
                          // Um estado, não um botão: sem contorno.
                          <span key={p.user_id} className="!border-transparent bg-surface2 text-dim">
                            <span>
                              Partilhada com <span className="whitespace-nowrap">{p.name} ✓</span>
                            </span>
                          </span>
                        ) : (
                          <button
                            key={p.user_id}
                            onClick={() => {
                              setSharing(p)
                              setMode('share')
                            }}
                            className="text-eat"
                          >
                            Partilhar com {p.name}
                          </button>
                        ),
                      )}
                    </div>
                  )}
                </>
              )}
            </section>

            {current.deleted_at == null && (
              <>
                {suggest && mode === 'view' && (
                  <div className="space-y-2 rounded-2xl border border-line p-3">
                    <p className="text-[0.9375rem]">Registas isto muitas vezes. Guardar como favorita?</p>
                    <div className="flex gap-2">
                      <button onClick={() => setMode('favorite')} className="min-h-11 flex-1 rounded-xl bg-eat font-semibold text-bg">
                        Guardar
                      </button>
                      <button
                        onClick={() => {
                          setSuggest(false)
                          void update({ dismissed_hints: [...(profile.dismissed_hints ?? []), patternKey(current.items)] })
                        }}
                        className="min-h-11 px-3 text-[0.9375rem] text-dim"
                      >
                        Não voltar a perguntar
                      </button>
                    </div>
                  </div>
                )}
                {mode === 'view' && (
                  // As ações que ficaram (decisão 174) em botões de 44 px, 2 por linha.
                  <div className="grid grid-cols-2 gap-2 text-[0.9375rem] [&>*]:flex [&>*]:min-h-11 [&>*]:items-center [&>*]:justify-center [&>*]:rounded-xl [&>*]:border [&>*]:border-line [&>*]:px-3 [&>*]:text-center [&>*]:leading-tight">
                    <button onClick={() => setMode('when')} className="text-eat">
                      Mudar dia ou refeição
                    </button>
                    {(current.photo_paths?.length ?? 0) < MAX_MEAL_PHOTOS && (
                      <AttachPhotoButton meal={current} onDone={() => void load()} className="text-eat">
                        Juntar foto
                      </AttachPhotoButton>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {mode === 'favorite' && (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[0.8125rem] text-dim">Nome da favorita</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-12 w-full rounded-xl border border-line bg-bg px-3 focus:border-eat focus:outline-none"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              {SLOTS.map((s) => (
                <button
                  key={s}
                  onClick={() => setSlot(s)}
                  aria-pressed={s === slot}
                  className={chip(s === slot)}
                >
                  {SLOT_LABEL[s]}
                </button>
              ))}
            </div>
          </div>
        )}

        {mode === 'when' && (
          <PickWhen
            today={today}
            initial={{ date: current.date, slot: mealSlot }}
            action="Mudar"
            unchanged={(date, slot) => date === current.date && slot === mealSlot}
            onPick={(date, slot) => moveTo(date, slot)}
            onCancel={() => setMode('view')}
          />
        )}

      </div>
    </BottomSheet>
  )
}

// Escolher dia (qualquer um) e refeição: para mudar esta ou copiá-la.
function PickWhen({
  today,
  initial,
  action,
  unchanged,
  onPick,
  onCancel,
}: {
  today: string
  initial: When
  action: string
  unchanged?: (date: string, slot: Slot) => boolean
  onPick: (date: string, slot: Slot, label: string) => unknown
  onCancel?: () => void
}) {
  const [when, setWhen] = useState<When>(initial)
  // «Agora» é a refeição desta hora.
  const slot = when.slot === 'agora' ? slotOf(new Date()) : when.slot
  return (
    <div className="space-y-3">
      <WhenPicker today={today} value={when} onChange={setWhen} />
      <div className={onCancel ? 'grid grid-cols-[1fr_2fr] gap-2' : ''}>
        {onCancel && (
          <button onClick={onCancel} className="min-h-12 rounded-xl bg-surface2 text-[0.9375rem]">
            Cancelar
          </button>
        )}
        <BusyButton
          busy="A mudar…"
          disabled={slot == null || (unchanged?.(when.date, slot) ?? false)}
          onClick={() => slot && onPick(when.date, slot, whenLabel(when, today))}
          className="min-h-12 w-full rounded-xl bg-eat font-semibold text-bg disabled:opacity-40"
        >
          {action}
        </BusyButton>
      </div>
    </div>
  )
}

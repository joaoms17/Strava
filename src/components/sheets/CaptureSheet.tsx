import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import BottomSheet from '../ui/BottomSheet'
import PhotoButton from '../ui/PhotoButton'
import WhenPicker from '../ui/WhenPicker'
import Icon from '../ui/Icon'
import DitarButton from '../ui/DitarButton'
import { TAG_LABEL, chip, toggle } from '../ui/Chips'
import { supabase } from '../../lib/supabase'
import { useSheet } from '../../lib/sheet'
import { useToast } from '../../lib/toast'
import { useReadyProfile } from '../../lib/profile'
import { localCalendarDate, nutritionalDay } from '../../lib/day'
import { fmtKcal } from '../../lib/format'
import { logFavorite } from '../../lib/meal-actions'
import { enqueueCapture } from '../../lib/capture-queue'
import { exifDateTimeOf } from '../../lib/exif'
import {
  MAX_MEAL_PHOTOS,
  clearPendingCamera,
  loadCaptureDraft,
  peekPendingCamera,
  saveCaptureDraft,
} from '../../lib/capture'
import { BusyLabel, runBusy, useBusyKey } from '../../lib/busy'
import { loadActiveDiet } from '../../lib/diets'
import { useSignedUrls } from '../../lib/photos'
import { usePeople } from '../../lib/people'
import { useAccounts } from '../../lib/accounts'
import { AlsoFor } from '../Porcao'
import Thumb from '../ui/Thumb'
import { LeftoversQuestion } from '../Sobras'
import {
  dayLabel,
  needsSlot,
  slotForRanking,
  whenApi,
  whenFromParams,
  whenLabel,
  whenParams,
  type When,
} from '../../lib/when'
import { favoritesGrid } from '../../../api/_lib/rules/favoritos'
import { photoInstant } from '../../../api/_lib/rules/captura'
import { lisbonClock } from '../../../api/_lib/rules/momentos'
import type { Diet, Favorite, Slot } from '../../lib/types'
import { favoriteThumb } from '../../lib/favorites'

// Registar: tudo numa folha, em duas camadas guiadas pelo uso real (H10). Em
// cima o «Quando» (dia e refeição, com «Agora» por defeito), o campo para
// escrever, Fotografar e Galeria; por baixo um «Repetir» só (favoritas e
// histórico, com pesquisa) e uma linha de ícones para o código de barras e o
// menu. O que se escolhe no «Quando» vale para tudo o que se regista daqui.
// As favoritas à vista no ＋; as outras estão em «Procurar».
const QUICK_FAVORITES = 8

export default function CaptureSheet() {
  const profile = useReadyProfile()
  const sheet = useSheet()
  const toast = useToast()
  const [location, navigate] = useLocation()
  const [now] = useState(() => new Date())
  const [more, setMore] = useState(false)
  const today = nutritionalDay(now, profile.nutrition_day_cutoff_hour)
  const viewing = /^\/hoje\/(\d{4}-\d{2}-\d{2})$/.exec(location)?.[1]
  const [when, setWhen] = useState<When>(() =>
    whenFromParams(sheet.params, today, viewing && viewing < today ? viewing : null),
  )
  const [text, setText] = useState('')
  // Fotos desta refeição (a da câmara chega já aqui): com fotos, o campo é
  // a nota delas.
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>(() =>
    (peekPendingCamera() ?? []).map((file) => ({ file, url: URL.createObjectURL(file) })),
  )
  const [tags, setTags] = useState<string[]>([])
  // «Também para …»: comeram o mesmo; segue para essa pessoa quando a análise acabar.
  const people = usePeople()
  const [shareWith, setShareWith] = useState<string[]>([])
  // Como comeram (só com uma pessoa): a parte de quem regista, 0,5 a meias;
  // null, cada um comeu isto tudo (como antes).
  const [split, setSplit] = useState<number | null>(null)
  const { accounts, currentId } = useAccounts()
  const me = accounts.find((a) => a.user_id === currentId)?.name ?? 'Eu'
  const sharingWith = people.filter((p) => shareWith.includes(p.user_id))
  const [sendKey, busy] = useBusyKey()
  const [askSlot, setAskSlot] = useState(false)
  // O rascunho guardado (fotos e texto de antes): lê-se uma vez ao abrir;
  // até lá nada se grava por cima. A foto da câmara vem primeiro.
  const [draftReady, setDraftReady] = useState(() => photos.length > 0)
  const sent = useRef(false)
  const latest = useRef({ photos, text, tags })
  latest.current = { photos, text, tags }
  const ready = useRef(draftReady)
  ready.current = draftReady
  // Dia da foto (hora EXIF) quando se regista «Agora»: pode não ser hoje.
  const [photoDay, setPhotoDay] = useState<string | null>(null)
  const [favorites, setFavorites] = useState<Favorite[] | null>(null)
  const [weighedToday, setWeighedToday] = useState(true)
  const [diet, setDiet] = useState<Diet | null>(null)
  const textBox = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const refSlot = slotForRanking(when, now)
  const api = whenApi(when, today)
  const isNow = Object.keys(api).length === 0
  const hasContent = text.trim().length > 0 || photos.length > 0
  const reviewing = photos.length > 0

  useEffect(() => clearPendingCamera(), [])

  useEffect(() => {
    if (draftReady) return
    let alive = true
    void loadCaptureDraft().then((draft) => {
      if (!alive) return
      if (draft) {
        setPhotos(draft.photos.map((file) => ({ file, url: URL.createObjectURL(file) })))
        setText(draft.text)
        setTags(draft.tags)
      }
      setDraftReady(true)
    })
    return () => {
      alive = false
    }
  }, [])

  // O rascunho acompanha o que se escreve e as fotos (e grava-se ao fechar).
  useEffect(() => {
    if (!draftReady || sent.current) return
    const timer = setTimeout(() => {
      if (!sent.current) void saveCaptureDraft({ photos: photos.map((p) => p.file), text, tags })
    }, 400)
    return () => clearTimeout(timer)
  }, [draftReady, photos, text, tags])
  useEffect(
    () => () => {
      if (!ready.current || sent.current) return
      const { photos: files, text: written, tags: marks } = latest.current
      void saveCaptureDraft({ photos: files.map((p) => p.file), text: written, tags: marks })
    },
    [],
  )

  useEffect(() => {
    const first = photos[0]?.file
    if (!first) {
      setPhotoDay(null)
      return
    }
    let alive = true
    void exifDateTimeOf(first).then((exif) => {
      const at = photoInstant({ exif, lastModified: null, now: new Date() })
      if (alive) setPhotoDay(at ? nutritionalDay(at, profile.nutrition_day_cutoff_hour) : null)
    })
    return () => {
      alive = false
    }
  }, [photos, profile.nutrition_day_cutoff_hour])

  function addPhotos(files: File[]) {
    const room = MAX_MEAL_PHOTOS - photos.length
    if (room <= 0) {
      toast(`Até ${MAX_MEAL_PHOTOS} fotos por refeição.`)
      return
    }
    setPhotos([...photos, ...files.slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file) }))])
  }

  function removePhoto(i: number) {
    URL.revokeObjectURL(photos[i]!.url)
    setPhotos(photos.filter((_, j) => j !== i))
  }

  useEffect(() => {
    let alive = true
    void Promise.all([
      supabase.from('favorites').select('*').eq('kind', 'meal').eq('archived', false),
      supabase.from('weights').select('date').eq('date', localCalendarDate()),
      loadActiveDiet(),
    ]).then(([{ data: favRows }, { data: weights }, activeDiet]) => {
      if (!alive) return
      setFavorites((favRows ?? []) as Favorite[])
      setWeighedToday((weights ?? []).length > 0)
      setDiet(activeDiet)
    })
    return () => {
      alive = false
    }
  }, [])

  // A dieta que segues: as favoritas desta refeição (a habitual primeiro).
  const dietOptions = useMemo(() => {
    const byId = new Map((favorites ?? []).map((f) => [f.id, f]))
    return (diet?.meals[refSlot] ?? []).map((id) => byId.get(id)).filter((f): f is Favorite => !!f)
  }, [diet, favorites, refSlot])
  // H10: a dieta sai do destaque (nunca foi usada), mas quem a segue vê as
  // dela primeiro na grelha do «Repetir»; continua em Favoritas › Dieta.
  const quick = useMemo(() => {
    const fromDiet = dietOptions.slice(0, QUICK_FAVORITES).map((favorite) => ({ favorite, dietSlot: refSlot as Slot | null }))
    const rest = favoritesGrid(favorites ?? [], refSlot, dietOptions.map((f) => f.id), QUICK_FAVORITES - fromDiet.length)
    return [...fromDiet, ...rest.map((favorite) => ({ favorite, dietSlot: null as Slot | null }))]
  }, [favorites, refSlot, dietOptions])
  const favUrls = useSignedUrls(quick.map((q) => favoriteThumb(q.favorite)))
  const weighDot = !weighedToday && lisbonClock(now).hour < 11
  const label = whenLabel(when, today)

  // Num dia passado a refeição é obrigatória: assinala-a e não regista.
  function slotChosen(): boolean {
    if (!needsSlot(when)) return true
    setAskSlot(true)
    toast('Escolhe primeiro a refeição (pequeno-almoço, almoço…).')
    return false
  }

  function changeWhen(next: When) {
    setWhen(next)
    setAskSlot(false)
  }

  // Num dia que não está à vista, o aviso leva lá.
  function seeDay(): { label: string; run: () => void }[] {
    const shown = viewing ?? today
    return when.date === shown ? [] : [{ label: 'Ver', run: () => navigate(when.date === today ? '/hoje' : `/hoje/${when.date}`) }]
  }

  async function send() {
    if (!hasContent || !slotChosen()) return
    try {
      let takenAt: string | null = null
      if (isNow) {
        const at = new Date()
        const exif = photos[0] ? await exifDateTimeOf(photos[0].file) : null
        takenAt = (photoInstant({ exif, lastModified: null, now: at }) ?? at).toISOString()
      }
      await enqueueCapture({
        files: photos.map((p) => p.file),
        // Com fotos, o que se escreve é a nota (a IA lê-a com a foto).
        text: reviewing ? null : text.trim() || null,
        note: reviewing ? text.trim() || null : null,
        tags,
        taken_at: takenAt,
        date: api.date ?? null,
        slot: api.slot ?? null,
        share_with: sharingWith.map((p) => p.user_id),
        share_split: sharingWith.length === 1 ? split : null,
      })
      sent.current = true
      await saveCaptureDraft(null)
      sheet.close()
      if (!isNow) toast(`A analisar: ${label}`, seeDay())
      // «Agora» com uma foto antiga: vai para o dia da foto, e diz-se.
      else if (takenAt && otherPhotoDay) {
        const day = nutritionalDay(new Date(takenAt), profile.nutrition_day_cutoff_hour)
        const shown = viewing ?? today
        toast(
          `A analisar: ${dayLabel(day, today).toLowerCase()}, à hora da foto`,
          day === shown ? [] : [{ label: 'Ver', run: () => navigate(day === today ? '/hoje' : `/hoje/${day}`) }],
        )
      }
    } catch {
      toast('Não consegui guardar. Tenta outra vez.')
    }
  }

  const sendNow = () => void runBusy('A guardar…', send, sendKey)

  // Fechar com uma foto por registar: fica no rascunho e o aviso leva lá.
  function close() {
    if (photos.length > 0 && !sent.current) {
      toast('A foto ficou guardada para registar.', [{ label: 'Abrir', run: () => sheet.open('registar') }])
    }
    sheet.close()
  }

  // Favorita (ou da dieta) no «Quando» escolhido; da dieta fica na refeição
  // dela mesmo com «Agora».
  // Registou-se outra coisa (favorita, igual a ontem): o texto escrito não
  // volta na próxima vez.
  function forgetDraft() {
    sent.current = true
    void saveCaptureDraft(null)
  }

  function pickFavorite(favorite: Favorite, dietSlot: Slot | null = null) {
    if (!slotChosen()) return
    forgetDraft()
    sheet.close()
    void runBusy('A registar…', () =>
      logFavorite(favorite, api.date ?? null, toast, api.slot ?? dietSlot, isNow ? null : label),
    )
  }

  function open(name: 'barras' | 'repetir' | 'menu' | 'livre', extra: Record<string, string> = {}) {
    sheet.open(name, { ...whenParams(when, today), ...extra })
  }

  const big =
    'flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-2xl font-display text-[1.125rem] font-bold tracking-[0.06em] uppercase'
  const pastParam: Record<string, string> = when.date !== today ? { data: when.date } : {}
  const otherPhotoDay = isNow && reviewing && photoDay != null && photoDay !== today

  return (
    <BottomSheet
      onClose={close}
      footer={
        hasContent ? (
          <button
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={sendNow}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-eat font-display text-[1.125rem] font-bold tracking-[0.04em] text-bg uppercase"
          >
            {busy ? (
              <BusyLabel text="A guardar…" />
            ) : otherPhotoDay ? (
              <>Registar, {dayLabel(photoDay, today).toLowerCase()} (hora da foto)</>
            ) : (
              <>Registar, {isNow ? 'agora' : label}</>
            )}
          </button>
        ) : undefined
      }
    >
      <div className="space-y-4 pb-2">
        <WhenPicker today={today} value={when} onChange={changeWhen} highlight={askSlot} />

        {reviewing && (
          <div className="space-y-2">
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none]">
              {photos.map((p, i) => (
                <div key={p.url} className="relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl">
                  <img loading="lazy" decoding="async" src={p.url} alt="" className="h-full w-full object-cover" />
                  <button
                    onClick={() => removePhoto(i)}
                    aria-label={`Tirar a foto ${i + 1}`}
                    className="absolute top-1 right-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white"
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>
              ))}
              {photos.length < MAX_MEAL_PHOTOS && (
                <label className="flex h-28 w-28 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-line text-[0.8125rem] text-dim">
                  <Icon name="camera" size={24} />
                  Outra foto
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    aria-label="Outra foto"
                    className="hidden"
                    onChange={(e) => {
                      const files = [...(e.target.files ?? [])]
                      e.target.value = ''
                      if (files.length) addPhotos(files)
                    }}
                  />
                </label>
              )}
            </div>
            {/* Pouco depois de uma refeição por foto: «Isto é o que sobrou…?» (Registar continua a criar outra). */}
            <LeftoversQuestion
              file={photos.length === 1 ? photos[0]!.file : null}
              active={isNow}
              note={text}
              onApplied={() => {
                forgetDraft()
                sheet.close()
              }}
            />
            <p className="text-[0.8125rem] text-dim">
              Junta uma nota se quiseres (o que não se vê, o que sobrou) e carrega em Registar.
            </p>
          </div>
        )}

        <div className="relative">
          <textarea
            ref={textBox}
            rows={3}
            enterKeyHint="send"
            aria-label={reviewing ? 'Nota da foto' : 'O que comeste'}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => {
              // Depois de o teclado abrir, o campo fica à vista.
              const box = e.currentTarget
              window.setTimeout(() => box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 300)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && text.trim()) {
                e.preventDefault()
                sendNow()
              }
            }}
            placeholder={
              reviewing
                ? 'Nota (opcional). Ex.: comi metade do arroz, molho à parte, frito em azeite'
                : 'O que comeste? Ex.: 2 ovos mexidos, torrada, café com leite'
            }
            className={`block w-full resize-none rounded-2xl border border-line bg-bg px-4 py-3 text-[1.0625rem] placeholder:text-dim focus:border-eat focus:outline-none ${
              reviewing ? 'pr-14' : 'pr-24'
            }`}
          />
          {/* 🎤 Ditar com a voz do telemóvel; sem ela, fica só o microfone do teclado. */}
          <div className="absolute top-2 right-2 flex">
            <DitarButton value={text} onChange={setText} compact />
            {!reviewing && (
              <button
                onClick={() => fileInput.current?.click()}
                aria-label="Juntar foto ao texto"
                className="flex h-11 w-11 items-center justify-center rounded-xl text-dim"
              >
                <Icon name="camera" size={22} />
              </button>
            )}
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              if (files.length) addPhotos(files)
            }}
          />
        </div>
        {hasContent ? (
          <div className="-mx-4 -mt-2 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none]">
            {Object.entries(TAG_LABEL).map(([tag, tagLabel]) => (
              <button
                key={tag}
                onClick={() => {
                  setTags(toggle(tags, tag))
                  // «Comi metade» e uma divisão ao partilhar cortavam o prato duas vezes.
                  if (tag === 'comi_metade' && !tags.includes(tag)) setSplit(null)
                }}
                className={`${chip(tags.includes(tag))} shrink-0 whitespace-nowrap`}
              >
                {tagLabel}
              </button>
            ))}
          </div>
        ) : (
          <p className="-mt-2 text-[0.8125rem] text-dim">Escreve, ou toca no 🎤 e diz o que comeste. A conta chega sozinha.</p>
        )}
        {hasContent && people.length > 0 && (
          <AlsoFor
            className="-mt-1"
            people={people}
            me={me}
            shareWith={shareWith}
            split={split}
            onShareWith={setShareWith}
            onSplit={(value) => {
              setSplit(value)
              if (value != null) setTags((marks) => marks.filter((mark) => mark !== 'comi_metade'))
            }}
          />
        )}

        {reviewing ? (
          <button
            onClick={() => {
              for (const p of photos) URL.revokeObjectURL(p.url)
              setPhotos([])
              setText('')
            }}
            className="min-h-11 w-full text-[0.9375rem] text-dim"
          >
            Cancelar a foto
          </button>
        ) : (
          <>
        <div className="grid grid-cols-2 gap-3">
          {/* A foto fica aqui para a nota; só segue com «Registar». */}
          <label className={`cursor-pointer ${big} bg-eat text-bg`}>
            <Icon name="camera" size={28} />
            Fotografar
            <input
              type="file"
              accept="image/*"
              capture="environment"
              aria-label="Fotografar"
              className="hidden"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])]
                e.target.value = ''
                if (files.length) addPhotos(files.slice(0, 1))
              }}
            />
          </label>
          <PhotoButton
            source="gallery"
            date={api.date ?? null}
            slot={api.slot ?? null}
            className={`${big} border border-line bg-surface2`}
          >
            <Icon name="gallery" size={28} />
            Galeria
          </PhotoButton>
        </div>
        {/* H10: por baixo, um «Repetir» só (as favoritas desta hora e, em
            «Procurar», todas as favoritas e o histórico com pesquisa). */}
        <section className="space-y-2" aria-label="Repetir">
          <h3 className="label">Repetir</h3>
          {favorites != null && favorites.length === 0 ? (
            <p className="rounded-xl bg-surface2 px-3 py-3 text-[0.8125rem] text-dim">
              Guarda as refeições que repetes na ☆ de uma refeição ou em «Nova favorita». Depois registas com 1 toque.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {quick.map(({ favorite, dietSlot }) => (
                <button
                  key={favorite.id}
                  onClick={() => pickFavorite(favorite, dietSlot)}
                  className="flex min-h-14 items-center gap-2 rounded-xl bg-surface2 p-1.5 pr-3 text-left"
                >
                  <Thumb url={favUrls[favoriteThumb(favorite) ?? ''] ?? null} size={42} />
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-[0.9375rem] leading-tight">{favorite.name}</span>
                    <span className="block text-[0.8125rem] text-dim tabular-nums">{fmtKcal(favorite.kcal)} kcal</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {/* ＋ Alimento: os alimentos mais usados neste momento, vários de uma
              vez (a mesma folha do código de barras, a abrir na lista). */}
          <button
            onClick={() => open('barras')}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-left"
          >
            <Icon name="plus" size={20} className="shrink-0 text-eat" />
            <span className="min-w-0 flex-1 text-[0.9375rem]">Alimento, os teus mais usados</span>
            <Icon name="chevron" size={18} className="shrink-0 text-dim" />
          </button>
          <button
            onClick={() => open('repetir')}
            className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-line px-3 text-left"
          >
            <Icon name="repeat" size={20} className="shrink-0 text-eat" />
            <span className="min-w-0 flex-1 text-[0.9375rem]">Procurar nas favoritas e no histórico</span>
            <Icon name="chevron" size={18} className="shrink-0 text-dim" />
          </button>
        </section>

        {/* Lei de Hick: as formas pouco usadas (código de barras, menu, nova
            favorita) ficam fechadas atrás de «Mais formas» e abrem no próprio
            sítio; a seta roda para baixo. */}
        <div className="rounded-xl border border-line">
          <button
            onClick={() => setMore(!more)}
            aria-expanded={more}
            className="flex min-h-12 w-full items-center gap-3 px-3 text-left text-[0.9375rem] text-dim"
          >
            <span className="min-w-0 flex-1">Mais formas de registar</span>
            <Icon name="chevron" size={18} className={`shrink-0 transition-transform duration-300 ${more ? 'rotate-90' : ''}`} />
          </button>
          <div className={`reveal ${more ? 'reveal-open' : ''}`} inert={!more}>
            <div className="overflow-hidden">
              {(
                [
                  ['barcode', 'Código de barras', () => open('barras', { ler: '1' })],
                  ['plate', 'Refeição livre, só as kcal', () => open('livre')],
                  ['menu', 'Fotografar um menu', () => open('menu')],
                  ['star', 'Nova favorita', () => sheet.open('nova-favorita')],
                ] as const
              ).map(([icon, text, run]) => (
                <button
                  key={icon}
                  onClick={run}
                  className="flex min-h-12 w-full items-center gap-3 border-t border-line px-3 text-left text-[0.9375rem]"
                >
                  <Icon name={icon} size={20} className="shrink-0 text-eat" />
                  {text}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            onClick={() => sheet.open('peso', pastParam)}
            className="relative flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-surface2 font-display text-[1.0625rem] font-bold tracking-[0.06em] uppercase"
          >
            <Icon name="scale" size={20} /> Peso
            {weighDot && <span className="absolute top-2 right-3 h-2 w-2 rounded-full bg-eat" aria-label="por fazer hoje" />}
          </button>
          <button
            onClick={() => sheet.open('medidas')}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-surface2 font-display text-[1.0625rem] font-bold tracking-[0.06em] uppercase"
          >
            <Icon name="ruler" size={20} /> Medidas
          </button>
          <button
            onClick={() => sheet.open('treino', pastParam)}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-surface2 font-display text-[1.0625rem] font-bold tracking-[0.06em] uppercase"
          >
            <Icon name="bike" size={20} /> Treino
          </button>
        </div>
          </>
        )}
      </div>
    </BottomSheet>
  )
}

import { lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Link, Redirect, Route, Switch, useLocation } from 'wouter'
import { supabase, supabaseConfigured } from './lib/supabase'
import { ProfileProvider, useProfile } from './lib/profile'
import { ToastProvider, useToast } from './lib/toast'
import { useSheet } from './lib/sheet'
import { useQueueCount } from './lib/sync'
import { onDuplicate, useCaptureSync } from './lib/capture-queue'
import { checkPush, savedPushPrefs } from './lib/push'
import { isBusy } from './lib/busy'
import { fmtDayShort } from './lib/format'
import { nutritionalDay } from './lib/day'
import Login from './components/Login'
import Welcome from './components/Welcome'
import PeopleSwitcher from './components/PeopleSwitcher'
import { startAccountTracking, storedSession, useAccounts } from './lib/accounts'
import { setActiveUser } from './lib/scoped'
import { sessionEnded } from '../api/_lib/rules/pessoas'
import RecoverPassword from './components/RecoverPassword'
import { bootUrl } from './lib/boot-url'
import { canGoBackInApp, installNavIndex } from './lib/nav-history'
import TabBar from './components/TabBar'
import BusyLayer from './components/ui/BusyLayer'
import Icon from './components/ui/Icon'
import CaptureSheet from './components/sheets/CaptureSheet'
import WeighSheet from './components/sheets/WeighSheet'
import MealSheet from './components/sheets/MealSheet'
import GallerySheet from './components/sheets/GallerySheet'
import RepeatSheet from './components/sheets/RepeatSheet'
import NoteSheet from './components/sheets/NoteSheet'
import LivreSheet from './components/sheets/LivreSheet'
import TreinoSheet from './components/sheets/TreinoSheet'
import LogWorkoutSheet from './components/sheets/LogWorkoutSheet'
import JaFizSheet from './components/sheets/JaFizSheet'
import ConfirmWorkoutSheet from './components/sheets/ConfirmWorkoutSheet'
import Hoje from './screens/Hoje'
import Favoritos from './screens/Favoritos'
import Definicoes from './screens/Definicoes'

// Os ecrãs com gráficos carregam o recharts num chunk à parte. Com uma versão
// nova à espera (main.tsx só recarrega sem nada a meio), os ficheiros da
// antiga podem já não existir: recarrega uma vez em vez de falhar.
const RELOADED = 'regresso.recarregou'
function screen<T extends ComponentType>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().then(
      (module) => {
        try {
          sessionStorage.removeItem(RELOADED)
        } catch {
          // sem armazenamento
        }
        return module
      },
      (err: unknown) => {
        let again = true
        try {
          again = sessionStorage.getItem(RELOADED) === '1'
          sessionStorage.setItem(RELOADED, '1')
        } catch {
          // sem armazenamento: não arrisca recarregar sem parar
        }
        if (again) throw err
        window.location.reload()
        return new Promise<never>(() => {})
      },
    ),
  )
}
const Balanco = screen(() => import('./screens/Balanco'))
const Corpo = screen(() => import('./screens/Corpo'))
const Treino = screen(() => import('./screens/Treino'))
const Avancado = screen(() => import('./screens/Avancado'))
const Arquivo = screen(() => import('./screens/Arquivo'))
const MedidasHistorico = screen(() => import('./screens/MedidasHistorico'))
// A «Pergunta à app» (e a validação das ações) só carrega quando se abre.
const PerguntaSheet = screen(() => import('./components/sheets/PerguntaSheet'))
// As folhas de uso raro também (P2): o chunk principal fica mais leve. As do
// registo de todos os dias (＋, peso, refeição, treino) ficam no principal.
const NewFavoriteSheet = screen(() => import('./components/sheets/NewFavoriteSheet'))
const DietSheet = screen(() => import('./components/sheets/DietSheet'))
const PersonSheet = screen(() => import('./components/sheets/PersonSheet'))
const BarcodeSheet = screen(() => import('./components/sheets/BarcodeSheet'))
const MenuSheet = screen(() => import('./components/sheets/MenuSheet'))
const ReviewSheet = screen(() => import('./components/sheets/ReviewSheet'))
const TemplateSheet = screen(() => import('./components/sheets/TemplateSheet'))
const SplitSheet = screen(() => import('./components/sheets/SplitSheet'))
const DizerTreinoSheet = screen(() => import('./components/sheets/DizerTreinoSheet'))
const ProjecaoSheet = screen(() => import('./components/sheets/ProjecaoSheet'))
const MesSheet = screen(() => import('./components/sheets/MesSheet'))
const MedidasSheet = screen(() => import('./components/sheets/MedidasSheet'))
const ComoMedirSheet = screen(() => import('./components/sheets/MedidasSheet').then((m) => ({ default: m.ComoMedirSheet })))

// H12: cada entrada do histórico sabe se tem outra da app antes de si.
if (typeof window !== 'undefined') installNavIndex()

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg p-6">
      <div className="max-w-sm space-y-3 text-center text-[0.9375rem] text-dim">{children}</div>
    </div>
  )
}

const PARENT: [RegExp, string][] = [
  [/^\/corpo\/.+/, '/corpo'],
  [/^\/treino\/.+/, '/treino'],
  [/^\/definicoes\/arquivo\/.+/, '/definicoes/arquivo'],
  [/^\/definicoes\/.+/, '/definicoes'],
  [/^\/(definicoes|favoritos)/, '/hoje'],
]

const TITLES: [RegExp, string][] = [
  [/^\/balanco/, 'Balanço'],
  [/^\/treino/, 'Treino'],
  [/^\/corpo\/medidas/, 'Medidas'],
  [/^\/corpo/, 'Corpo'],
  [/^\/favoritos/, 'Favoritas'],
  [/^\/definicoes\/avancado/, 'Avançado'],
  [/^\/definicoes\/arquivo/, 'Arquivo'],
  [/^\/definicoes/, 'Definições'],
]

// No PC, os separadores principais usam a largura toda (2 colunas); as
// definições, o arquivo e as listas ficam numa coluna de leitura.
function pcWidth(location: string): string {
  return /^\/(hoje|balanco|treino|corpo)(\/|$)/.test(location) ? 'lg:max-w-5xl' : 'lg:max-w-2xl'
}

function Header({ belowSwitcher = false }: { belowSwitcher?: boolean }) {
  const [location, navigate] = useLocation()
  const { profile } = useProfile()
  const queued = useQueueCount()
  const parent = PARENT.find(([re]) => re.test(location))?.[1]
  const today = nutritionalDay(new Date(), profile?.nutrition_day_cutoff_hour ?? 4)
  const hojeDate = /^\/hoje\/(\d{4}-\d{2}-\d{2})/.exec(location)?.[1] ?? today
  const title = location.startsWith('/hoje')
    ? fmtDayShort(hojeDate)
    : (TITLES.find(([re]) => re.test(location))?.[1] ?? '')

  return (
    <header
      className={`mx-auto flex max-w-md items-end justify-between gap-3 px-4 pb-3 lg:px-8 ${pcWidth(location)} ${
        belowSwitcher ? 'pt-3' : 'pt-[calc(14px+env(safe-area-inset-top))]'
      }`}
    >
      <div className="flex min-w-0 items-center gap-1">
        {parent && (
          <button
            // H12: recua (Favoritas volta às Definições se veio de lá); só sem
            // histórico da app (aberta por um link) é que vai para o pai.
            onClick={() => (canGoBackInApp() ? window.history.back() : navigate(parent, { replace: true }))}
            className="-ml-3 min-h-11 px-3 text-[1.0625rem] font-medium text-ink"
          >
            ‹ Voltar
          </button>
        )}
        {!parent && (
          <div className="min-w-0">
            {location.startsWith('/hoje') && <p className="label">{hojeDate === today ? 'Hoje' : 'A ver o dia'}</p>}
            <h1 className="truncate font-display text-[2.125rem] leading-none font-extrabold uppercase">{title}</h1>
          </div>
        )}
      </div>
      {parent && <h1 className="truncate font-display text-[1.375rem] font-bold uppercase">{title}</h1>}
      <div className="flex shrink-0 items-center gap-3">
        {queued.count > 0 && (
          <span className={`rounded-full bg-surface2 px-2.5 py-1 text-[0.8125rem] ${queued.failed > 0 ? 'text-eat' : 'text-dim'}`}>
            {!navigator.onLine
              ? `${queued.count} à espera de rede`
              : queued.failed > 0
                ? `${queued.count} por enviar`
                : `A enviar ${queued.count}`}
          </span>
        )}
        {/* Num dia passado, a volta a hoje fica aqui (a data já está no título e na faixa da semana). */}
        {location.startsWith('/hoje') && hojeDate !== today && (
          <button
            onClick={() => navigate('/hoje')}
            className="flex h-11 items-center rounded-xl border border-line bg-surface px-3 text-[0.9375rem] whitespace-nowrap text-eat"
          >
            Voltar a hoje
          </button>
        )}
        {(location.startsWith('/hoje') || location.startsWith('/balanco')) && <AskButton />}
        {/* De quem é a app vê-se no separador do topo; aqui só as definições. */}
        {!location.startsWith('/definicoes') && (
          <Link
            href="/definicoes"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-surface text-ink"
            aria-label="Definições"
          >
            <Icon name="settings" size={22} />
          </Link>
        )}
      </div>
    </header>
  )
}

// «Pergunta à app»: ao lado da pessoa, no Hoje e no Balanço.
function AskButton() {
  const sheet = useSheet()
  return (
    <button
      onClick={() => sheet.open('pergunta')}
      className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-surface"
      aria-label="Pergunta à app"
    >
      <Icon name="ask" size={22} />
    </button>
  )
}

function Sheets() {
  const sheet = useSheet()
  const open = SheetFor(sheet)
  return open ? <Suspense fallback={null}>{open}</Suspense> : null
}

function SheetFor(sheet: ReturnType<typeof useSheet>): ReactNode {
  if (sheet.name === 'registar') return <CaptureSheet />
  if (sheet.name === 'peso') return <WeighSheet key={sheet.params.get('data') ?? ''} />
  if (sheet.name === 'refeicao' && sheet.params.get('id')) {
    return <MealSheet key={sheet.params.get('id')} />
  }
  if (sheet.name === 'galeria') return <GallerySheet />
  if (sheet.name === 'repetir') return <RepeatSheet />
  if (sheet.name === 'nova-favorita') return <NewFavoriteSheet key={sheet.params.get('momento') ?? ''} />
  if (sheet.name === 'dieta') return <DietSheet key={sheet.params.get('id') ?? 'nova'} />
  if (sheet.name === 'pessoa') return <PersonSheet />
  if (sheet.name === 'nota' && sheet.params.get('id')) return <NoteSheet key={sheet.params.get('id')} />
  if (sheet.name === 'barras') return <BarcodeSheet />
  if (sheet.name === 'livre') return <LivreSheet />
  if (sheet.name === 'menu') return <MenuSheet />
  if (sheet.name === 'rever') return <ReviewSheet />
  if (sheet.name === 'treino') return <TreinoSheet />
  if (sheet.name === 'registar-treino') return <LogWorkoutSheet key={sheet.params.get('fav') ?? ''} />
  if (sheet.name === 'ja-fiz') return <JaFizSheet key={sheet.params.get('fav') ?? ''} />
  if (sheet.name === 'confirmar-treino') return <ConfirmWorkoutSheet />
  if (sheet.name === 'medidas') return <MedidasSheet key={sheet.params.get('id') ?? ''} />
  if (sheet.name === 'como-medir') return <ComoMedirSheet />
  if (sheet.name === 'meu-treino') return <TemplateSheet key={sheet.params.get('id') ?? 'novo'} />
  if (sheet.name === 'dizer-treino') return <DizerTreinoSheet />
  if (sheet.name === 'treino-split') return <SplitSheet key={sheet.params.get('fav') ?? ''} />
  if (sheet.name === 'projecao') return <ProjecaoSheet />
  if (sheet.name === 'mes') return <MesSheet key={sheet.params.get('mes') ?? ''} />
  if (sheet.name === 'pergunta') return <PerguntaSheet />
  return null
}

// Envia as capturas em fila e avisa quando uma foto já estava registada.
function CaptureSync() {
  const toast = useToast()
  const sheet = useSheet()
  useCaptureSync()
  useEffect(
    () =>
      onDuplicate((meal) =>
        toast(`Esta foto já estava registada (${fmtDayShort(meal.date)})`, [
          { label: 'Abrir', run: () => sheet.open('refeicao', { id: meal.id }) },
        ]),
      ),
    [toast],
  )
  return null
}

// Notificações: ao abrir a app (e ao voltar a ela, no máximo de hora a hora)
// confirma que a subscrição deste telemóvel continua viva, por trás. Tocar
// numa notificação com a app aberta muda de ecrã sem recarregar.
const PUSH_CHECK_MS = 3_600_000

function PushSync() {
  const [, navigate] = useLocation()
  useEffect(() => {
    let last = 0
    const check = () => {
      if (document.hidden || Date.now() - last < PUSH_CHECK_MS || !savedPushPrefs()) return
      last = Date.now()
      void checkPush().catch(() => undefined)
    }
    // Depois do arranque, para não atrasar o primeiro ecrã.
    const timer = setTimeout(check, 3000)
    document.addEventListener('visibilitychange', check)
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: unknown } | null
      // A meio de um «A guardar…» não se muda de ecrã (a app já está à frente).
      if (data?.type === 'abrir' && typeof data.url === 'string' && /^\/(?!\/)/.test(data.url) && !isBusy()) {
        navigate(data.url)
      }
    }
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
      navigator.serviceWorker?.removeEventListener('message', onMessage)
    }
  }, [navigate])
  return null
}

function Shell() {
  const { status, reload, missingMigrations } = useProfile()
  const [location] = useLocation()
  const { accounts } = useAccounts()

  if (status === 'loading') return <div className="min-h-dvh bg-bg" />
  // Conta nova sem perfil: os dados para começar (alvos calculados).
  if (status === 'no-profile') return <Welcome onDone={() => void reload()} />
  if (status === 'needs-migration') {
    return (
      <Centered>
        <p className="text-[1.0625rem] font-semibold text-ink">A app precisa de uma atualização</p>
        <p>
          Esta versão precisa de uma atualização dos dados que ainda não foi feita. Avisa quem gere a app e
          tenta outra vez depois.
        </p>
        {/* H13: o pormenor técnico fica escondido, para quem gere a app. */}
        <details className="text-left text-[0.8125rem]">
          <summary className="min-h-11 cursor-pointer py-2">Detalhes técnicos</summary>
          <p>No SQL Editor do Supabase, correr por esta ordem:</p>
          <ul className="space-y-1">
            {missingMigrations.map((file) => (
              <li key={file}>
                <code className="break-all text-ink">supabase/migrations/{file}</code>
              </li>
            ))}
          </ul>
        </details>
        <button onClick={() => void reload()} className="mt-2 min-h-12 rounded-xl bg-cta px-4 py-3 font-semibold text-on-cta">
          Tentar outra vez
        </button>
      </Centered>
    )
  }
  if (status === 'error') {
    return (
      <Centered>
        <p>Não consegui carregar os teus dados. Verifica a internet.</p>
        <button onClick={() => void reload()} className="rounded-xl bg-cta px-4 py-3 font-semibold text-on-cta">
          Tentar outra vez
        </button>
      </Centered>
    )
  }

  const loading = <p className="pt-8 text-center text-[0.9375rem] text-dim">A carregar…</p>
  return (
    <div className="min-h-dvh bg-bg lg:pl-60">
      <PeopleSwitcher />
      <Header belowSwitcher={accounts.length >= 2} />
      {/* Espaço em baixo para as últimas linhas nunca ficarem por baixo da barra nem de um aviso. */}
      <main className={`mx-auto max-w-md px-4 pb-48 lg:px-8 lg:pb-16 ${pcWidth(location)}`}>
        <Suspense fallback={loading}>
          <Switch>
            <Route path="/">
              <Redirect to="/hoje" replace />
            </Route>
            <Route path="/hoje" component={Hoje} />
            <Route path="/hoje/:date" component={Hoje} />
            <Route path="/balanco" component={Balanco} />
            <Route path="/treino" component={Treino} />
            {/* O Ginásio e o plano saíram: um endereço antigo volta ao Treino. */}
            <Route path="/treino/ginasio">
              <Redirect to="/treino" replace />
            </Route>
            <Route path="/treino/plano">
              <Redirect to="/treino" replace />
            </Route>
            <Route path="/corpo" component={Corpo} />
            <Route path="/corpo/medidas" component={MedidasHistorico} />
            <Route path="/favoritos" component={Favoritos} />
            <Route path="/definicoes" component={Definicoes} />
            <Route path="/definicoes/avancado" component={Avancado} />
            <Route path="/definicoes/arquivo" nest>
              <Arquivo />
            </Route>
            <Route>
              <Redirect to="/hoje" replace />
            </Route>
          </Switch>
        </Suspense>
      </main>
      <TabBar />
      <Sheets />
      <CaptureSync />
      <PushSync />
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  // Aberta pelo link «Recuperar palavra-passe» do email.
  const [recovering, setRecovering] = useState(bootUrl.recovery)

  useEffect(() => {
    if (!supabaseConfigured) return
    // Guarda a sessão de cada pessoa deste telemóvel (para o separador).
    const stopTracking = startAccountTracking()
    supabase.auth.getSession().then(({ data, error }) => {
      // Sem rede, a sessão guardada: não acabou, só falta renovar o token.
      const session = data.session ?? (error && !sessionEnded(error) ? storedSession() : null)
      setActiveUser(session?.user.id ?? null)
      setSession(session)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      // Sem rede o supabase-js anuncia «sem sessão» ao começar; quem decide é o getSession acima.
      if (event === 'INITIAL_SESSION' && !next) return
      setActiveUser(next?.user.id ?? null)
      setSession(next)
    })
    return () => {
      sub.subscription.unsubscribe()
      stopTracking()
    }
  }, [])

  if (!supabaseConfigured) {
    return (
      <Centered>
        Faltam as variáveis <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code>.
        Configura o ambiente e volta a abrir a app.
      </Centered>
    )
  }
  if (recovering) {
    return (
      <RecoverPassword
        onDone={() => {
          window.history.replaceState(null, '', '/hoje')
          setRecovering(false)
        }}
      />
    )
  }
  if (session === undefined) return <div className="min-h-dvh bg-bg" />
  if (!session) return <Login />

  return (
    <ProfileProvider key={session.user.id} token={session.access_token}>
      <ToastProvider>
        <Shell />
        <BusyLayer />
      </ToastProvider>
    </ProfileProvider>
  )
}

import { Link, useLocation } from 'wouter'
import { useBottomBar } from '../lib/barra-fundo'
import { useSheet } from '../lib/sheet'
import Icon, { type IconName } from './ui/Icon'

const TABS: ({ href: string; label: string; icon: IconName } | null)[] = [
  { href: '/hoje', label: 'Hoje', icon: 'today' },
  { href: '/balanco', label: 'Balanço', icon: 'chart' },
  null,
  { href: '/treino', label: 'Treino', icon: 'dumbbell' },
  { href: '/corpo', label: 'Corpo', icon: 'body' },
]

// Barra de baixo: Hoje, Balanço, (+), Treino e Corpo. O (+) abre a folha Registar.
// No PC (lg, ≥ 1024 px) passa a barra lateral à esquerda, com «Registar» no topo.
export default function TabBar() {
  const [location] = useLocation()
  const sheet = useSheet()
  // O bug do teclado do iOS 26: a escrever esconde-se; depois, se a janela
  // ficou encolhida, desce o que falta (lib/barra-fundo.ts).
  const bar = useBottomBar()
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:top-0 lg:right-auto lg:w-60 lg:border-t-0 lg:border-r lg:pb-0"
      style={bar.hidden ? { display: 'none' } : bar.shift ? { transform: `translateY(${bar.shift}px)` } : undefined}
    >
      <div className="mx-auto flex max-w-md items-start lg:h-full lg:max-w-none lg:flex-col lg:items-stretch lg:gap-1 lg:px-3 lg:pt-8">
        <p className="hidden px-3 pb-6 font-display text-[1.375rem] font-extrabold uppercase lg:order-first lg:block">Daily Track</p>
        {TABS.map((tab) =>
          tab == null ? (
            <div key="plus" className="flex flex-1 justify-center pt-1.5 lg:order-first lg:flex-none lg:pt-0 lg:pb-4">
              <button
                onClick={() => sheet.open('registar')}
                className="flex h-[58px] w-[58px] items-center justify-center gap-2 rounded-[18px] bg-cta text-on-cta active:scale-95 lg:h-12 lg:w-full lg:rounded-xl lg:font-display lg:text-[1rem] lg:font-bold lg:tracking-[0.08em] lg:uppercase"
                aria-label="Registar"
              >
                <Icon name="plus" size={30} stroke={2.6} className="lg:h-6 lg:w-6" />
                <span className="hidden lg:inline">Registar</span>
              </button>
            </div>
          ) : (
            <Link
              key={tab.href}
              href={tab.href}
              className={`flex flex-1 flex-col items-center gap-1 pt-2.5 pb-2 font-display text-[0.8125rem] tracking-[0.1em] uppercase lg:flex-none lg:flex-row lg:gap-3 lg:rounded-xl lg:px-3 lg:py-3 lg:text-[0.9375rem] ${
                location.startsWith(tab.href) ? 'font-bold text-cta lg:bg-surface2' : 'font-semibold text-dim'
              }`}
              aria-current={location.startsWith(tab.href) ? 'page' : undefined}
            >
              <Icon name={tab.icon} />
              {tab.label}
            </Link>
          ),
        )}
      </div>
    </nav>
  )
}

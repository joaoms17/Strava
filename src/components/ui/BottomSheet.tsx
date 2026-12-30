import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { isBusy, useBusy } from '../../lib/busy'

// A parte do ecrã que se vê (sem o teclado). No iPhone o teclado não encolhe
// a página: a folha segue o visualViewport para o topo nunca sair do ecrã.
function useVisibleArea(): { top: number; height: number } | null {
  const [area, setArea] = useState<{ top: number; height: number } | null>(null)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const update = () => setArea({ top: viewport.offsetTop, height: viewport.height })
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    update()
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [])
  return area
}

// H12: uma folha local (aberta por estado do ecrã, sem ?folha= na URL) põe
// uma entrada no histórico, para o gesto de voltar a fechar em vez de sair do
// ecrã. Fechar pelo botão tira essa entrada. Seguro com o StrictMode: a
// entrada só sai se a folha não voltar a montar logo a seguir.
let localSheetSeq = 0
export function useBackCloses(enabled: boolean, onClose: () => void) {
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })
  const id = useRef<number | null>(null)
  if (id.current == null) id.current = ++localSheetSeq
  const mounted = useRef(false)
  useEffect(() => {
    if (!enabled) return
    const mine = id.current
    const isMine = () => (window.history.state as { localSheet?: number } | null)?.localSheet === mine
    mounted.current = true
    if (!isMine()) window.history.pushState({ ...((window.history.state as object | null) ?? {}), localSheet: mine }, '')
    const onPop = () => {
      if (!isMine()) closeRef.current()
    }
    window.addEventListener('popstate', onPop)
    return () => {
      mounted.current = false
      window.removeEventListener('popstate', onPop)
      setTimeout(() => {
        if (!mounted.current && isMine()) window.history.back()
      }, 0)
    }
  }, [enabled])
}

// H16: ao abrir, o foco vai para a folha (o leitor de ecrã lê o título); ao
// fechar, volta ao botão que a abriu.
function useFocusOnOpen(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // Sem roubar o foco a um campo com autoFocus dentro da folha.
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true })
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
  }, [ref])
}

// Puxar a folha para baixo segue o dedo; para cima, estica cada vez menos
// (efeito elástico) e volta ao largar (docs/ux-regras.md).
export function sheetDrag(delta: number): number {
  if (delta >= 0) return delta
  const up = -delta
  return -Math.round((up * 0.55) / (1 + up / 240))
}

// Folha inferior: pega em cima, deslizar para baixo fecha, botão principal
// fixo no fundo e o teclado nunca tapa o campo nem empurra o título para fora.
export default function BottomSheet({
  title,
  onClose,
  children,
  footer,
  closeOnBack = false,
}: {
  title?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** Folhas locais (sem ?folha= na URL): o gesto de voltar fecha-as. */
  closeOnBack?: boolean
}) {
  const area = useVisibleArea()
  const panel = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState(0)
  const startY = useRef<number | null>(null)
  // Teclado aberto: a área visível é bem mais baixa do que a janela.
  const keyboardOpen = area != null && window.innerHeight - area.height > 120
  const busy = useBusy() != null
  // A meio de um «A guardar…» a folha não fecha (fundo, arrastar, Esc, Fechar).
  const close = useCallback(() => {
    if (!isBusy()) onClose()
  }, [onClose])

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
    }
  }, [close])
  useBackCloses(closeOnBack, onClose)
  useFocusOnOpen(panel)

  return (
    <div
      className="fixed inset-x-0 top-0 z-40 h-dvh"
      style={area ? { top: area.top, height: area.height } : undefined}
      role="dialog"
      aria-modal="true"
      aria-busy={busy || undefined}
    >
      <div className="fade-in absolute inset-0 bg-black/55" onClick={close} />
      <div
        ref={panel}
        tabIndex={-1}
        aria-label={typeof title === 'string' ? title : undefined}
        className="sheet-in absolute inset-x-0 bottom-0 mx-auto flex max-w-md flex-col rounded-t-3xl bg-surface shadow-2xl outline-none lg:top-1/2 lg:bottom-auto lg:max-w-xl lg:-translate-y-1/2 lg:rounded-3xl"
        style={{
          // Com o teclado, a folha usa quase toda a área visível (o título fica à vista).
          maxHeight: area ? area.height - (keyboardOpen ? 8 : Math.round(area.height * 0.08)) : '92dvh',
          transform: drag !== 0 ? `translateY(${drag}px)` : undefined,
          transition: startY.current == null ? 'transform 180ms ease-out' : undefined,
        }}
      >
        <div
          className="flex shrink-0 cursor-grab justify-center pt-2.5 pb-2 touch-none lg:invisible lg:pt-2 lg:pb-1"
          onTouchStart={(e) => {
            startY.current = isBusy() ? null : (e.touches[0]?.clientY ?? null)
          }}
          onTouchMove={(e) => {
            if (startY.current == null) return
            setDrag(sheetDrag((e.touches[0]?.clientY ?? 0) - startY.current))
          }}
          onTouchEnd={() => {
            const shouldClose = drag > 90
            startY.current = null
            setDrag(0)
            if (shouldClose) close()
          }}
        >
          <span className="h-1.5 w-10 rounded-full bg-line" />
        </div>
        {title && (
          <div className="flex shrink-0 items-center justify-between px-4 pb-2">
            <h2 className="font-display text-[1.375rem] font-bold uppercase">{title}</h2>
            <button onClick={close} className="-mr-3 min-h-11 px-3 text-[0.9375rem] text-dim" aria-label="Fechar">
              Fechar
            </button>
          </div>
        )}
        <div
          className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 ${
            footer ? 'pb-4' : keyboardOpen ? 'pb-3' : 'pb-[calc(16px+env(safe-area-inset-bottom))]'
          }`}
        >
          {children}
        </div>
        {footer && (
          <div
            className={`shrink-0 border-t border-line px-4 pt-3 ${
              keyboardOpen ? 'pb-3' : 'pb-[calc(12px+env(safe-area-inset-bottom))]'
            }`}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'

// A barra de baixo e o bug do teclado do iOS 26 (app no ecrã principal):
// depois de o teclado fechar, o iPhone pode ficar com a janela «encolhida»
// (a altura de quando o teclado estava aberto) e uma barra fixa no fundo
// fica a meio do ecrã até se matar a app. A app guarda a maior altura que a
// janela já teve com esta largura; quando a altura de agora é menor e não se
// está a escrever, é o bug e a barra desce o que falta. A escrever, a barra
// esconde-se (o teclado tapava-a de qualquer forma).

const TEXT_INPUT_EXCLUDED = new Set(['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset', 'image'])

export function isTyping(el: Element | null): boolean {
  if (!el) return false
  const tag = el.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') return !TEXT_INPUT_EXCLUDED.has(((el as HTMLInputElement).type || 'text').toLowerCase())
  return (el as HTMLElement).isContentEditable === true
}

export interface BarState {
  hidden: boolean
  /** Quantos px a barra desce (a janela está mais baixa do que o ecrã). */
  shift: number
}

// Diferenças menores do que isto são da barra de endereço/arredondamentos.
const MIN_GAP = 40

// No Safari (fora do ecrã principal) a janela muda de altura com a barra de
// endereço: aí não se mexe na barra.
export function barState(maxHeight: number, innerHeight: number, typing: boolean, standalone = true): BarState {
  if (typing) return { hidden: true, shift: 0 }
  if (!standalone) return { hidden: false, shift: 0 }
  const gap = maxHeight - innerHeight
  return { hidden: false, shift: gap >= MIN_GAP ? gap : 0 }
}

// A maior altura vista por largura (rodar o telemóvel muda a largura).
export function rememberHeight(max: Map<number, number>, width: number, height: number, typing: boolean): number {
  // A escrever, a altura é a do teclado aberto: não conta como «a do ecrã».
  if (!typing && height > (max.get(width) ?? 0)) max.set(width, height)
  return max.get(width) ?? height
}

const maxByWidth = new Map<number, number>()

function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export function useBottomBar(): BarState {
  const [state, setState] = useState<BarState>({ hidden: false, shift: 0 })
  useEffect(() => {
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const typing = isTyping(document.activeElement)
        const max = rememberHeight(maxByWidth, window.innerWidth, window.innerHeight, typing)
        const next = barState(max, window.innerHeight, typing, isStandalone())
        setState((s) => (s.hidden === next.hidden && s.shift === next.shift ? s : next))
      })
    }
    // O teclado fechou: um toque de scroll faz o iOS refazer a janela (às
    // vezes chega; quando não chega, a barra desce com o «shift»).
    const onFocusOut = () => {
      update()
      setTimeout(() => {
        if (!isTyping(document.activeElement)) window.scrollTo(window.scrollX, window.scrollY)
        update()
      }, 300)
    }
    const viewport = window.visualViewport
    window.addEventListener('resize', update)
    window.addEventListener('focusin', update)
    window.addEventListener('focusout', onFocusOut)
    window.addEventListener('pageshow', update)
    document.addEventListener('visibilitychange', update)
    viewport?.addEventListener('resize', update)
    update()
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', update)
      window.removeEventListener('focusin', update)
      window.removeEventListener('focusout', onFocusOut)
      window.removeEventListener('pageshow', update)
      document.removeEventListener('visibilitychange', update)
      viewport?.removeEventListener('resize', update)
    }
  }, [])
  return state
}

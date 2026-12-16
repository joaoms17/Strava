import { useLayoutEffect, useRef, type RefObject } from 'react'

// Listas que se mexem com sentido (docs/ux-regras.md):
// - uma linha que muda de lugar (outra hora, outra ordem) desliza até ao novo;
// - uma linha nova entra no sítio dela;
// - uma linha apagada sai para o lado e as de baixo sobem; com «Anular», volta
//   a entrar no mesmo sítio.
// Os filhos diretos do contentor marcam-se com data-flip-key. `scope` muda ao
// mudar de dia: aí não se anima nada (seria a lista toda a entrar e a sair).
// Com «reduzir movimento», nada mexe.

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'

interface Seen {
  top: number
  node: HTMLElement
}

export function flipOffset(oldTop: number, newTop: number): number | null {
  const dy = oldTop - newTop
  return Math.abs(dy) > 1 ? dy : null
}

export function useListMotion(ref: RefObject<HTMLElement | null>, scope: string): void {
  const seen = useRef(new Map<string, Seen>())
  const lastScope = useRef(scope)

  useLayoutEffect(() => {
    const list = ref.current
    if (!list) {
      seen.current = new Map()
      return
    }
    const base = list.getBoundingClientRect().top
    const now = new Map<string, Seen>()
    for (const child of Array.from(list.children)) {
      if (!(child instanceof HTMLElement) || !child.dataset.flipKey) continue
      now.set(child.dataset.flipKey, { top: child.getBoundingClientRect().top - base, node: child })
    }

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const animate = !reduce && lastScope.current === scope && seen.current.size > 0 && typeof list.animate === 'function'
    if (animate) {
      for (const [key, item] of now) {
        const before = seen.current.get(key)
        if (!before) {
          item.node.animate([{ opacity: 0, transform: 'scale(0.97)' }, { opacity: 1, transform: 'none' }], {
            duration: 260,
            easing: EASE,
          })
          continue
        }
        const dy = flipOffset(before.top, item.top)
        if (dy != null) {
          item.node.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 300, easing: EASE })
        }
      }
      for (const [key, gone] of seen.current) {
        if (now.has(key)) continue
        // A linha já saiu do DOM: uma cópia dela faz a saída no sítio onde estava.
        const ghost = gone.node.cloneNode(true) as HTMLElement
        ghost.removeAttribute('data-flip-key')
        ghost.setAttribute('aria-hidden', 'true')
        Object.assign(ghost.style, {
          position: 'absolute',
          left: '0',
          right: '0',
          top: `${gone.top}px`,
          pointerEvents: 'none',
        })
        list.appendChild(ghost)
        const out = ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-24px)' }], {
          duration: 220,
          easing: 'ease-in',
        })
        out.onfinish = () => ghost.remove()
        out.oncancel = () => ghost.remove()
      }
    }
    seen.current = now
    lastScope.current = scope
  })
}

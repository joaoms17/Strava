import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { SEGMENT_TRACK } from './Chips'

interface Box {
  x: number
  y: number
  w: number
  h: number
}

// Separadores (Semana/Mês, a pessoa, as Favoritas…): o fundo rebaixado e uma
// pílula levantada que DESLIZA para o separador escolhido (posição e largura
// animadas em conjunto; docs/ux-regras.md). O escolhido é o botão com
// aria-pressed="true"; a pílula segue-o quando muda ou quando o tamanho muda.
// Uma transição CSS: se se tocar noutro a meio, parte de onde está.
export default function SegmentTrack({
  className = '',
  style,
  children,
}: {
  className?: string
  style?: CSSProperties
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<Box | null>(null)
  // A primeira posição aparece já no sítio; só as mudanças deslizam.
  const [animate, setAnimate] = useState(false)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const active = el.querySelector<HTMLElement>('[aria-pressed="true"]')
      setBox(active ? { x: active.offsetLeft, y: active.offsetTop, w: active.offsetWidth, h: active.offsetHeight } : null)
    }
    measure()
    const frame = requestAnimationFrame(() => setAnimate(true))
    const mutations = new MutationObserver(measure)
    mutations.observe(el, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'], childList: true })
    const resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    resize?.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      mutations.disconnect()
      resize?.disconnect()
    }
  }, [])

  return (
    <div ref={ref} className={`relative ${SEGMENT_TRACK} ${className}`} style={style}>
      {box && (
        <span
          aria-hidden
          className={`pointer-events-none absolute top-0 left-0 rounded-lg bg-raised shadow-sm ${animate ? 'segment-pill' : ''}`}
          style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h }}
        />
      )}
      {children}
    </div>
  )
}

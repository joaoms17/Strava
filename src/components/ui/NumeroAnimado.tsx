import { useEffect, useRef, useState } from 'react'

// Números que contam até ao valor novo (docs/ux-regras.md): ao mudar, o número
// passa pelos valores do meio em ~0,5 s, com algarismos de largura fixa para
// não tremer. Interrompível: um valor novo a meio parte do que está à vista.
// A primeira vez aparece já certo (não conta do zero ao abrir o ecrã) e, com
// «reduzir movimento», salta logo para o valor.

const DURATION = 520

export function countStep(from: number, to: number, t: number): number {
  const k = Math.min(1, Math.max(0, t))
  const eased = 1 - (1 - k) ** 3
  return from + (to - from) * eased
}

const reducedMotion = (): boolean =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function NumeroAnimado({
  value,
  format,
  className = '',
}: {
  value: number
  format: (n: number) => string
  className?: string
}) {
  const [shown, setShown] = useState(value)
  const shownRef = useRef(value)
  const frame = useRef(0)

  useEffect(() => {
    const from = shownRef.current
    if (from === value || reducedMotion()) {
      shownRef.current = value
      setShown(value)
      return
    }
    const start = performance.now()
    const tick = (now: number) => {
      const next = countStep(from, value, (now - start) / DURATION)
      shownRef.current = next
      setShown(next)
      if (now - start < DURATION) frame.current = requestAnimationFrame(tick)
      else {
        shownRef.current = value
        setShown(value)
      }
    }
    frame.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.current)
  }, [value])

  return (
    <span className={`tabular-nums ${className}`}>
      {/* Leitores de ecrã leem só o valor final. */}
      <span aria-hidden>{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  )
}

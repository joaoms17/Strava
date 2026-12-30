import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useBackCloses } from './BottomSheet'
import Icon from './Icon'

// Foto em ecrã inteiro, sem cortes. Abre a partir da foto tocada (a origem
// do zoom é o sítio dela), desliza entre fotos se houver mais do que uma, e
// fecha com um toque, com Esc ou com o gesto de voltar.
export default function PhotoViewer({
  urls,
  start,
  origin,
  onClose,
}: {
  urls: string[]
  start: number
  origin: { x: number; y: number } | null
  onClose: () => void
}) {
  const track = useRef<HTMLDivElement>(null)
  useBackCloses(true, onClose)

  useLayoutEffect(() => {
    const el = track.current
    if (el) el.scrollLeft = start * el.clientWidth
  }, [start])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Foto da refeição"
      className="photo-in fixed inset-0 z-[70] bg-black"
      style={origin ? { transformOrigin: `${origin.x}px ${origin.y}px` } : undefined}
      onClick={onClose}
    >
      <div ref={track} className="flex h-full snap-x snap-mandatory overflow-x-auto">
        {urls.map((url) => (
          <div key={url} className="flex h-full w-full shrink-0 snap-center items-center justify-center">
            <img src={url} alt="" className="max-h-full max-w-full object-contain" />
          </div>
        ))}
      </div>
      <button
        type="button"
        aria-label="Fechar"
        onClick={onClose}
        className="absolute top-[calc(12px+env(safe-area-inset-top))] right-3 flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white"
      >
        <Icon name="close" />
      </button>
    </div>,
    document.body,
  )
}

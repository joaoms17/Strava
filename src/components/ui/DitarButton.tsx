import { useEffect, useRef, useState } from 'react'
import { useToast } from '../../lib/toast'
import { canDictate, joinDictation, startDictation, type Dictation } from '../../lib/voz'
import Icon from './Icon'

// O botão 🎤 dos campos de texto (o que comeste, o que treinaste): toca e
// fala; o texto vai aparecendo no campo, a seguir ao que já lá estava. Toca
// outra vez para parar (ou pára sozinho quando te calas). Sem reconhecimento
// de voz no telemóvel, não aparece (fica o microfone do teclado).
export default function DitarButton({
  value,
  onChange,
  className = '',
  label = 'Ditar',
  compact = false,
}: {
  value: string
  onChange: (text: string) => void
  className?: string
  label?: string
  /** Só o ícone (dentro de um campo); senão, ícone e texto. */
  compact?: boolean
}) {
  const toast = useToast()
  const [listening, setListening] = useState(false)
  const [available, setAvailable] = useState(canDictate)
  const dictation = useRef<Dictation | null>(null)
  const base = useRef('')

  useEffect(() => () => dictation.current?.cancel(), [])

  if (!available) return null

  function toggle() {
    if (dictation.current) {
      dictation.current.stop()
      return
    }
    base.current = value
    const d = startDictation(
      (said) => onChange(joinDictation(base.current, said)),
      (end) => {
        dictation.current = null
        setListening(false)
        if (end === 'denied') {
          setAvailable(false)
          toast('O iPhone não deixou usar a voz aqui. Usa o 🎤 do teclado.')
        } else if (end === 'nothing') toast('Não ouvi nada. Toca no 🎤 e fala.')
        else if (end === 'error') toast('A voz falhou. Tenta outra vez ou usa o 🎤 do teclado.')
      },
    )
    if (!d) {
      setAvailable(false)
      toast('Este telemóvel não deixa ditar aqui. Usa o 🎤 do teclado.')
      return
    }
    dictation.current = d
    setListening(true)
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={listening}
      aria-label={listening ? 'Parar de ouvir' : 'Ditar por voz'}
      className={`flex items-center justify-center gap-2 rounded-xl ${
        listening ? 'bg-eat text-bg' : compact ? 'text-dim' : 'border border-line bg-surface2'
      } ${compact ? 'h-11 w-11' : 'min-h-14 w-full font-display text-[1.125rem] font-bold tracking-[0.06em] uppercase'} ${className}`}
    >
      <Icon name="mic" size={compact ? 22 : 20} />
      {!compact && (listening ? 'A ouvir… toca para parar' : label)}
    </button>
  )
}

// Ditar com o reconhecimento de voz do próprio telemóvel (Web Speech API:
// SpeechRecognition, no iPhone com o prefixo webkit). O texto ouvido vai para
// o campo e a app faz a conta como se tivesse sido escrito. Não passa pela
// IA da app (o Claude não aceita áudio) nem custa nada.
//
// Na app instalada no ecrã principal o iOS às vezes não o deixa usar: aí o
// reconhecimento falha com «not-allowed»/«service-not-allowed» e o botão
// esconde-se até a app voltar a abrir (fica o microfone do teclado).

interface SpeechResultLike {
  isFinal: boolean
  0: { transcript: string }
}
interface SpeechEventLike {
  resultIndex: number
  results: ArrayLike<SpeechResultLike>
}
interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: SpeechEventLike) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type SpeechCtor = new () => SpeechRecognitionLike

let blocked = false

function ctor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function canDictate(): boolean {
  return !blocked && ctor() != null
}

// O que já estava escrito mais o que foi dito, com um espaço entre os dois.
export function joinDictation(base: string, said: string): string {
  const b = base.replace(/\s+$/, '')
  const s = said.trim()
  if (!s) return base
  return b ? `${b} ${s}` : s
}

// Todos os pedaços ouvidos até agora, por ordem (os finais e o provisório).
export function heardText(results: ArrayLike<SpeechResultLike>): string {
  let out = ''
  for (let i = 0; i < results.length; i++) out += results[i]![0].transcript
  return out.replace(/\s+/g, ' ').trim()
}

export type DictationEnd = 'ok' | 'denied' | 'nothing' | 'error'

// O erro do reconhecimento numa razão para a pessoa.
export function dictationEnd(error: string | null): DictationEnd {
  if (error == null || error === 'aborted') return 'ok'
  if (error === 'not-allowed' || error === 'service-not-allowed') return 'denied'
  if (error === 'no-speech') return 'nothing'
  return 'error'
}

export interface Dictation {
  stop: () => void
  cancel: () => void
}

// Começa a ouvir. `onText` recebe sempre o texto todo ouvido até ali;
// `onEnd`, uma vez, quando pára (pelo botão, por silêncio ou por erro).
export function startDictation(onText: (text: string) => void, onEnd: (end: DictationEnd) => void): Dictation | null {
  const Ctor = ctor()
  if (!Ctor || blocked) return null
  const rec = new Ctor()
  rec.lang = 'pt-PT'
  rec.continuous = true
  rec.interimResults = true
  let error: string | null = null
  let ended = false
  rec.onresult = (e) => onText(heardText(e.results))
  rec.onerror = (e) => {
    error = e.error
  }
  rec.onend = () => {
    if (ended) return
    ended = true
    const end = dictationEnd(error)
    if (end === 'denied') blocked = true
    onEnd(end)
  }
  try {
    rec.start()
  } catch {
    return null
  }
  return {
    stop: () => rec.stop(),
    cancel: () => {
      ended = true
      rec.abort()
    },
  }
}

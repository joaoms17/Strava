import { describe, expect, it } from 'vitest'
import { canDictate, dictationEnd, heardText, joinDictation, startDictation } from '../src/lib/voz'

const r = (transcript: string, isFinal = true) => ({ isFinal, 0: { transcript } })

describe('ditar por voz', () => {
  it('junta o dito ao que já estava escrito, com um espaço', () => {
    expect(joinDictation('', '200 g de frango')).toBe('200 g de frango')
    expect(joinDictation('Almoço:', ' 200 g de frango ')).toBe('Almoço: 200 g de frango')
    expect(joinDictation('Almoço:  ', 'arroz')).toBe('Almoço: arroz')
    expect(joinDictation('Almoço', '   ')).toBe('Almoço')
  })

  it('o texto ouvido: os pedaços por ordem, finais e provisório', () => {
    expect(heardText([r('200 gramas de frango'), r(' e batata', false)])).toBe('200 gramas de frango e batata')
    expect(heardText([])).toBe('')
  })

  it('o erro do reconhecimento numa razão', () => {
    expect(dictationEnd(null)).toBe('ok')
    expect(dictationEnd('aborted')).toBe('ok')
    expect(dictationEnd('not-allowed')).toBe('denied')
    expect(dictationEnd('service-not-allowed')).toBe('denied')
    expect(dictationEnd('no-speech')).toBe('nothing')
    expect(dictationEnd('network')).toBe('error')
  })

  it('sem reconhecimento de voz (fora do browser): não há botão', () => {
    expect(canDictate()).toBe(false)
    expect(startDictation(() => {}, () => {})).toBeNull()
  })
})

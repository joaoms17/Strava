import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { barState, isTyping, rememberHeight } from '../src/lib/barra-fundo'

const el = (tagName: string, extra: Record<string, unknown> = {}) => ({ tagName, ...extra }) as unknown as Element

describe('barra de baixo e o teclado do iOS 26', () => {
  it('a escrever, esconde-se', () => {
    expect(barState(844, 500, true)).toEqual({ hidden: true, shift: 0 })
  })

  it('teclado fechado e janela encolhida (o bug): desce o que falta', () => {
    expect(barState(844, 500, false)).toEqual({ hidden: false, shift: 344 })
  })

  it('janela normal ou diferenças pequenas: fica onde está', () => {
    expect(barState(844, 844, false)).toEqual({ hidden: false, shift: 0 })
    expect(barState(844, 820, false)).toEqual({ hidden: false, shift: 0 })
  })

  it('no Safari (fora do ecrã principal) não desce', () => {
    expect(barState(844, 700, false, false)).toEqual({ hidden: false, shift: 0 })
  })

  it('a maior altura conta por largura e não aprende com o teclado aberto', () => {
    const max = new Map<number, number>()
    expect(rememberHeight(max, 390, 844, false)).toBe(844)
    expect(rememberHeight(max, 390, 500, true)).toBe(844)
    expect(rememberHeight(max, 390, 500, false)).toBe(844)
    expect(rememberHeight(max, 844, 390, false)).toBe(390) // rodado
  })

  it('o que conta como escrever', () => {
    expect(isTyping(el('INPUT', { type: 'text' }))).toBe(true)
    expect(isTyping(el('INPUT', { type: 'number' }))).toBe(true)
    expect(isTyping(el('INPUT', { type: '' }))).toBe(true)
    expect(isTyping(el('TEXTAREA'))).toBe(true)
    expect(isTyping(el('INPUT', { type: 'checkbox' }))).toBe(false)
    expect(isTyping(el('BUTTON'))).toBe(false)
    expect(isTyping(el('DIV', { isContentEditable: true }))).toBe(true)
    expect(isTyping(null)).toBe(false)
  })
})

// Um campo com letra abaixo de 16 px faz o iPhone dar zoom ao tocar (e a
// barra fixa sai do sítio). Os campos ficam com 1rem ou mais.
describe('campos com letra de 16 px ou mais', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f)
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : []
    })
  it('nenhum <input>/<textarea>/<select> com text-[<1rem]', () => {
    const bad: string[] = []
    for (const f of files('src')) {
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(/<(input|textarea|select)\b[^<]*?className="([^"]*)"/g)) {
        const size = /text-\[(0\.\d+)rem\]/.exec(m[2]!)
        if (size) bad.push(`${f}: ${size[0]}`)
      }
    }
    expect(bad).toEqual([])
  })
})

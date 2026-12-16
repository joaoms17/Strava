import { describe, expect, it } from 'vitest'
import { sheetDrag } from '../src/components/ui/BottomSheet'
import { segment } from '../src/components/ui/Chips'
import { readFileSync } from 'node:fs'
import { countStep } from '../src/components/ui/NumeroAnimado'
import { flipOffset } from '../src/lib/movimento-lista'

describe('micro-interações (docs/ux-regras.md)', () => {
  it('a folha segue o dedo para baixo e estica cada vez menos para cima', () => {
    expect(sheetDrag(0)).toBe(0)
    expect(sheetDrag(120)).toBe(120)
    const a = -sheetDrag(-40)
    const b = -sheetDrag(-200)
    const c = -sheetDrag(-600)
    expect(a).toBeGreaterThan(0)
    expect(b).toBeGreaterThan(a)
    expect(c).toBeGreaterThan(b)
    // Elástico: nunca mais do que ~130 px, por muito que se puxe.
    expect(c).toBeLessThan(135)
    expect(b - a).toBeGreaterThan(c - b - 200)
  })

  it('o separador escolhido já não pinta a pílula (é o SegmentTrack que a desenha e desliza)', () => {
    expect(segment(true)).not.toMatch(/bg-raised/)
    expect(segment(true)).toMatch(/relative/)
    expect(segment(false)).toMatch(/relative/)
  })

  it('todos os separadores usam o SegmentTrack', () => {
    const files = [
      'src/components/PeopleSwitcher.tsx',
      'src/components/CalendarioTreino.tsx',
      'src/components/sheets/NewFavoriteSheet.tsx',
      'src/components/sheets/PersonSheet.tsx',
      'src/screens/Balanco.tsx',
      'src/screens/Definicoes.tsx',
      'src/screens/Favoritos.tsx',
    ]
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      expect(src, f).toMatch(/<SegmentTrack\b/)
      expect(src, f).not.toMatch(/\$\{SEGMENT_TRACK\}/)
    }
  })

  it('sem fundo creme no tema claro', () => {
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).not.toMatch(/#f1eee7/i)
  })

  it('os números contam do valor à vista até ao novo, a abrandar no fim', () => {
    expect(countStep(1500, 1200, 0)).toBe(1500)
    expect(countStep(1500, 1200, 1)).toBe(1200)
    expect(countStep(1500, 1200, 2)).toBe(1200)
    const half = countStep(0, 100, 0.5)
    expect(half).toBeGreaterThan(50)
    expect(half).toBeLessThan(100)
  })

  it('sem setas de texto nos botões dos ecrãs principais', () => {
    for (const f of ['src/screens/Hoje.tsx', 'src/screens/Balanco.tsx', 'src/screens/Treino.tsx', 'src/App.tsx']) {
      // Sem os comentários (lá, «Corpo › Recuperação» é um caminho, não um botão).
      const src = readFileSync(f, 'utf8').replace(/\{\/\*[\s\S]*?\*\/\}|\/\/.*$/gm, '')
      expect(src, f).not.toMatch(/[A-Za-zÀ-ú)}] ›/)
      expect(src, f).not.toMatch(/ →</)
    }
  })

  it('uma linha que muda de lugar parte de onde estava; sem mexer, não anima', () => {
    expect(flipOffset(120, 40)).toBe(80)
    expect(flipOffset(40, 120)).toBe(-80)
    expect(flipOffset(40, 40.5)).toBeNull()
  })
})

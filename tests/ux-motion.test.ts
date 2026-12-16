import { describe, expect, it } from 'vitest'
import { sheetDrag } from '../src/components/ui/BottomSheet'
import { segment } from '../src/components/ui/Chips'
import { readFileSync } from 'node:fs'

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
})

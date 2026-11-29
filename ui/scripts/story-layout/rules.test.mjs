import { describe, it, expect } from 'vitest'
import { findOverlaps, intersection, isClippedText, overflowsHorizontally, parseSkips, seriousContrast } from './rules.mjs'

const box = (id, x, y, width, height, extra = {}) => ({ id, text: `t${id}`, rect: { x, y, width, height }, ancestors: [], layer: -1, ...extra })

describe('intersection', () => {
  it('is zero for disjoint rects', () => {
    expect(intersection({ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 0, width: 10, height: 10 })).toEqual({ width: 0, height: 10 })
  })
  it('measures the shared area', () => {
    expect(intersection({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 6, width: 10, height: 10 })).toEqual({ width: 5, height: 4 })
  })
})

describe('findOverlaps', () => {
  it('flags a badge drawn over a label', () => {
    const pairs = findOverlaps([box(1, 0, 0, 100, 20), box(2, 80, 5, 40, 16)])
    expect(pairs.map(([a, b]) => [a.id, b.id])).toEqual([[1, 2]])
  })
  it('allows a few pixels of touching', () => {
    expect(findOverlaps([box(1, 0, 0, 100, 20), box(2, 97, 0, 40, 20)])).toEqual([])
    expect(findOverlaps([box(1, 0, 0, 100, 20), box(2, 0, 17, 100, 20)])).toEqual([])
  })
  it('does not flag a short label beside a wrapped paragraph\'s lines', () => {
    // Paragraph (id 1) wrapped over three line boxes; label (id 2) sits beside line 2 only.
    const para = [box(1, 0, 0, 200, 16), box(1, 0, 16, 200, 16), box(1, 0, 32, 120, 16)]
    const label = box(2, 150, 16, 50, 16)
    const lonely = box(3, 150, 40, 50, 16)
    expect(findOverlaps([...para, lonely])).toEqual([])
    // Line 2 is full width, so the label beside it is a genuine overlap, reported once for that line.
    expect(findOverlaps([...para, label]).map(([a, b]) => [a.rect.y, b.id])).toEqual([[16, 2]])
  })
  it('skips nested text', () => {
    expect(findOverlaps([box(1, 0, 0, 100, 20), box(2, 10, 0, 30, 20, { ancestors: [1] })])).toEqual([])
  })
  it('skips text in a different layer (open overlay)', () => {
    expect(findOverlaps([box(1, 0, 0, 100, 20), box(2, 0, 0, 100, 20, { layer: 7 })])).toEqual([])
  })
})

describe('overflowsHorizontally', () => {
  it('allows rounding', () => {
    expect(overflowsHorizontally(361, 360)).toBe(false)
    expect(overflowsHorizontally(400, 360)).toBe(true)
  })
})

describe('isClippedText', () => {
  const base = { scrollWidth: 200, clientWidth: 100, overflowX: 'hidden', textOverflow: 'clip', title: '' }
  it('flags hidden overflow', () => expect(isClippedText(base)).toBe(true))
  it('accepts an ellipsis', () => expect(isClippedText({ ...base, textOverflow: 'ellipsis' })).toBe(false))
  it('accepts a title', () => expect(isClippedText({ ...base, title: 'full text' })).toBe(false))
  it('ignores scrollable or visible overflow', () => {
    expect(isClippedText({ ...base, overflowX: 'auto' })).toBe(false)
    expect(isClippedText({ ...base, overflowX: 'visible' })).toBe(false)
  })
  it('ignores text that fits', () => expect(isClippedText({ ...base, scrollWidth: 100 })).toBe(false))
})

describe('seriousContrast', () => {
  it('keeps serious and critical colour-contrast only', () => {
    const v = [
      { id: 'color-contrast', impact: 'serious' },
      { id: 'color-contrast', impact: 'moderate' },
      { id: 'label', impact: 'critical' },
    ]
    expect(seriousContrast(v)).toEqual([v[0]])
  })
})

describe('parseSkips', () => {
  it('reads rule names and one reason', () => {
    const { skips, errors } = parseSkips({ rules: { skip: ['no-overlap'], reason: 'graph nodes overlap by design' } })
    expect(errors).toEqual([])
    expect([...skips]).toEqual([['no-overlap', 'graph nodes overlap by design']])
  })
  it('requires a reason for a layout rule', () => {
    const { skips, errors } = parseSkips({ rules: { skip: ['no-overlap'], reason: ' ' } })
    expect(skips.size).toBe(0)
    expect(errors).toHaveLength(1)
  })
  it('ignores jsdom rule names', () => {
    const { skips, errors } = parseSkips({ rules: { skip: ['axe', 'no-nested-interactive'] } })
    expect(skips.size).toBe(0)
    expect(errors).toEqual([])
  })
  it('is empty without parameters', () => expect(parseSkips(undefined).skips.size).toBe(0))
})

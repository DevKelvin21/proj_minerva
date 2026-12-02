import { describe, expect, it } from 'vitest'
import {
  diagramHasChangeViews,
  diagramHasParts,
  isActivationKey,
  isDiagramView,
  readDiagramPart,
} from './diagram-interaction'

describe('readDiagramPart', () => {
  it('reads label, layer and state of a part', () => {
    expect(readDiagramPart({ part: 'CouponService', layer: '1', classes: ['node', 'is-new'] })).toEqual({
      label: 'CouponService',
      layer: 1,
      state: 'new',
    })
    expect(readDiagramPart({ part: 'Cart page', layer: null, classes: ['node', 'is-same'] })).toEqual({
      label: 'Cart page',
      state: 'same',
    })
    expect(readDiagramPart({ part: 'x', layer: null, classes: ['node', 'new'] })).toEqual({ label: 'x' })
  })

  it('drops a part without a usable label', () => {
    expect(readDiagramPart({ part: null, layer: '1', classes: [] })).toBeNull()
    expect(readDiagramPart({ part: '  \u0000\u202e ', layer: '1', classes: [] })).toBeNull()
  })

  it('caps the label to one plain line and ignores bad layers', () => {
    const long = readDiagramPart({ part: 'a\nb\t' + 'z'.repeat(500), layer: '0', classes: [] })
    expect(long?.label.length).toBe(80)
    expect(long?.label.startsWith('a b z')).toBe(true)
    expect(long?.layer).toBeUndefined()
    for (const layer of ['-1', '100', '1.5', '1e2', 'one', '', ' 2x']) {
      expect(readDiagramPart({ part: 'p', layer, classes: [] })?.layer, layer).toBeUndefined()
    }
    // A label is text: markup stays literal (React renders it as text).
    expect(readDiagramPart({ part: '<img src=x onerror=alert(1)>', layer: null, classes: [] })?.label).toBe(
      '<img src=x onerror=alert(1)>',
    )
  })
})

describe('view and key helpers', () => {
  it('knows the three views', () => {
    expect(['changes', 'before', 'after'].every(isDiagramView)).toBe(true)
    expect(isDiagramView('during')).toBe(false)
    expect(isDiagramView(undefined)).toBe(false)
  })

  it('activates parts with Enter and Space only', () => {
    expect(isActivationKey('Enter')).toBe(true)
    expect(isActivationKey(' ')).toBe(true)
    expect(isActivationKey('Tab')).toBe(false)
    expect(isActivationKey('a')).toBe(false)
  })

  it('offers the switch and the selection line only to diagrams that use them', () => {
    const architecture =
      '<div class="node is-new" data-when="after" data-part="CouponService" data-layer="1">x</div>'
    expect(diagramHasChangeViews(architecture)).toBe(true)
    expect(diagramHasParts(architecture)).toBe(true)
    const schema = '<table class="entity new"><tr class="new"><td>id</td></tr></table>'
    expect(diagramHasChangeViews(schema)).toBe(false)
    expect(diagramHasParts(schema)).toBe(false)
    expect(diagramHasChangeViews('<div class="node is-same">x</div>')).toBe(false)
    expect(diagramHasChangeViews('<p data-when="before">x</p>')).toBe(true)
  })
})

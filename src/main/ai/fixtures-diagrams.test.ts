import { describe, expect, it } from 'vitest'
import { fixtureDiagrams } from './fixtures-diagrams'

describe('mock architecture diagram of api#482', () => {
  it('tags every part with a state, the after-only ones, and the walkthrough layers', () => {
    for (const locale of ['en', 'es'] as const) {
      const source = fixtureDiagrams(locale).pr482Architecture.source
      expect(source).toContain('class="node is-new" data-when="after" data-part="CouponService" data-layer="1"')
      expect(source).toMatch(/class="node is-changed" data-part="[^"]+" data-layer="2"/)
      expect(source).toContain('class="edge is-new" data-when="after"')
      expect(source).toContain('data-when="before"')
      // Every node has a state class.
      expect(source.match(/class="node(?! is-)/g)).toBeNull()
    }
  })
})

import { describe, expect, it } from 'vitest'
import type { CommentThread, WalkthroughLayer } from '../../../shared/types'
import { parsePatch } from './diff-parser'
import { availableSectionViews, sectionViewOf } from './review-nav'
import { analysisPhase } from './analysis-status'
import { layerFocus, layerHunks, layerThreads } from './walkthrough'

// carts.ts of the mock PR #482: two hunks; the layer covers new lines 13 and 20-27.
const PATCH = [
  '@@ -10,6 +10,7 @@ import',
  " import { CartService } from '../services/cart-service'",
  " import { OrderRepository } from '../repositories/order-repository'",
  "+import { CouponService } from '../services/coupon-service'",
  ' ',
  ' export function registerCartRoutes(router: Router): void {',
  "   router.get('/carts/:id', getCartHandler)",
  '@@ -18,4 +19,9 @@ export',
  "   router.post('/carts/:id/checkout', checkoutHandler)",
  "-  router.post('/old', oldHandler)",
  "+  router.post('/carts/:id/apply-coupon', applyCouponHandler)",
  ' }',
  '+',
  '+async function applyCouponHandler() {',
  '+  return 1',
  '+}',
].join('\n')

describe('layerHunks', () => {
  const hunks = parsePatch(PATCH)
  const focus = layerFocus(
    { path: 'src/routes/carts.ts', ranges: [{ start: 12, end: 12 }, { start: 20, end: 20 }] },
    { status: 'modified' },
  )

  it("keeps the layer's lines and two lines around them, in pieces with their own headers", () => {
    const pieces = layerHunks(hunks, focus.keys)
    const newLines = pieces.map((hunk) =>
      hunk.lines.map((line) => line.newNumber ?? 'old:' + line.oldNumber),
    )
    // Hunk 1: 12 ± 2 → 10..14 (new 15 is out). Hunk 2: 20 ± 2, the deletion right before 20 rides along.
    expect(newLines[0]).toEqual([10, 11, 12, 13, 14])
    expect(newLines[1]).toEqual([19, 'old:19', 20, 21, 22])
    expect(pieces[0].header).toBe('@@ -10,4 +10,5 @@')
    expect(pieces[1].header).toBe('@@ -18,3 +19,4 @@')
  })

  it('names a new file\'s empty old side as line 0', () => {
    const added = parsePatch('@@ -0,0 +1,3 @@\n+a\n+b\n+c')
    const keys = layerFocus({ path: 'n.ts', ranges: [{ start: 1, end: 1 }] }, { status: 'added' }).keys
    expect(layerHunks(added, keys)[0].header).toBe('@@ -0,0 +1,3 @@')
  })

  it('keeps the whole diff for a whole-file reference', () => {
    expect(layerHunks(hunks, new Set())).toEqual(hunks)
  })
})

describe('layerThreads', () => {
  const layer = {
    title: 'Routes',
    markdown: '',
    files: [
      { path: 'a.ts', ranges: [{ start: 10, end: 20 }] },
      { path: 'b.ts', ranges: [] },
    ],
  } as WalkthroughLayer
  const thread = (id: string, path: string | undefined, line?: number, lineEnd?: number) =>
    ({ id, path, line, lineEnd, comments: [] }) as unknown as CommentThread

  it('keeps threads on the ranges, file-level threads and any line of a whole-file reference', () => {
    const threads = [
      thread('in', 'a.ts', 12),
      thread('overlap', 'a.ts', 5, 10),
      thread('out', 'a.ts', 30),
      thread('file-level', 'a.ts'),
      thread('whole', 'b.ts', 99),
      thread('other', 'c.ts', 12),
      thread('general', undefined),
    ]
    expect(layerThreads(layer, threads).map((t) => t.id)).toEqual(['in', 'overlap', 'file-level', 'whole'])
  })
})

describe('review navigator', () => {
  it('maps sections to center views in navigator order, counting endpoints', () => {
    expect(sectionViewOf('summary')).toBeNull()
    expect(sectionViewOf('walkthrough')).toBeNull()
    expect(
      availableSectionViews(['summary', 'endpoint', 'setup', 'endpoint', 'architecture', 'walkthrough']),
    ).toEqual([
      { view: 'architecture', count: 1 },
      { view: 'endpoints', count: 2 },
      { view: 'setup', count: 1 },
    ])
  })

  it("names the analysis' phase for the Overview pill", () => {
    const base = { error: null, hasResult: false, stale: false, running: false, checkingCache: false }
    expect(analysisPhase(base)).toBe('idle')
    expect(analysisPhase({ ...base, checkingCache: true })).toBe('checking')
    expect(analysisPhase({ ...base, running: true, hasResult: true })).toBe('analyzing')
    expect(analysisPhase({ ...base, hasResult: true })).toBe('ready')
    expect(analysisPhase({ ...base, hasResult: true, stale: true })).toBe('outdated')
    expect(analysisPhase({ ...base, error: 'boom', hasResult: true })).toBe('failed')
  })
})

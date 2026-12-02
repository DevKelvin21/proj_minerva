import { describe, expect, it } from 'vitest'
import {
  mapReviewPoint,
  mapReviewPoints,
  parseLayerNumber,
  parsePointAt,
  parsePointPath,
  reviewPointsFromMarkdown,
  reviewPointsOf,
  summaryWithoutReviewList,
} from './review-points'
import type { DidacticSection } from './types'

describe('mapReviewPoint', () => {
  it('keeps a valid point and only its valid optional fields', () => {
    expect(mapReviewPoint({ kind: 'check', text: ' a  b ', layer: '2', path: 'src/a.ts', line: 4 })).toEqual({
      kind: 'check',
      text: 'a b',
      layer: 2,
      path: 'src/a.ts',
      line: 4,
    })
    expect(mapReviewPoint({ kind: 'note', text: 'x', layer: 1.5, path: '../a', line: 3 })).toEqual({
      kind: 'note',
      text: 'x',
    })
    // A line without a path means nothing.
    expect(mapReviewPoint({ kind: 'note', text: 'x', line: 3 })).toEqual({ kind: 'note', text: 'x' })
  })

  it('drops unknown kinds, missing or blank text and non-objects', () => {
    expect(mapReviewPoint({ kind: 'bug', text: 'x' })).toBeNull()
    expect(mapReviewPoint({ kind: 'check', text: '  \u0000 ' })).toBeNull()
    expect(mapReviewPoint({ kind: 'check' })).toBeNull()
    expect(mapReviewPoint('check')).toBeNull()
    expect(mapReviewPoint(null)).toBeNull()
  })

  it('caps the list', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ kind: 'note', text: 'p' + i }))
    expect(mapReviewPoints(many)).toHaveLength(8)
    expect(mapReviewPoints('nope')).toEqual([])
  })
})

describe('point fields', () => {
  it('accepts small positive layer numbers only', () => {
    expect(parseLayerNumber('1')).toBe(1)
    expect(parseLayerNumber(99)).toBe(99)
    for (const bad of ['0', '100', '-1', '1e1', ' ', 'x', 2.5, NaN, null]) {
      expect(parseLayerNumber(bad), String(bad)).toBeUndefined()
    }
  })

  it('accepts repo-relative paths only', () => {
    expect(parsePointPath('src/routes/carts.ts')).toBe('src/routes/carts.ts')
    expect(parsePointPath('docs/my file.md')).toBe('docs/my file.md')
    for (const bad of ['', '/etc/passwd', '~/.ssh/id', 'a/../b', 'a\\b', 'C:/x', 'https://x.io/a', 'a//b', 'a/\u0007b', 'x'.repeat(301)]) {
      expect(parsePointPath(bad), bad).toBeUndefined()
    }
  })

  it('splits path and line', () => {
    expect(parsePointAt('src/a.ts:18')).toEqual({ path: 'src/a.ts', line: 18 })
    expect(parsePointAt('src/a.ts:18-30')).toEqual({ path: 'src/a.ts', line: 18 })
    expect(parsePointAt('src/a.ts')).toEqual({ path: 'src/a.ts' })
    expect(parsePointAt('src/a.ts:0')).toEqual({ path: 'src/a.ts' })
    expect(parsePointAt('')).toEqual({})
  })
})

const oldSummary =
  '## What changes\n\nAdds an endpoint.\n\n**What to review:**\n' +
  '- The discount clamp: confirm it is\n  in this diff.\n' +
  '- The 409 case has no test.\n\nA closing line.'

describe('reviewPointsOf', () => {
  it('returns the structured points of the summary', () => {
    const sections: DidacticSection[] = [
      { kind: 'summary', markdown: oldSummary, points: [{ kind: 'check', text: 'Structured', layer: 1 }] },
    ]
    expect(reviewPointsOf({ sections })).toEqual([{ kind: 'check', text: 'Structured', layer: 1 }])
    expect(reviewPointsOf(sections)).toEqual([{ kind: 'check', text: 'Structured', layer: 1 }])
  })

  it('falls back to the "What to review" bullets of an older summary, without kind', () => {
    expect(reviewPointsOf([{ kind: 'summary', markdown: oldSummary }])).toEqual([
      { text: 'The discount clamp: confirm it is in this diff.' },
      { text: 'The 409 case has no test.' },
    ])
    expect(
      reviewPointsFromMarkdown('### Qué revisar\n\n1. Uno\n2. Dos'),
    ).toEqual([{ text: 'Uno' }, { text: 'Dos' }])
  })

  it('is empty without a summary or a review list', () => {
    expect(reviewPointsOf([])).toEqual([])
    expect(reviewPointsOf([{ kind: 'summary', markdown: '- a bullet\n- another' }])).toEqual([])
    expect(reviewPointsOf([{ kind: 'endpoint', markdown: oldSummary, snippets: [] }])).toEqual([])
  })
})

describe('summaryWithoutReviewList', () => {
  it('removes the heading and its bullets only', () => {
    expect(summaryWithoutReviewList(oldSummary)).toBe(
      '## What changes\n\nAdds an endpoint.\n\n\nA closing line.',
    )
    expect(summaryWithoutReviewList('No list here.')).toBe('No list here.')
  })
})

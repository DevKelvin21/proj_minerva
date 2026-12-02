import { describe, expect, it } from 'vitest'
import { countReviewPoints, explanationParts, extractReviewPoints, leadParagraph } from './review-points'

const SUMMARY = [
  '## What changes',
  '',
  'This PR adds the `POST /carts/:id/apply-coupon` endpoint.',
  '',
  '**Why it matters:** totals can change.',
  '',
  '**What to review:**',
  '- The discount clamp: confirm it is in this diff.',
  '- The 409 case has no test,',
  '  according to the last comment.',
  '- Validation lives in `CouponService`.',
  '',
  'Closing words.',
].join('\n')

describe('extractReviewPoints', () => {
  it('reads the "What to review" bullets (continuation lines included) and drops them from the rest', () => {
    const { points, rest } = extractReviewPoints(SUMMARY)
    expect(points.map((point) => point.text)).toEqual([
      'The discount clamp: confirm it is in this diff.',
      'The 409 case has no test, according to the last comment.',
      'Validation lives in `CouponService`.',
    ])
    expect(points.every((point) => point.kind === undefined)).toBe(true)
    expect(rest).toContain('Why it matters')
    expect(rest).toContain('Closing words.')
    expect(rest).not.toContain('What to review')
    expect(rest).not.toContain('discount clamp')
  })

  it('knows the Spanish heading and a markdown heading form', () => {
    expect(extractReviewPoints('Intro\n\n**Qué revisar:**\n- Uno\n- Dos').points).toHaveLength(2)
    expect(extractReviewPoints('### What to review\n\n1. One\n2. Two').points).toHaveLength(2)
  })

  it('leaves a summary without the block untouched', () => {
    expect(extractReviewPoints('## Summary\n\nNothing to list.')).toEqual({
      points: [],
      rest: '## Summary\n\nNothing to list.',
    })
  })
})

describe('countReviewPoints', () => {
  it('counts structured kinds and ignores points without one', () => {
    expect(
      countReviewPoints([{ text: 'a', kind: 'check' }, { text: 'b', kind: 'note' }, { text: 'c' }, { text: 'd', kind: 'check' }]),
    ).toEqual({ check: 2, note: 1 })
  })
})

describe('leadParagraph', () => {
  it('is the first paragraph that is not a heading or a list', () => {
    expect(leadParagraph(SUMMARY)).toBe('This PR adds the `POST /carts/:id/apply-coupon` endpoint.')
    expect(leadParagraph('## Only a heading')).toBe('')
  })
})

describe('explanationParts', () => {
  it('splits bullets into parts, keeping a lead line', () => {
    expect(explanationParts('Two steps:\n- First\n- Second\n  continued')).toEqual([
      'Two steps:',
      'First',
      'Second continued',
    ])
  })

  it('splits plain text by paragraph', () => {
    expect(explanationParts('One.\n\nTwo.')).toEqual(['One.', 'Two.'])
    expect(explanationParts('')).toEqual([])
  })
})

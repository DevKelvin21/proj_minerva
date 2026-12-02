import { describe, expect, it } from 'vitest'
import { explanationParts, leadParagraph } from './markdown-parts'

describe('leadParagraph', () => {
  it('is the first paragraph that is not a heading or a list', () => {
    const summary = [
      '## What changes',
      '',
      'This PR adds the `POST /carts/:id/apply-coupon` endpoint.',
      '',
      '- A bullet.',
    ].join('\n')
    expect(leadParagraph(summary)).toBe('This PR adds the `POST /carts/:id/apply-coupon` endpoint.')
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

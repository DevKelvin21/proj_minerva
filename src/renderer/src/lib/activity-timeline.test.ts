import { describe, expect, it } from 'vitest'
import type { CommentThread, PullRequestDetail } from '../../../shared/types'
import { buildActivity, countActivity, DEFAULT_ACTIVITY_KINDS, filterActivity } from './activity-timeline'

const user = (login: string) => ({ login })

const pr = {
  author: user('mgarcia'),
  createdAt: '2026-11-01T10:00:00Z',
  reviewers: [
    { user: user('dkumar'), vote: 'none', isRequired: true },
    { user: user('ada'), vote: 'approved', isRequired: false },
  ],
  checks: [{ name: 'CI', status: 'success', isBlocking: true, kind: 'policy' }],
  ciStatus: 'success',
  commits: 3,
  headSha: 'abcdef1234567',
} as unknown as PullRequestDetail

const threads = [
  {
    id: 't1',
    path: 'src/a.ts',
    line: 4,
    comments: [
      { id: 'c1', author: user('dkumar'), bodyMarkdown: 'First', createdAt: '2026-11-02T10:00:00Z' },
      { id: 'c2', author: user('mgarcia'), bodyMarkdown: 'Reply', createdAt: '2026-11-03T10:00:00Z' },
    ],
  },
] as unknown as CommentThread[]

describe('buildActivity', () => {
  const items = buildActivity({
    pr,
    threads,
    analysis: {
      generatedAt: '2026-11-04T10:00:00Z',
      generatedWith: { provider: 'opencode', model: 'big-pickle', options: {} },
    },
  })

  it('lists the current state first (no time), then dated events newest first', () => {
    expect(items.map((item) => item.event.type)).toEqual([
      'requested',
      'vote',
      'check',
      'commits',
      'analyzed',
      'comment',
      'comment',
      'opened',
    ])
    expect(items.slice(0, 4).every((item) => item.at === null)).toBe(true)
    const comments = items.filter((item) => item.event.type === 'comment')
    expect(comments.map((item) => item.event.type === 'comment' && item.event.reply)).toEqual([true, false])
  })

  it('counts and filters by kind; commits are off by default', () => {
    expect(countActivity(items)).toEqual({ reviews: 3, comments: 2, commits: 1, checks: 1, minerva: 1 })
    const shown = filterActivity(items, DEFAULT_ACTIVITY_KINDS)
    expect(shown.some((item) => item.kind === 'commits')).toBe(false)
    expect(shown).toHaveLength(items.length - 1)
  })

  it('falls back to the CI status when the provider lists no checks', () => {
    const noChecks = buildActivity({ pr: { ...pr, checks: undefined }, threads: [], analysis: null })
    expect(noChecks.some((item) => item.event.type === 'ci')).toBe(true)
    expect(noChecks.some((item) => item.event.type === 'analyzed')).toBe(false)
  })
})

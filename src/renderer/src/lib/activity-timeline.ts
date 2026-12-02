/**
 * The Overview's Activity timeline, built ONLY from what the review already
 * loads: the PR detail (author, reviewers and votes, checks, commit count,
 * auto-merge), its comment threads and the didactic analysis. No extra SCM
 * call. What the providers do not hand over today (individual commits,
 * when a vote or a review request happened, check run times) shows as the
 * PR's current state, without a time. Pure, no React; the panel translates.
 */
import type { ReviewerVote } from '../../../shared/scm'
import type {
  AnalysisGenerationInfo,
  CommentThread,
  PrCheck,
  PullRequestDetail,
  UserRef,
} from '../../../shared/types'

/** The timeline's filter chips. */
export type ActivityKind = 'reviews' | 'comments' | 'commits' | 'checks' | 'minerva'

export const ACTIVITY_KINDS: readonly ActivityKind[] = [
  'reviews',
  'comments',
  'commits',
  'checks',
  'minerva',
]

/** Commits only say "N commits" today: shown on demand, the rest by default. */
export const DEFAULT_ACTIVITY_KINDS: ReadonlySet<ActivityKind> = new Set<ActivityKind>([
  'reviews',
  'comments',
  'checks',
  'minerva',
])

export type ActivityEvent =
  | { type: 'opened'; actor: UserRef }
  | { type: 'comment'; actor: UserRef; threadId: string; path?: string; line?: number; reply: boolean; body: string }
  | { type: 'vote'; actor: UserRef; vote: Exclude<ReviewerVote, 'none'>; required: boolean }
  | { type: 'requested'; actor: UserRef; required: boolean }
  | { type: 'autoMerge'; actor: UserRef }
  | { type: 'commits'; count: number; headSha: string }
  | { type: 'check'; name: string; status: PrCheck['status']; blocking: boolean }
  | { type: 'ci'; status: Exclude<PullRequestDetail['ciStatus'], null> }
  | { type: 'analyzed'; generatedWith: AnalysisGenerationInfo }

export interface ActivityItem {
  id: string
  kind: ActivityKind
  /** ISO time; `null` = current state the provider gives without a time. */
  at: string | null
  event: ActivityEvent
}

export interface ActivityInput {
  pr: PullRequestDetail
  threads: readonly CommentThread[]
  /** The analysis on screen, when there is one. */
  analysis: { generatedAt: string; generatedWith: AnalysisGenerationInfo } | null
}

const KIND_OF: Record<ActivityEvent['type'], ActivityKind> = {
  opened: 'reviews',
  comment: 'comments',
  vote: 'reviews',
  requested: 'reviews',
  autoMerge: 'reviews',
  commits: 'commits',
  check: 'checks',
  ci: 'checks',
  analyzed: 'minerva',
}

function item(id: string, at: string | null, event: ActivityEvent): ActivityItem {
  return { id, kind: KIND_OF[event.type], at, event }
}

/**
 * Every activity item of the PR: the current state first (votes, review
 * requests, checks, commits: no time), then the dated events newest first.
 */
export function buildActivity({ pr, threads, analysis }: ActivityInput): ActivityItem[] {
  const state: ActivityItem[] = []
  const dated: ActivityItem[] = []

  for (const reviewer of pr.reviewers) {
    const id = 'reviewer:' + reviewer.user.login
    state.push(
      reviewer.vote === 'none'
        ? item(id, null, { type: 'requested', actor: reviewer.user, required: reviewer.isRequired })
        : item(id, null, {
            type: 'vote',
            actor: reviewer.user,
            vote: reviewer.vote,
            required: reviewer.isRequired,
          }),
    )
  }
  if (pr.autoComplete) {
    state.push(item('auto-merge', null, { type: 'autoMerge', actor: pr.autoComplete.setBy }))
  }
  if ((pr.checks?.length ?? 0) > 0) {
    pr.checks?.forEach((check, index) => {
      state.push(
        item('check:' + index + ':' + check.name, null, {
          type: 'check',
          name: check.name,
          status: check.status,
          blocking: check.isBlocking,
        }),
      )
    })
  } else if (pr.ciStatus) {
    state.push(item('ci', null, { type: 'ci', status: pr.ciStatus }))
  }
  if (pr.commits > 0) {
    state.push(item('commits', null, { type: 'commits', count: pr.commits, headSha: pr.headSha }))
  }

  dated.push(item('opened', pr.createdAt, { type: 'opened', actor: pr.author }))
  for (const thread of threads) {
    thread.comments.forEach((comment, index) => {
      dated.push(
        item('comment:' + comment.id, comment.createdAt, {
          type: 'comment',
          actor: comment.author,
          threadId: thread.id,
          path: thread.path,
          line: thread.line,
          reply: index > 0,
          body: comment.bodyMarkdown,
        }),
      )
    })
  }
  if (analysis) {
    dated.push(
      item('analysis', analysis.generatedAt, {
        type: 'analyzed',
        generatedWith: analysis.generatedWith,
      }),
    )
  }

  dated.sort((a, b) => Date.parse(b.at ?? '') - Date.parse(a.at ?? ''))
  return [...state, ...dated]
}

export function filterActivity(
  items: readonly ActivityItem[],
  kinds: ReadonlySet<ActivityKind>,
): ActivityItem[] {
  return items.filter((entry) => kinds.has(entry.kind))
}

/** How many items each filter chip covers. */
export function countActivity(items: readonly ActivityItem[]): Record<ActivityKind, number> {
  const counts: Record<ActivityKind, number> = {
    reviews: 0,
    comments: 0,
    commits: 0,
    checks: 0,
    minerva: 0,
  }
  for (const entry of items) counts[entry.kind] += 1
  return counts
}

import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../stores/app-store'
import { usePullRequestDetail } from '../../hooks/use-pull-request-detail'
import { useCommentThreads } from '../../hooks/use-comment-threads'
import { usePullRequestFiles } from '../../hooks/use-pull-request-files'
import { ThreadActionsContext, type ThreadActions } from '../../hooks/thread-actions'
import { ReviewAnalysisContext, useReviewAnalysisSource } from '../../hooks/use-review-analysis'
import { ReviewDataContext, type ReviewData } from '../../hooks/use-review-data'
import { EmptyState } from '../ui/EmptyState'
import { icons } from '../ui/icons'
import { prKey, type RepoRef } from '../../../../shared/scm'
import type { PullRequestDetail } from '../../../../shared/types'
import { ReviewHeader } from './ReviewHeader'
import { ReviewNavigator } from './ReviewNavigator'
import { ReviewCenter } from './ReviewCenter'
import { ContextPanel } from './ContextPanel'
import { useReviewKeys } from './use-review-keys'

/**
 * The review of `selectedPr`, modelled on CodeRabbit's review surface:
 *
 *   [one-line PR header ··········································· Submit review ▾]
 *   [navigator: Layers | Files] [center: ONE view] [context: Activity · This layer | Ask AI]
 *
 * The navigator mixes the story (Overview, the analysis sections, the
 * Conversation) with the walkthrough's ordered layers, or lists the files;
 * the center shows the one thing picked there; the context panel explains
 * what the center shows. On `md`/`sm` the navigator and the context panel
 * are drawers and the center keeps the room (`lib/layout.ts`).
 *
 * Everything per PR (threads, files, the analysis, drafts) is remounted
 * with `key` when the PR changes, and asked of main once, here.
 */
export function ReviewPane(): React.JSX.Element {
  const { t } = useTranslation()
  const selectedPr = useAppStore((s) => s.selectedPr)

  if (!selectedPr) {
    return (
      <section className="flex flex-1 flex-col bg-bg">
        <EmptyState
          icon={icons.pullRequest}
          title={t('layout.center.choosePrTitle')}
          hint={t('layout.center.choosePrHint')}
        />
      </section>
    )
  }

  // Remounted per PR: every per-PR hook starts clean, and nothing is asked of
  // main until there IS a PR (no placeholder repo, no "invalid payload").
  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-bg">
      <PrReview
        key={prKey(selectedPr.repo, selectedPr.number)}
        repo={selectedPr.repo}
        number={selectedPr.number}
      />
    </section>
  )
}

function PrReview({ repo, number }: { repo: RepoRef; number: number }): React.JSX.Element {
  const { t } = useTranslation()
  const { detail, error } = usePullRequestDetail(repo, number)
  // The analysis is attached as soon as the PR opens (not after its detail):
  // a cached one shows with the first paint of the review.
  const analysis = useReviewAnalysisSource(repo, number)

  if (error) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <EmptyState icon={icons.error} title={t('layout.center.loadFailed')} hint={error} />
      </div>
    )
  }

  // A reload of the SAME PR (after a retarget) keeps the old detail on screen;
  // only a detail of another PR (or none yet) shows the loading state.
  const detailIsCurrent =
    detail !== null && prKey(detail.repo, detail.number) === prKey(repo, number)
  if (!detail || !detailIsCurrent) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <EmptyState loading title={t('layout.center.loading')} hint={`${repo.fullName}#${number}`} />
      </div>
    )
  }

  // Keyed on the base: a retarget changes the diff, so threads and files refetch.
  return (
    <ReviewAnalysisContext.Provider value={analysis}>
      <PrReviewBody key={detail.baseRef} detail={detail} />
    </ReviewAnalysisContext.Provider>
  )
}

function PrReviewBody({ detail }: { detail: PullRequestDetail }): React.JSX.Element {
  const { repo, number } = detail

  // Threads and files of the PR: asked once here and shared by every view.
  const {
    threads,
    loading: threadsLoading,
    error: threadsError,
    reload: reloadThreads,
    applyThreadStatus,
  } = useCommentThreads(repo, number)
  const { files, loading: filesLoading, error: filesError } = usePullRequestFiles(repo, number)

  // The activity inbox opened this PR again (`openPrAt`): a comment may have
  // arrived after the threads were fetched. The first value is the mount's
  // own fetch, so only a later change reloads.
  const threadsRefreshToken = useAppStore((s) => s.threadsRefreshToken)
  const [seenRefreshToken] = useState(threadsRefreshToken)
  useEffect(() => {
    if (threadsRefreshToken === seenRefreshToken) return
    void (async () => {
      await reloadThreads()
    })()
  }, [threadsRefreshToken, seenRefreshToken, reloadThreads])

  const headSha = detail.headSha
  const actions: ThreadActions = useMemo(() => {
    const previousPaths = new Map(
      files.filter((f) => f.previousPath).map((f) => [f.path, f.previousPath!] as const),
    )
    return {
      repo,
      number,
      headSha,
      previousPathOf: (path) => previousPaths.get(path),
      reply: async (threadId, bodyMarkdown) => {
        await window.minerva.scm.postComment({ repo, number, bodyMarkdown, threadId })
        await reloadThreads()
      },
      setStatus: async (threadId, status) => {
        const updated = await window.minerva.scm.setThreadStatus({ repo, number, threadId, status })
        applyThreadStatus(updated)
        return updated
      },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `repo` is fixed for this mount (keyed by PR).
  }, [number, headSha, files, reloadThreads, applyThreadStatus])

  const data: ReviewData = useMemo(
    () => ({
      pr: detail,
      threads,
      threadsLoading,
      threadsError,
      reloadThreads,
      files,
      filesLoading,
      filesError,
    }),
    [detail, threads, threadsLoading, threadsError, reloadThreads, files, filesLoading, filesError],
  )

  return (
    <ThreadActionsContext.Provider value={actions}>
      <ReviewDataContext.Provider value={data}>
        <ReviewLayout />
      </ReviewDataContext.Provider>
    </ThreadActionsContext.Provider>
  )
}

function ReviewLayout(): React.JSX.Element {
  useReviewKeys()
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" data-testid="review-layout">
      <ReviewHeader />
      {/* `relative`: on the narrow tiers the navigator and the context panel are drawers over this row. */}
      <div className="relative flex min-h-0 min-w-0 flex-1">
        <ReviewNavigator />
        <ReviewCenter />
        <ContextPanel />
      </div>
    </div>
  )
}

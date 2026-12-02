import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../stores/app-store'
import { useLayoutTier } from '../../hooks/use-layout-tier'
import { useReviewData } from '../../hooks/use-review-data'
import { threadStatusLabel } from '../../lib/scm-labels'
import {
  countThreadsByFilter,
  filterThreads,
  groupThreadsByFile,
  matchesThreadFilter,
  THREAD_STATUS_ORDER,
  type ThreadFilter,
} from '../../lib/thread-groups'
import { Avatar } from '../ui/Avatar'
import { Chip } from '../ui/Chip'
import { InlineError } from '../ui/InlineError'
import { Markdown } from '../ui/Markdown'
import { Spinner } from '../ui/Spinner'
import { CommentComposer } from '../pr-detail/CommentComposer'
import { ThreadGroupList } from '../pr-detail/ThreadGroupList'

/**
 * The PR read top to bottom, and the ONE place for its threads: the
 * description, the general-comment composer (Cmd/Ctrl+Enter posts), a
 * filter row (All, Open, then each status present), and every thread that
 * matches, grouped by file ("General" first, each line thread with the code
 * it points at and a `path:line` link to that line in the file view).
 * All by default, so a jump to any thread (the inbox, a chat chip) lands.
 */
export function ConversationView(): React.JSX.Element {
  const { t } = useTranslation()
  const { pr, threads, threadsLoading: loading, threadsError: error, reloadThreads: reload, files, filesLoading } =
    useReviewData()
  const expandedThreadId = useAppStore((s) => s.expandedThreadId)
  const pendingFocus = useAppStore((s) => s.pendingConversationFocus)
  const clearPendingFocus = useAppStore((s) => s.clearPendingConversationFocus)
  const tier = useLayoutTier()
  const [pickedFilter, setFilter] = useState<ThreadFilter>('all')

  // A jump to a thread the filter hides shows every thread instead.
  const pendingThread = pendingFocus ? threads.find((thread) => thread.id === pendingFocus) : undefined
  const filter: ThreadFilter =
    pendingThread && !matchesThreadFilter(pendingThread, pickedFilter) ? 'all' : pickedFilter

  const counts = useMemo(() => countThreadsByFilter(threads), [threads])
  const groups = useMemo(() => groupThreadsByFile(filterThreads(threads, filter)), [threads, filter])

  // Arriving from the activity inbox: scroll to the thread once it is listed.
  // Until then wait: the threads may still be (re)loading, and the effect
  // re-runs when they land. Opening another PR drops the request.
  useEffect(() => {
    if (!pendingFocus || !threads.some((thread) => thread.id === pendingFocus)) return
    const card = document.querySelector<HTMLElement>(
      `[data-thread-id="${CSS.escape(pendingFocus)}"]`,
    )
    if (!card) return
    card.scrollIntoView({ block: 'center' })
    // The highlighted card is focusable (tabIndex -1): keyboard and screen readers land on it,
    // unless focus is already inside it (an AI answer just went into its reply box).
    if (!card.contains(document.activeElement)) card.focus({ preventScroll: true })
    clearPendingFocus()
  }, [pendingFocus, threads, groups, clearPendingFocus])

  async function postGeneralComment(bodyMarkdown: string): Promise<void> {
    await window.minerva.scm.postComment({ repo: pr.repo, number: pr.number, bodyMarkdown })
    await reload()
  }

  const filters: Array<{ value: ThreadFilter; label: string }> = [
    { value: 'all', label: t('comments.tab.filterAll') },
    { value: 'open', label: t('comments.tab.filterOpen') },
    ...THREAD_STATUS_ORDER.filter((status) => counts[status] > 0).map((status) => ({
      value: status as ThreadFilter,
      label: threadStatusLabel(status, t),
    })),
  ]

  const hasDescription = pr.bodyMarkdown.trim().length > 0

  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-testid="conversation-view">
      <div
        className={`mx-auto flex w-full max-w-[900px] flex-col gap-3 ${tier.w === 'sm' ? 'p-2' : 'p-4'}`}
      >
        <article
          className="min-w-0 rounded-md border border-border bg-panel p-3"
          data-testid="pr-description"
        >
          <div className="mb-2 flex min-w-0 items-center gap-2 text-xs text-muted">
            <Avatar user={pr.author} size={18} />
            <span className="truncate font-medium text-text">
              {pr.author.displayName ?? pr.author.login}
            </span>
            <span className="shrink-0">{t('comments.conversation.openedThisPr')}</span>
          </div>
          {hasDescription ? (
            <Markdown content={pr.bodyMarkdown} />
          ) : (
            <p className="text-sm text-muted italic">{t('comments.conversation.noDescription')}</p>
          )}
        </article>

        <CommentComposer
          collapsible
          label={t('comments.conversation.generalCommentLabel')}
          placeholder={t('comments.conversation.placeholder')}
          submitLabel={t('comments.conversation.submit')}
          clearOnSubmit
          onSubmit={postGeneralComment}
        />

        {threads.length > 0 && (
          <div
            role="group"
            aria-label={t('comments.tab.filterGroup')}
            className="flex flex-wrap items-center gap-1.5"
          >
            {filters.map((option) => (
              <Chip
                key={option.value}
                selected={filter === option.value}
                data-filter={option.value}
                onClick={() => setFilter(option.value)}
                count={counts[option.value]}
                countTestId="filter-count"
              >
                {option.label}
              </Chip>
            ))}
          </div>
        )}

        {error && (
          <InlineError
            message={t('comments.conversation.loadError', { error })}
            onRetry={() => void reload()}
          />
        )}
        {!error && loading && threads.length === 0 && (
          <p className="flex items-center gap-2 text-sm text-muted">
            <Spinner />
            {t('comments.conversation.loading')}
          </p>
        )}
        {!error && !loading && threads.length === 0 && (
          <p className="text-sm text-muted">{t('comments.conversation.empty')}</p>
        )}
        {!error && threads.length > 0 && groups.length === 0 && (
          <p className="text-sm text-muted">{t('comments.tab.noMatch')}</p>
        )}

        <ThreadGroupList
          groups={groups}
          files={filesLoading ? null : files}
          highlightedThreadId={expandedThreadId}
        />
      </div>
    </div>
  )
}

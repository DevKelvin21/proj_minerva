import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocale } from '../../i18n/use-locale'
import { useReviewAnalysis } from '../../hooks/use-review-analysis'
import { useReviewData } from '../../hooks/use-review-data'
import {
  ACTIVITY_KINDS,
  buildActivity,
  countActivity,
  DEFAULT_ACTIVITY_KINDS,
  filterActivity,
  type ActivityEvent,
  type ActivityItem,
  type ActivityKind,
} from '../../lib/activity-timeline'
import { commentPreview } from '../../lib/comment-preview'
import { formatAbsoluteTime, formatRelativeTime } from '../../lib/relative-time'
import { reviewerVoteLabel } from '../../lib/scm-labels'
import { useAppStore } from '../../stores/app-store'
import { Avatar } from '../ui/Avatar'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Icon } from '../ui/Icon'
import { icons, type IconGlyph } from '../ui/icons'

const KIND_ICON: Record<ActivityKind, IconGlyph> = {
  reviews: icons.review,
  comments: icons.comment,
  commits: icons.commit,
  checks: icons.success,
  minerva: icons.ai,
}

/**
 * The Overview's context: ONE timeline of what happened on the PR and where
 * it stands (votes and review requests, comments, commits, checks, and
 * "Minerva analyzed the PR"), with a chip per kind and All · None · Reset.
 * Built only from what the review already loaded (`buildActivity`): what
 * the providers do not hand over shows as current state, without a time.
 */
export function ActivityPanel(): React.JSX.Element {
  const { t } = useTranslation()
  const { pr, threads } = useReviewData()
  const { analysis } = useReviewAnalysis()
  const [kinds, setKinds] = useState<ReadonlySet<ActivityKind>>(DEFAULT_ACTIVITY_KINDS)

  const items = useMemo(
    () =>
      buildActivity({
        pr,
        threads,
        analysis: analysis ? { generatedAt: analysis.generatedAt, generatedWith: analysis.generatedWith } : null,
      }),
    [pr, threads, analysis],
  )
  const counts = useMemo(() => countActivity(items), [items])
  const shown = useMemo(() => filterActivity(items, kinds), [items, kinds])
  const current = shown.filter((item) => item.at === null)
  const dated = shown.filter((item) => item.at !== null)

  function toggle(kind: ActivityKind): void {
    setKinds((prev) => {
      const next = new Set(prev)
      if (next.has(kind)) next.delete(kind)
      else next.add(kind)
      return next
    })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="activity-panel">
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-border px-3 py-2">
        <div
          role="group"
          aria-label={t('reviewLayout.activity.filters')}
          className="flex flex-wrap items-center gap-1"
        >
          {ACTIVITY_KINDS.map((kind) => (
            <Chip
              key={kind}
              size="sm"
              selected={kinds.has(kind)}
              onClick={() => toggle(kind)}
              data-kind={kind}
              count={counts[kind]}
            >
              {t(`reviewLayout.activity.kind.${kind}`)}
            </Chip>
          ))}
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-muted">
          <Button variant="link" size="xs" onClick={() => setKinds(new Set(ACTIVITY_KINDS))}>
            {t('reviewLayout.activity.all')}
          </Button>
          <span aria-hidden>·</span>
          <Button variant="link" size="xs" onClick={() => setKinds(new Set())}>
            {t('reviewLayout.activity.none')}
          </Button>
          <span aria-hidden>·</span>
          <Button variant="link" size="xs" onClick={() => setKinds(DEFAULT_ACTIVITY_KINDS)}>
            {t('reviewLayout.activity.reset')}
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {shown.length === 0 ? (
          <p className="text-xs text-muted">{t('reviewLayout.activity.empty')}</p>
        ) : (
          <>
            {current.length > 0 && (
              <section aria-label={t('reviewLayout.activity.currentState')} className="mb-3">
                <h3 className="pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">
                  {t('reviewLayout.activity.currentState')}
                </h3>
                <ol className="flex flex-col gap-1.5">
                  {current.map((item) => (
                    <ActivityRow key={item.id} item={item} />
                  ))}
                </ol>
              </section>
            )}
            {dated.length > 0 && (
              <section aria-label={t('reviewLayout.activity.timeline')}>
                <h3 className="pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">
                  {t('reviewLayout.activity.timeline')}
                </h3>
                <ol className="relative flex flex-col gap-2.5 border-l border-border pl-3" data-testid="activity-timeline">
                  {dated.map((item) => (
                    <ActivityRow key={item.id} item={item} />
                  ))}
                </ol>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function ActivityRow({ item }: { item: ActivityItem }): React.JSX.Element {
  const { t } = useTranslation()
  const { locale } = useLocale()
  const { pr } = useReviewData()
  const openConversationThread = useAppStore((s) => s.openConversationThread)
  const openLineThread = useAppStore((s) => s.openLineThread)
  const { event } = item
  const actor = 'actor' in event ? event.actor : null
  const who = actor ? (actor.displayName ?? actor.login) : null

  let text: string
  let onOpen: (() => void) | null = null
  let detail: string | null = null
  let tone = 'text-muted'
  switch (event.type) {
    case 'opened':
      text = t('reviewLayout.activity.event.opened', { who })
      break
    case 'comment': {
      text = event.reply
        ? t('reviewLayout.activity.event.replied', { who })
        : event.path
          ? t('reviewLayout.activity.event.commentedOn', {
              who,
              where: event.line !== undefined ? `${event.path}:${event.line}` : event.path,
            })
          : t('reviewLayout.activity.event.commented', { who })
      detail = commentPreview(event.body)
      const path = event.path
      onOpen = path
        ? () => openLineThread(path, event.line ?? 0, event.threadId)
        : () => openConversationThread(event.threadId)
      break
    }
    case 'vote':
      text = t('reviewLayout.activity.event.vote', {
        who,
        vote: reviewerVoteLabel(event.vote, t, pr.repo.provider),
      })
      tone =
        event.vote === 'approved' || event.vote === 'approved_with_suggestions'
          ? 'text-success'
          : event.vote === 'rejected'
            ? 'text-danger'
            : 'text-warning'
      break
    case 'requested':
      text = event.required
        ? t('reviewLayout.activity.event.requestedRequired', { who })
        : t('reviewLayout.activity.event.requested', { who })
      break
    case 'autoMerge':
      text =
        pr.repo.provider === 'azure'
          ? t('prDetail.header.autoComplete', { name: who })
          : t('prDetail.header.autoMergeSetBy', { name: who })
      tone = 'text-accent'
      break
    case 'commits':
      text = t('reviewLayout.activity.event.commits', {
        count: event.count,
        sha: event.headSha.slice(0, 7),
      })
      break
    case 'check':
      text = t('reviewLayout.activity.event.check', {
        name: event.name,
        status: t(`prDetail.header.checkStatus.${event.status}`),
      })
      tone = checkTone(event.status)
      break
    case 'ci':
      text = t(`prList.ci.${event.status}`)
      tone = checkTone(event.status)
      break
    case 'analyzed':
      text = t('reviewLayout.activity.event.analyzed', { model: event.generatedWith.model })
      tone = 'text-accent'
      break
  }

  const body = (
    <>
      <span className="flex min-w-0 items-start gap-2">
        {actor ? (
          <Avatar user={actor} size={16} />
        ) : (
          <Icon icon={iconOf(event)} size="sm" className={`mt-px shrink-0 ${tone}`} />
        )}
        <span className="min-w-0 flex-1 text-xs text-text">
          <span className={actor && tone !== 'text-muted' ? tone : undefined}>{text}</span>
          {detail && <span className="mt-0.5 block truncate text-[11px] text-muted">{detail}</span>}
        </span>
      </span>
      {item.at && (
        <time
          dateTime={item.at}
          title={formatAbsoluteTime(item.at, locale)}
          className="pl-6 text-[11px] text-muted"
        >
          {formatRelativeTime(item.at, locale)}
        </time>
      )}
    </>
  )

  return (
    <li data-testid="activity-item" data-kind={item.kind} className="min-w-0">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="flex w-full min-w-0 flex-col gap-0.5 rounded-md text-left hover:bg-border/40"
        >
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-col gap-0.5">{body}</div>
      )}
    </li>
  )
}

function iconOf(event: ActivityEvent): IconGlyph {
  switch (event.type) {
    case 'commits':
      return icons.commit
    case 'check':
    case 'ci':
      return event.status === 'success'
        ? icons.success
        : event.status === 'failure'
          ? icons.error
          : event.status === 'pending'
            ? icons.pending
            : icons.skipped
    case 'analyzed':
      return icons.ai
    default:
      return KIND_ICON.reviews
  }
}

function checkTone(status: string): string {
  return status === 'success'
    ? 'text-success'
    : status === 'failure'
      ? 'text-danger'
      : status === 'pending'
        ? 'text-warning'
        : 'text-muted'
}

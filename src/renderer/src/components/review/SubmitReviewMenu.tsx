import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PullRequestDetail } from '../../../../shared/types'
import { useMergeControl } from '../../hooks/use-merge-control'
import { reviewerVoteLabel } from '../../lib/scm-labels'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { icons, type IconGlyph } from '../ui/icons'
import { ReviewPanel } from '../pr-detail/ReviewPanel'
import { AutoMergeBadge, MergeNotice, MergePanel } from '../pr-detail/MergePanel'

/** The trigger's glyph and color for the user's own standing vote. */
function voteLook(pr: PullRequestDetail): { icon: IconGlyph; className: string } {
  switch (pr.viewer?.vote) {
    case 'approved':
    case 'approved_with_suggestions':
      return { icon: icons.approved, className: 'text-success' }
    case 'changes_requested':
      return { icon: icons.changesRequested, className: 'text-warning' }
    case 'rejected':
      return { icon: icons.error, className: 'text-danger' }
    default:
      return { icon: icons.review, className: '' }
  }
}

interface SubmitReviewMenuProps {
  pr: PullRequestDetail
  /** Narrow header: the trigger shows its glyph only (the label stays its name). */
  compact: boolean
}

/**
 * The ONE action of the review header: "Submit review ▾". Its popover holds
 * the review form (verdict + summary + Submit review, T3 Code style) and,
 * while the PR is open, the Merge options under it (strategy, branch and
 * work items, merge now, auto-merge / auto-complete). Both keep their flows:
 * main re-checks the PR and asks with a native dialog before a vote or a
 * merge; nothing here writes on its own. The trigger shows your own vote.
 *
 * The header is remounted per PR (`key`), so drafts and merge state never
 * leak to another PR. After a merge, "Merged" (or "Completing…") stays next
 * to the trigger.
 */
export function SubmitReviewMenu({ pr, compact }: SubmitReviewMenuProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverId = useId()
  const merge = useMergeControl(pr, {
    onDone: () => setOpen(false),
    onFailure: () => setOpen(true),
  })

  // Outside click and Escape close the popover (focus back on the trigger for Escape).
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const notice = merge.notice ? <MergeNotice notice={merge.notice} /> : null
  if (pr.state !== 'open') return notice

  const vote = pr.viewer?.vote
  const voted = vote !== undefined && vote !== 'none'
  const label = t('reviewLayout.header.submitReview')
  const title = voted
    ? t('reviewLayout.header.submitReviewVoted', {
        vote: reviewerVoteLabel(vote, t, pr.repo.provider),
      })
    : label
  const look = voteLook(pr)

  return (
    <div className="flex min-w-0 shrink-0 items-center gap-2">
      <AutoMergeBadge pr={pr} />
      {notice}
      <div ref={wrapperRef} className="relative shrink-0" data-no-drag>
        <Button
          ref={triggerRef}
          variant="secondary"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          aria-label={compact ? title : undefined}
          title={title}
          onClick={() => {
            if (!open) merge.reload()
            setOpen((value) => !value)
          }}
          data-testid="submit-review"
          data-vote={vote ?? 'unknown'}
          icon={<Icon icon={look.icon} size="sm" className={look.className} />}
        >
          {!compact && label}
          <Icon icon={icons.dropdown} size="sm" />
        </Button>
        {open && (
          <div
            id={popoverId}
            role="dialog"
            aria-label={t('reviewLayout.header.submitDialog', { number: pr.number })}
            className="absolute right-0 z-30 mt-2 flex max-h-[80vh] w-[24rem] max-w-[calc(100vw-2rem)] flex-col overflow-y-auto rounded-lg border border-border bg-panel text-left shadow-2xl"
            data-testid="submit-review-popover"
          >
            <section
              className="flex flex-col gap-3 p-4"
              data-testid="review-popover"
              aria-label={t('prDetail.review.title', { number: pr.number })}
            >
              <ReviewPanel pr={pr} onSubmitted={() => setOpen(false)} />
            </section>
            <section
              className="flex flex-col gap-3 border-t border-border p-4"
              data-testid="merge-popover"
              aria-label={
                pr.repo.provider === 'azure'
                  ? t('prDetail.merge.titleComplete', { number: pr.number })
                  : t('prDetail.merge.title', { number: pr.number })
              }
            >
              <MergePanel
                // Remounted when the options of another head arrive: the choices restart from them.
                key={merge.options?.headSha ?? 'loading'}
                pr={pr}
                options={merge.options}
                loading={merge.loading}
                error={merge.error}
                busy={merge.busy}
                failure={merge.failure}
                onRetry={merge.reload}
                onMerge={(choice) => void merge.run('merge', choice)}
                onAutoOn={(choice) => void merge.run('autoOn', choice)}
                onAutoOff={() => void merge.run('autoOff', null)}
              />
            </section>
          </div>
        )}
      </div>
    </div>
  )
}

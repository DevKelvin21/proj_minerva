import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { prKey, shortRef } from '../../../../shared/scm'
import type { PullRequestDetail } from '../../../../shared/types'
import { useElementWidth } from '../../hooks/use-element-width'
import { useLayoutTier } from '../../hooks/use-layout-tier'
import { useReviewData } from '../../hooks/use-review-data'
import { useStacks } from '../../hooks/use-stacks'
import { reviewColumnsAreDrawers } from '../../lib/layout'
import { descendantsOf, locatePrInStacks } from '../../lib/stacks'
import { useAppStore } from '../../stores/app-store'
import { Badge, type BadgeTone } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { icons } from '../ui/icons'
import { RetargetNote } from '../stacks/RetargetNote'
import { RetargetPanel } from '../stacks/RetargetPanel'
import { StackContext, StackOrphanFlag } from '../stacks/StackContext'
import { SubmitReviewMenu } from './SubmitReviewMenu'

const STATE_TONE: Record<'open' | 'draft' | 'merged' | 'closed', BadgeTone> = {
  open: 'success',
  draft: 'neutral',
  merged: 'merged',
  closed: 'danger',
}

/** "N of M approved", from the reviewers' standing votes. */
function approvalsOf(pr: PullRequestDetail): { approved: number; blocking: boolean } {
  return {
    approved: pr.reviewers.filter(
      (reviewer) => reviewer.vote === 'approved' || reviewer.vote === 'approved_with_suggestions',
    ).length,
    blocking: pr.reviewers.some(
      (reviewer) => reviewer.vote === 'rejected' || reviewer.vote === 'changes_requested',
    ),
  }
}

/**
 * The review's one-line PR header (~42px): state, title, a muted
 * "repo #n · N files · Stack: i of n" (the stack chip opens the stack map and
 * the "Change target branch…" form under the header), then the approvals
 * and ONE action, "Submit review ▾" (review form + merge options). The rest
 * of what the old PR bar and its Details popover showed lives in the
 * Overview (Details and Before merge cards).
 *
 * Remounted per PR (`key`), so the stack panel, the retarget form and the
 * review/merge state never carry over to another PR. Sized by its own
 * width: the meta line, then the approvals text, then the action's label
 * give way, in that order.
 */
export function ReviewHeader(): React.JSX.Element {
  const { pr } = useReviewData()
  const stackNav = useAppStore((s) => s.stackNav)
  return (
    <ReviewHeaderBody
      key={prKey(pr.repo, pr.number)}
      pr={pr}
      // Opened from a stack ("Review stack", a board card): its map and
      // Previous / Next are the navigation the reviewer asked for.
      stackOpenByDefault={stackNav !== null && stackNav.keys.includes(prKey(pr.repo, pr.number))}
    />
  )
}

function ReviewHeaderBody({
  pr,
  stackOpenByDefault,
}: {
  pr: PullRequestDetail
  stackOpenByDefault: boolean
}): React.JSX.Element {
  const { t } = useTranslation()
  const { files, filesLoading } = useReviewData()
  const tier = useLayoutTier()
  const toggleNavigator = useAppStore((s) => s.toggleNavigator)
  const navigatorDrawerOpen = useAppStore((s) => s.navigatorDrawerOpen)
  const { ref, width } = useElementWidth<HTMLDivElement>()
  const [panelOpen, setPanelOpen] = useState(stackOpenByDefault)
  const [editingBase, setEditingBase] = useState(false)
  const { stacks } = useStacks()
  const location = stacks ? locatePrInStacks(stacks, prKey(pr.repo, pr.number)) : null

  const barWidth = width ?? 0
  const showMeta = barWidth === 0 || barWidth >= 700
  const showApprovalsText = barWidth === 0 || barWidth >= 760
  const compactAction = barWidth > 0 && barWidth < 520
  const drawers = reviewColumnsAreDrawers(tier.w)

  const state = pr.state === 'open' && pr.isDraft ? 'draft' : pr.state
  const fileCount = pr.changedFiles ?? (filesLoading ? null : files.length)
  const { approved, blocking } = approvalsOf(pr)
  const approvalsText = t('prDetail.header.summary.approvals', {
    approved,
    count: pr.reviewers.length,
  })

  const chipLabel = location
    ? t('reviewLayout.header.stack', {
        position: location.path.length,
        total: location.path.length + descendantsOf(location.node).length,
      })
    : t('reviewLayout.header.branches', { head: shortRef(pr.headRef), base: shortRef(pr.baseRef) })

  return (
    <header className="shrink-0 border-b border-border bg-panel">
      <div
        ref={ref}
        className="flex h-[42px] min-w-0 items-center gap-2 px-3"
        data-testid="review-header"
      >
        {drawers && (
          <IconButton
            icon={<Icon icon={icons.navigator} size="md" />}
            label={t('reviewLayout.nav.open')}
            active={navigatorDrawerOpen}
            onClick={toggleNavigator}
            data-testid="navigator-drawer-toggle"
          />
        )}
        <Badge tone={STATE_TONE[state]} data-testid="review-state">
          {t(`prList.state.${state}`)}
        </Badge>
        <h1 className="min-w-0 shrink truncate text-sm font-semibold text-text" title={pr.title}>
          {pr.title}
        </h1>
        {showMeta && (
          <>
            <span aria-hidden className="h-4 w-px shrink-0 bg-border" />
            <p className="flex min-w-0 shrink-[2] items-center gap-1.5 truncate text-xs text-muted">
              <span className="shrink-0" title={pr.repo.fullName}>
                {pr.repo.fullName.slice(pr.repo.fullName.lastIndexOf('/') + 1)} #{pr.number}
              </span>
              {fileCount !== null && (
                <>
                  <span aria-hidden>·</span>
                  <span className="shrink-0">
                    {t('reviewLayout.header.files', { count: fileCount })}
                  </span>
                </>
              )}
              <span aria-hidden>·</span>
              <button
                type="button"
                onClick={() => setPanelOpen((value) => !value)}
                aria-expanded={panelOpen}
                title={t('reviewLayout.header.stackPanel')}
                data-testid="stack-chip"
                className="flex min-w-0 items-center gap-1 rounded-md px-1 py-0.5 font-mono text-[11px] text-muted transition-colors duration-150 hover:bg-border/60 hover:text-text"
              >
                <Icon icon={location ? icons.stack : icons.branch} size="xs" className="shrink-0" />
                <span className="truncate">{chipLabel}</span>
                <Icon icon={panelOpen ? icons.expanded : icons.collapsed} size="xs" className="shrink-0" />
              </button>
            </p>
          </>
        )}
        <StackOrphanFlag pr={pr} />
        <span className="flex-1" />
        {pr.reviewers.length > 0 && (
          <span
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap text-xs ${
              blocking ? 'text-warning' : 'text-muted'
            }`}
            title={approvalsText}
            data-testid="review-approvals"
          >
            <Icon icon={icons.approved} size="xs" />
            {showApprovalsText ? approvalsText : `${approved}/${pr.reviewers.length}`}
          </span>
        )}
        <SubmitReviewMenu pr={pr} compact={compactAction} />
      </div>
      {(panelOpen || editingBase) && (
        <div className="flex flex-col gap-2 px-3 pb-2.5" data-testid="stack-panel">
          <StackContext pr={pr} />
          <div className="flex min-w-0 flex-wrap items-center gap-3 text-xs text-muted">
            <span className="flex min-w-0 items-center gap-1 font-mono">
              <Icon icon={icons.branch} size="xs" className="shrink-0" />
              <span className="truncate" data-testid="pr-branches">
                {pr.headRef} → {pr.baseRef}
              </span>
            </span>
            {pr.state === 'open' && !editingBase && (
              <Button variant="link" size="xs" onClick={() => setEditingBase(true)}>
                {t('prDetail.header.changeTargetBranch')}
              </Button>
            )}
          </div>
          {editingBase && (
            <RetargetPanel
              key={pr.baseRef}
              repo={pr.repo}
              number={pr.number}
              currentBase={pr.baseRef}
              headRef={pr.headRef}
              mode={{ kind: 'manual' }}
              onClose={() => setEditingBase(false)}
              onRetargeted={() => setEditingBase(false)}
            />
          )}
        </div>
      )}
      <div className="px-3 pb-2 empty:hidden">
        <RetargetNote onlyFor={prKey(pr.repo, pr.number)} />
      </div>
    </header>
  )
}

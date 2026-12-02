import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Icon } from '../ui/Icon'
import { icons } from '../ui/icons'
import type {
  MergeBlocker,
  MergeOptions,
  MergeStrategy,
  PullRequestDetail,
} from '../../../../shared/types'
import { shortRef } from '../../../../shared/scm'
import { defaultMergeChoice, type MergeChoice, type MergeFailure } from '../../lib/merge'
import type { MergeBusy, MergeNoticeState } from '../../hooks/use-merge-control'
import { Avatar } from '../ui/Avatar'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Callout } from '../ui/Callout'
import { Checkbox, Radio } from '../ui/Checkbox'
import { Spinner } from '../ui/Spinner'

type Busy = MergeBusy
type Choice = MergeChoice
const defaultChoice = defaultMergeChoice

/** Blockers the reviewer can't wait out: shown as errors, the rest as warnings. */
const HARD_BLOCKERS: ReadonlySet<MergeBlocker> = new Set([
  'conflicts',
  'checks_failing',
  'no_permission',
  'not_open',
])

/**
 * What the review header says after a merge write went through: "Merged"
 * (and when the branch could not be deleted), or "Completing…" while Azure
 * DevOps finishes the merge on its own.
 */
export function MergeNotice({ notice }: { notice: MergeNoticeState }): React.JSX.Element {
  const { t } = useTranslation()
  if (notice.kind === 'completing') {
    return (
      <span role="status" className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
        <Spinner size="xs" />
        {t('prDetail.merge.completing')}
      </span>
    )
  }
  return (
    <span role="status" className="flex shrink-0 items-center gap-1.5 text-xs" data-testid="merge-notice">
      <Badge tone="merged">{t('prDetail.merge.merged')}</Badge>
      {notice.branchDeleteFailed && (
        <span className="text-warning">{t('prDetail.merge.branchNotDeleted')}</span>
      )}
    </span>
  )
}

/** "Auto-merge · Squash" / "Auto-complete": the auto-merge set on the PR, in the header. */
export function AutoMergeBadge({ pr }: { pr: PullRequestDetail }): React.JSX.Element | null {
  const { t } = useTranslation()
  if (!pr.autoComplete || pr.state !== 'open') return null
  const label = autoMergeOnLabel(t, pr.repo.provider === 'azure', pr.autoComplete.strategy)
  return (
    <span data-testid="auto-merge-badge" title={label} className="flex min-w-0 shrink items-center">
      <Badge tone="accent" icon={<Icon icon={icons.autoMerge} size="xs" />} className="max-w-full">
        <span className="truncate">{label}</span>
      </Badge>
    </span>
  )
}

function autoMergeOnLabel(
  t: TFunction,
  azure: boolean,
  strategy: MergeStrategy | null,
): string {
  const name = azure ? t('prDetail.merge.autoComplete') : t('prDetail.merge.autoMerge')
  return strategy ? `${name} · ${t(`prDetail.merge.strategy.${strategy}`)}` : name
}

interface MergePanelProps {
  pr: PullRequestDetail
  options: MergeOptions | null
  loading: boolean
  error: string | null
  busy: Busy
  failure: MergeFailure | null
  onRetry: () => void
  onMerge: (choice: Choice) => void
  onAutoOn: (choice: Choice) => void
  onAutoOff: () => void
}

/**
 * The Merge options of an open PR (mounted in the review header's "Submit
 * review" popover, under the review form): readiness or the blocker, the
 * auto-complete / auto-merge set now, the strategy, branch deletion and work
 * items, and the writes (merge now, set or cancel auto-merge). The state and
 * the writes live in `useMergeControl`; main re-checks the PR and asks with a
 * native dialog before every write.
 */
export function MergePanel({
  pr,
  options,
  loading,
  error,
  busy,
  failure,
  onRetry,
  onMerge,
  onAutoOn,
  onAutoOff,
}: MergePanelProps): React.JSX.Element {
  const { t } = useTranslation()
  const azure = pr.repo.provider === 'azure'
  const initial = options ? defaultChoice(options) : null
  const [strategy, setStrategy] = useState<MergeStrategy | null>(initial?.strategy ?? null)
  const [deleteBranch, setDeleteBranch] = useState(initial?.deleteSourceBranch ?? false)
  const [workItems, setWorkItems] = useState(initial?.transitionWorkItems ?? false)
  const groupName = useId()

  const heading = (
    <div className="flex min-w-0 flex-col gap-0.5">
      <p className="text-sm font-semibold text-text">
        {azure
          ? t('prDetail.merge.titleComplete', { number: pr.number })
          : t('prDetail.merge.title', { number: pr.number })}
      </p>
      <p className="break-all font-mono text-[11px] text-muted">
        {t('prDetail.merge.branches', {
          from: shortRef(pr.headRef),
          to: shortRef(pr.baseRef),
          sha: pr.headSha.slice(0, 7),
        })}
      </p>
    </div>
  )

  const failureCallout = failure && (
    <Callout tone="danger" role="alert" data-testid="merge-failure" data-reason={failure.reason}>
      <p className="font-medium">{t(`prDetail.merge.failures.${failure.reason}`)}</p>
      <p className="text-muted">{failure.detail}</p>
    </Callout>
  )

  if (!options) {
    return (
      <>
        {heading}
        {failureCallout}
        {error ? (
          <Callout
            tone="danger"
            role="alert"
            action={
              <Button size="xs" onClick={onRetry}>
                {t('prDetail.merge.retry')}
              </Button>
            }
          >
            {t('prDetail.merge.loadFailed', { error })}
          </Callout>
        ) : (
          <p className="flex items-center gap-2 text-xs text-muted" role="status">
            <Spinner size="xs" />
            {t('prDetail.merge.loading')}
          </p>
        )}
      </>
    )
  }

  const choice: Choice | null = strategy
    ? { strategy, deleteSourceBranch: deleteBranch, transitionWorkItems: workItems }
    : null
  const current = options.current
  const blocker = options.blocker

  const readiness =
    blocker !== null ? (
      <Callout
        tone={HARD_BLOCKERS.has(blocker) ? 'danger' : 'warning'}
        data-testid="merge-blocker"
        data-blocker={blocker}
      >
        {t(`prDetail.merge.blockers.${blocker === 'approvals_missing' && azure ? 'policies_missing' : blocker}`, {
          branch: shortRef(pr.baseRef),
        })}
      </Callout>
    ) : options.checksWarning ? (
      <Callout tone="warning" data-testid="merge-ready" data-warning={options.checksWarning}>
        {t(`prDetail.merge.checksWarning.${options.checksWarning}`)}
      </Callout>
    ) : (
      <p
        className="flex items-center gap-2 rounded-md bg-success/10 px-2.5 py-2 text-xs text-success"
        data-testid="merge-ready"
      >
        <Icon icon={icons.success} size="sm" className="shrink-0" />
        {azure ? t('prDetail.merge.readyAzure') : t('prDetail.merge.ready')}
      </p>
    )

  const autoName = azure ? t('prDetail.merge.autoComplete') : t('prDetail.merge.autoMerge')

  const currentState = current && (
    <section
      className="flex flex-col gap-2 rounded-md border border-accent/40 bg-accent/5 p-2.5 text-xs"
      data-testid="auto-merge-state"
    >
      <p className="flex items-center gap-2 font-semibold text-text">
        <Icon icon={icons.autoMerge} size="sm" className="text-accent" />
        {azure ? t('prDetail.merge.autoCompleteOn') : t('prDetail.merge.autoMergeOn')}
      </p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-muted">
        <dt>{t('prDetail.merge.setBy')}</dt>
        <dd className="flex min-w-0 items-center gap-1.5 text-text">
          <Avatar user={current.setBy} size={16} />
          <span className="truncate">{current.setBy.displayName ?? current.setBy.login}</span>
        </dd>
        {current.strategy && (
          <>
            <dt>{t('prDetail.merge.strategyLabel')}</dt>
            <dd className="text-text">{t(`prDetail.merge.strategy.${current.strategy}`)}</dd>
          </>
        )}
        {current.deleteSourceBranch !== undefined && (
          <>
            <dt>{t('prDetail.merge.sourceBranch')}</dt>
            <dd className="text-text">
              {current.deleteSourceBranch
                ? t('prDetail.merge.deletedAfter')
                : t('prDetail.merge.kept')}
            </dd>
          </>
        )}
        {current.transitionWorkItems !== undefined && (
          <>
            <dt>{t('prDetail.merge.workItemsLabel')}</dt>
            <dd className="text-text">
              {current.transitionWorkItems
                ? t('prDetail.merge.workItemsCompleted')
                : t('prDetail.merge.workItemsLeft')}
            </dd>
          </>
        )}
      </dl>
      <div className="flex justify-end">
        <Button
          size="xs"
          variant="danger"
          disabled={busy !== null}
          onClick={onAutoOff}
          icon={busy === 'autoOff' ? <Spinner size="xs" /> : undefined}
          data-testid="auto-merge-off"
        >
          {azure ? t('prDetail.merge.cancelAutoComplete') : t('prDetail.merge.disableAutoMerge')}
        </Button>
      </div>
    </section>
  )

  const notAllowedHint = azure
    ? t('prDetail.merge.notAllowedAzure')
    : t('prDetail.merge.notAllowedGithub')

  const strategies = (
    <fieldset className="flex flex-col gap-1.5" disabled={busy !== null}>
      <legend className="pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">
        {t('prDetail.merge.strategyLabel')}
      </legend>
      {options.strategies.map((item) => (
        <Radio
          key={item.strategy}
          name={groupName}
          value={item.strategy}
          checked={strategy === item.strategy}
          disabled={!item.allowed}
          onChange={() => setStrategy(item.strategy)}
          label={t(`prDetail.merge.strategy.${item.strategy}`)}
          hint={item.allowed ? undefined : notAllowedHint}
          data-strategy={item.strategy}
        />
      ))}
    </fieldset>
  )

  const sourceBranch = shortRef(pr.headRef)
  const extras = (options.deleteSourceBranch !== 'none' ||
    (options.workItems !== null && options.workItems > 0)) && (
    <div className="flex flex-col gap-1.5 border-t border-border pt-2.5">
      {options.deleteSourceBranch === 'option' && (
        <Checkbox
          checked={deleteBranch}
          disabled={busy !== null}
          onChange={(event) => setDeleteBranch(event.target.checked)}
          label={t('prDetail.merge.deleteBranch', { branch: sourceBranch })}
          data-testid="merge-delete-branch"
        />
      )}
      {options.deleteSourceBranch === 'repo' && (
        <Checkbox
          checked
          disabled
          readOnly
          label={t('prDetail.merge.deleteBranch', { branch: sourceBranch })}
          hint={t('prDetail.merge.repoDeletes')}
        />
      )}
      {options.workItems !== null && options.workItems > 0 && (
        <Checkbox
          checked={workItems}
          disabled={busy !== null}
          onChange={(event) => setWorkItems(event.target.checked)}
          label={t('prDetail.merge.completeWorkItems', { count: options.workItems })}
          data-testid="merge-work-items"
        />
      )}
    </div>
  )

  const autoUnavailable = options.autoMerge.available ? null : options.autoMerge.reason
  const autoReason =
    autoUnavailable === 'repo_disabled'
      ? t('prDetail.merge.autoUnavailable.repo_disabled')
      : autoUnavailable === 'nothing_to_wait_for'
        ? t('prDetail.merge.autoUnavailable.nothing_to_wait_for')
        : autoUnavailable === 'no_permission'
          ? t('prDetail.merge.autoUnavailable.no_permission')
          : null
  const autoKeepsBranch =
    !current &&
    options.autoMerge.available &&
    !options.deleteBranchWithAutoMerge &&
    options.deleteSourceBranch === 'option' &&
    deleteBranch

  const mergeLabel = azure ? t('prDetail.merge.completeNow') : t('prDetail.merge.mergeNow')

  return (
    <>
      {heading}
      {failureCallout}
      {readiness}
      {currentState}
      {strategies}
      {extras}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        {!current && autoUnavailable !== 'not_open' && (
          <Button
            variant="secondary"
            disabled={!options.autoMerge.available || !choice || busy !== null}
            title={autoReason ?? undefined}
            onClick={() => choice && onAutoOn(choice)}
            icon={busy === 'autoOn' ? <Spinner size="xs" /> : <Icon icon={icons.autoMerge} size="sm" />}
            data-testid="auto-merge-on"
          >
            {azure ? t('prDetail.merge.setAutoComplete') : t('prDetail.merge.enableAutoMerge')}
          </Button>
        )}
        <Button
          variant="primary"
          disabled={blocker !== null || !choice || busy !== null}
          onClick={() => choice && onMerge(choice)}
          icon={busy === 'merge' ? <Spinner size="xs" /> : <Icon icon={icons.merge} size="sm" />}
          data-testid="merge-now"
        >
          {mergeLabel}
        </Button>
      </div>
      {!current && autoReason && (
        <p className="text-[11px] text-muted" data-testid="auto-merge-unavailable">
          {autoReason}
        </p>
      )}
      {autoKeepsBranch && (
        <p className="text-[11px] text-muted">{t('prDetail.merge.autoKeepsBranch', { name: autoName })}</p>
      )}
      {loading && (
        <p className="sr-only" role="status">
          {t('prDetail.merge.loading')}
        </p>
      )}
      <p className="text-[11px] text-muted">{t('prDetail.merge.confirmNote')}</p>
    </>
  )
}

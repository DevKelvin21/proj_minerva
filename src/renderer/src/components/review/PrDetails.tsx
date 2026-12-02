import { useTranslation } from 'react-i18next'
import type { PrCheck, PrMergeStatus } from '../../../../shared/types'
import { useReviewData } from '../../hooks/use-review-data'
import { labelStyle } from '../../lib/label-colors'
import {
  REVIEWER_VOTE_TONE,
  reviewerVoteLabel,
  SCM_PROVIDER_LABEL,
  type ScmTone,
} from '../../lib/scm-labels'
import { useAppStore } from '../../stores/app-store'
import { Avatar } from '../ui/Avatar'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { icons } from '../ui/icons'

/** `clean` gets no badge: only what needs the reviewer's attention is flagged. */
const MERGE_STATUS_TONE: Record<Exclude<PrMergeStatus, 'clean'>, ScmTone> = {
  conflicts: 'danger',
  failed: 'danger',
  blocked: 'warning',
  checking: 'neutral',
}

function CheckIcon({ status }: { status: PrCheck['status'] }): React.JSX.Element {
  if (status === 'success') return <Icon icon={icons.success} size="xs" className="shrink-0 text-success" />
  if (status === 'failure') return <Icon icon={icons.error} size="xs" className="shrink-0 text-danger" />
  if (status === 'pending') return <Icon icon={icons.pending} size="xs" className="shrink-0 text-warning" />
  return <Icon icon={icons.skipped} size="xs" className="shrink-0 text-muted" />
}

/** One labelled row of the Details card. */
function Row({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <>
      <dt className="pt-0.5 text-[11px] font-semibold tracking-wide text-muted uppercase">{label}</dt>
      <dd className="min-w-0 text-xs text-text">{children}</dd>
    </>
  )
}

/**
 * Everything about the PR that is not the review itself (what the old PR
 * bar and its Details popover showed): author, branches, commits, the link
 * to the provider, the merge state the provider computed, each reviewer's
 * vote (required first), checks / branch policies, work items, labels, and
 * a link to the description in the Conversation. The stack map and the
 * "Change target branch…" form open from the header's stack chip.
 */
export function PrDetails(): React.JSX.Element {
  const { t } = useTranslation()
  const { pr } = useReviewData()
  const setReviewView = useAppStore((s) => s.setReviewView)
  const azure = pr.repo.provider === 'azure'
  const sortedReviewers = [...pr.reviewers].sort((a, b) => Number(b.isRequired) - Number(a.isRequired))
  const mergeStatus = pr.mergeStatus && pr.mergeStatus !== 'clean' ? pr.mergeStatus : null
  const checksLabel = azure ? t('prDetail.header.branchPolicies') : t('prDetail.header.checks')

  return (
    <dl className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-x-3 gap-y-2" data-testid="pr-details">
      <Row label={t('reviewLayout.details.author')}>
        <span className="flex items-center gap-1.5">
          <Avatar user={pr.author} size={18} />
          {pr.author.displayName ?? pr.author.login}
        </span>
      </Row>
      <Row label={t('reviewLayout.details.branches')}>
        <span className="flex min-w-0 items-center gap-1 font-mono">
          <Icon icon={icons.branch} size="xs" className="shrink-0 text-muted" />
          <span className="break-all">
            {pr.headRef} → {pr.baseRef}
          </span>
        </span>
      </Row>
      <Row label={t('reviewLayout.details.commits')}>
        {t('prDetail.header.commitCount', { count: pr.commits })}
        {pr.headSha && <span className="font-mono text-muted"> · {pr.headSha.slice(0, 7)}</span>}
      </Row>
      <Row label={t('reviewLayout.details.links')}>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <a
            href={pr.webUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 text-muted underline decoration-dotted transition-colors hover:text-text"
          >
            <Icon icon={icons.openExternal} size="xs" />
            {t('prDetail.header.openIn', { provider: SCM_PROVIDER_LABEL[pr.repo.provider] })}
          </a>
          <Button variant="link" size="xs" onClick={() => setReviewView('conversation')}>
            {t('reviewLayout.details.readDescription')}
          </Button>
        </span>
      </Row>
      {(mergeStatus !== null || pr.autoComplete) && (
        <Row label={t('reviewLayout.details.mergeState')}>
          <span className="flex flex-wrap items-center gap-1.5">
            {mergeStatus !== null && (
              <span data-merge-status={mergeStatus}>
                <Badge tone={MERGE_STATUS_TONE[mergeStatus]}>
                  {t(`prDetail.header.mergeStatus.${mergeStatus}`)}
                </Badge>
              </span>
            )}
            {pr.autoComplete && (
              <span
                data-auto-complete
                title={azure ? t('prDetail.header.autoCompleteTitle') : t('prDetail.header.autoMergeTitle')}
              >
                <Badge tone="accent">
                  {t(azure ? 'prDetail.header.autoComplete' : 'prDetail.header.autoMergeSetBy', {
                    name: pr.autoComplete.setBy.displayName ?? pr.autoComplete.setBy.login,
                  })}
                </Badge>
              </span>
            )}
          </span>
        </Row>
      )}
      {pr.reviewers.length > 0 && (
        <Row label={t('prDetail.header.reviewers')}>
          <ul aria-label={t('prDetail.header.reviewers')} className="flex flex-wrap gap-1.5">
            {sortedReviewers.map((reviewer) => (
              <li key={reviewer.user.login} data-vote={reviewer.vote} data-required={reviewer.isRequired}>
                <Badge tone={REVIEWER_VOTE_TONE[reviewer.vote]}>
                  <Avatar user={reviewer.user} size={14} />
                  <span>{reviewer.user.displayName ?? reviewer.user.login}</span>
                  <span className="font-normal opacity-80">
                    · {reviewerVoteLabel(reviewer.vote, t, pr.repo.provider)}
                  </span>
                  {reviewer.isRequired && (
                    <span className="font-normal opacity-80">· {t('prDetail.header.required')}</span>
                  )}
                </Badge>
              </li>
            ))}
          </ul>
        </Row>
      )}
      {(pr.checks?.length ?? 0) > 0 && (
        <Row label={checksLabel}>
          <ul aria-label={checksLabel} className="flex min-w-0 flex-col gap-1">
            {pr.checks?.map((check, index) => (
              <li
                key={check.kind + ':' + check.name + ':' + index}
                data-check-status={check.status}
                className="flex min-w-0 items-center gap-1.5"
                title={t(`prDetail.header.checkStatus.${check.status}`)}
              >
                <CheckIcon status={check.status} />
                <span className="truncate">{check.name}</span>
                {check.kind === 'policy' && !check.isBlocking && (
                  <span className="text-muted">· {t('prDetail.header.optional')}</span>
                )}
              </li>
            ))}
          </ul>
        </Row>
      )}
      {(pr.workItems?.length ?? 0) > 0 && (
        <Row label={t('prDetail.header.workItems')}>
          <ul aria-label={t('prDetail.header.workItems')} className="flex min-w-0 flex-col gap-1">
            {pr.workItems?.map((item) => (
              <li key={item.id} className="min-w-0 truncate">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="underline decoration-dotted transition-colors hover:text-text"
                >
                  {(item.type ? item.type + ' ' : '') + '#' + item.id}
                </a>{' '}
                {item.title}
                {item.state ? ' · ' + item.state : ''}
              </li>
            ))}
          </ul>
        </Row>
      )}
      {pr.labels.length > 0 && (
        <Row label={azure ? t('prDetail.header.tags') : t('prDetail.header.labels')}>
          <div
            role="list"
            aria-label={azure ? t('prDetail.header.tags') : t('prDetail.header.labels')}
            className="flex flex-wrap gap-1.5"
          >
            {pr.labels.map((label) => {
              const style = labelStyle(label.color)
              return (
                <span
                  key={label.name}
                  role="listitem"
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${style ? '' : 'bg-muted/15 text-muted'}`}
                  style={style ?? undefined}
                >
                  {label.name}
                </span>
              )
            })}
          </div>
        </Row>
      )}
    </dl>
  )
}

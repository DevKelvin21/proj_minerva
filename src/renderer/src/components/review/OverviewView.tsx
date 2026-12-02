import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { isThreadOpen, prKey, shortRef } from '../../../../shared/scm'
import { useLayoutTier } from '../../hooks/use-layout-tier'
import { useMergeOptions } from '../../hooks/use-merge-options'
import { useReviewAnalysis } from '../../hooks/use-review-analysis'
import { useReviewData } from '../../hooks/use-review-data'
import { reviewPointsOf, summaryWithoutReviewList, type ReviewPointView } from '../../../../shared/review-points'
import { leadParagraph } from '../../lib/markdown-parts'
import { layerVerdictKey, resolveLayerFiles, type FlatLayer } from '../../lib/walkthrough'
import { useAppStore } from '../../stores/app-store'
import type { AnySection } from '../didactic/section-meta'
import { AnalysisGate } from '../didactic/DidacticAnalysisArea'
import { Badge } from '../ui/Badge'
import { Callout } from '../ui/Callout'
import { DiffStat } from '../ui/DiffStat'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { icons, type IconGlyph } from '../ui/icons'
import { Markdown } from '../ui/Markdown'
import { Spinner } from '../ui/Spinner'
import { Button } from '../ui/Button'
import { PrDetails } from './PrDetails'

/**
 * The review's landing view: the PR at a glance. The analysis' state (when
 * it was written and by which model, Re-analyze, the pop-out window), the
 * PR's title with the summary's first lines, three stat cards (layers, files
 * changed, review points), then collapsible cards: Summary, Review points,
 * Before merge and Details (everything the old PR bar and its Details
 * popover showed). Without an analysis the analysis cards give way to its
 * states (placeholder with "Analyze PR", skeleton, error), never silently.
 */
export function OverviewView(): React.JSX.Element {
  const { t } = useTranslation()
  const tier = useLayoutTier()
  const analysis = useReviewAnalysis()
  const { pr } = useReviewData()

  const summary = useMemo(
    () => analysis.sections.find((section) => section.kind === 'summary')?.markdown ?? '',
    [analysis.sections],
  )
  const points = useMemo(() => reviewPointsOf(analysis.sections), [analysis.sections])
  // The points get their own card: the summary's "What to review" list would say them twice.
  const rest = useMemo(() => summaryWithoutReviewList(summary), [summary])
  const lede = useMemo(() => leadParagraph(rest), [rest])

  const popOut = (
    <IconButton
      size="sm"
      icon={<Icon icon={icons.openExternal} size="sm" />}
      label={t('didactic.panel.openInWindow')}
      onClick={() =>
        void window.minerva.window.openDidactic({ repo: pr.repo, number: pr.number, title: pr.title })
      }
      data-testid="open-didactic-window"
    />
  )

  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-testid="overview-view">
      <div
        className={`mx-auto flex w-full max-w-[960px] flex-col gap-3 ${tier.w === 'sm' ? 'p-3' : 'p-5'}`}
      >
        <AnalysisGate
          result={analysis}
          currentHeadSha={pr.headSha || undefined}
          actions={popOut}
          header={
            <>
              <div className="flex min-w-0 flex-col gap-1">
                <h2 className="text-lg leading-snug font-semibold text-text" data-testid="overview-title">
                  {pr.title}
                </h2>
                {lede && (
                  <div className="text-sm text-muted" data-testid="overview-lede">
                    <Markdown content={lede} images={false} />
                  </div>
                )}
              </div>
              <StatCards points={points} hasAnalysis={analysis.sections.length > 0} />
            </>
          }
        >
          {(sections, streaming) => (
            <AnalysisCards sections={sections} streaming={streaming} summaryRest={rest} points={points} />
          )}
        </AnalysisGate>
        <BeforeMergeCard />
        <CollapsibleCard
          icon={icons.info}
          title={t('reviewLayout.overview.details')}
          testId="overview-details"
          defaultOpen={false}
        >
          <PrDetails />
        </CollapsibleCard>
      </div>
    </div>
  )
}

function AnalysisCards({
  sections,
  streaming,
  summaryRest,
  points,
}: {
  sections: readonly AnySection[]
  streaming: boolean
  summaryRest: string
  points: readonly ReviewPointView[]
}): React.JSX.Element {
  const { t } = useTranslation()
  const hasSummary = sections.some((section) => section.kind === 'summary')
  return (
    <>
      <CollapsibleCard icon={icons.summary} title={t('didactic.sections.summary')} testId="overview-summary">
        {hasSummary && summaryRest.trim() ? (
          <Markdown content={summaryRest} images={false} />
        ) : streaming ? (
          <p className="flex items-center gap-2 text-xs text-muted" role="status">
            <Spinner size="xs" />
            {t('reviewLayout.overview.summaryArriving')}
          </p>
        ) : (
          <p className="text-sm text-muted">{t('reviewLayout.overview.noSummary')}</p>
        )}
      </CollapsibleCard>
      <ReviewPointsCard points={points} />
    </>
  )
}

/** The three numbers of the Overview: layers, files changed, review points. */
function StatCards({
  points,
  hasAnalysis,
}: {
  points: readonly ReviewPointView[]
  hasAnalysis: boolean
}): React.JSX.Element {
  const { t } = useTranslation()
  const { pr, files, filesLoading } = useReviewData()
  const { flatLayers, walkthrough } = useReviewAnalysis()
  const verdicts = useAppStore((s) => s.layerVerdicts[prKey(pr.repo, pr.number)])
  const openLayer = useAppStore((s) => s.openLayer)

  const additions = pr.additions ?? files.reduce((sum, file) => sum + file.additions, 0)
  const deletions = pr.deletions ?? files.reduce((sum, file) => sum + file.deletions, 0)
  const fileCount = pr.changedFiles ?? (filesLoading ? null : files.length)
  const changed = additions + deletions
  const cohorts = walkthrough.cohorts ?? []
  const checks = points.filter((point) => point.kind === 'check').length
  const notes = points.filter((point) => point.kind === 'note').length
  const kinds = checks + notes > 0

  const openFirstLayer = (entry: FlatLayer): void =>
    openLayer(entry.ref, resolveLayerFiles(entry.layer, files).known[0]?.path ?? null)

  return (
    <div className="@container" data-testid="overview-stats">
      <div className="grid grid-cols-1 gap-3 @lg:grid-cols-3">
      <StatCard icon={icons.walkthrough} label={t('reviewLayout.overview.layers')} testId="stat-layers">
        {flatLayers.length > 0 ? (
          <>
            <StatNumber value={flatLayers.length} />
            <div className="flex h-1.5 w-full gap-0.5" aria-hidden>
              {flatLayers.map((entry) => {
                const verdict = verdicts?.[layerVerdictKey(entry.ref)]
                return (
                  <button
                    key={layerVerdictKey(entry.ref)}
                    type="button"
                    tabIndex={-1}
                    onClick={() => openFirstLayer(entry)}
                    className={`h-full min-w-1 flex-1 rounded-full ${
                      verdict === 'good'
                        ? 'bg-success'
                        : verdict === 'changes'
                          ? 'bg-danger'
                          : verdict === 'question'
                            ? 'bg-warning'
                            : 'bg-accent/40'
                    }`}
                  />
                )
              })}
            </div>
            <p className="line-clamp-2 text-[11px] text-muted">
              {cohorts.map((cohort) => cohort.title || t('prDetail.layers.defaultCohort')).join(' · ')}
            </p>
          </>
        ) : (
          <StatEmpty text={hasAnalysis ? t('reviewLayout.overview.noLayers') : t('reviewLayout.overview.notAnalyzed')} />
        )}
      </StatCard>
      <StatCard icon={icons.changedFiles} label={t('reviewLayout.overview.filesChanged')} testId="stat-files">
        {fileCount !== null ? (
          <>
            <StatNumber value={fileCount} />
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-border" aria-hidden>
              {changed > 0 && (
                <>
                  <span className="h-full bg-success" style={{ width: `${(additions / changed) * 100}%` }} />
                  <span className="h-full bg-danger" style={{ width: `${(deletions / changed) * 100}%` }} />
                </>
              )}
            </div>
            <DiffStat additions={additions} deletions={deletions} size="sm" />
          </>
        ) : (
          <Spinner size="xs" />
        )}
      </StatCard>
      <StatCard icon={icons.reviewPoints} label={t('reviewLayout.overview.reviewPoints')} testId="stat-points">
        {hasAnalysis ? (
          <>
            <StatNumber value={points.length} />
            <p className="text-[11px] text-muted">
              {kinds
                ? t('reviewLayout.overview.pointKinds', { checks, count: notes })
                : points.length > 0
                  ? t('reviewLayout.overview.pointsFromSummary')
                  : t('reviewLayout.overview.noPoints')}
            </p>
          </>
        ) : (
          <StatEmpty text={t('reviewLayout.overview.notAnalyzed')} />
        )}
      </StatCard>
      </div>
    </div>
  )
}

function StatCard({
  icon,
  label,
  testId,
  children,
}: {
  icon: IconGlyph
  label: string
  testId: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <section
      className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-panel p-3"
      data-testid={testId}
      aria-label={label}
    >
      <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
        <Icon icon={icon} size="xs" />
        {label}
      </p>
      {children}
    </section>
  )
}

function StatNumber({ value }: { value: number }): React.JSX.Element {
  return <p className="text-2xl leading-none font-semibold text-text tabular-nums">{value}</p>
}

function StatEmpty({ text }: { text: string }): React.JSX.Element {
  return <p className="text-xs text-muted">{text}</p>
}

/**
 * A titled card that folds: its header is a disclosure button. Open by
 * default unless `defaultOpen` says otherwise; the choice lasts while the
 * Overview is on screen.
 */
function CollapsibleCard({
  icon,
  title,
  testId,
  defaultOpen = true,
  trailing,
  children,
}: {
  icon: IconGlyph
  title: string
  testId: string
  defaultOpen?: boolean
  trailing?: ReactNode
  children: ReactNode
}): React.JSX.Element {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="flex min-w-0 flex-col rounded-lg border border-border bg-panel" data-testid={testId}>
      <h3 className="flex min-w-0 items-center">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="flex min-h-9 min-w-0 flex-1 items-center gap-2 px-3 py-1.5 text-left text-sm font-semibold text-text"
        >
          <Icon icon={open ? icons.expanded : icons.collapsed} size="sm" className="shrink-0 text-muted" />
          <Icon icon={icon} size="sm" className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {trailing}
        </button>
      </h3>
      {open && <div className="flex min-w-0 flex-col gap-2 border-t border-border px-3 py-2.5">{children}</div>}
    </section>
  )
}

/**
 * The review points (`reviewPointsOf`: the summary's structured points, or
 * the "What to review" bullets of an older one): one row each with its Check
 * / Note pill (none for a kind-less bullet), the sentence (inline Markdown)
 * and its anchors. A row opens the layer it names (the 1-based number in
 * walkthrough order) or else its file at that line, when the PR has it.
 */
function ReviewPointsCard({ points }: { points: readonly ReviewPointView[] }): React.JSX.Element {
  const { t } = useTranslation()
  const { files } = useReviewData()
  const { flatLayers } = useReviewAnalysis()
  const openLayer = useAppStore((s) => s.openLayer)
  const jumpToLine = useAppStore((s) => s.jumpToLine)
  const openFile = useAppStore((s) => s.openFile)

  function layerOf(point: ReviewPointView): FlatLayer | null {
    return point.layer === undefined ? null : (flatLayers[point.layer - 1] ?? null)
  }

  function target(point: ReviewPointView): (() => void) | null {
    const entry = layerOf(point)
    const path = point.path
    const known = path !== undefined && files.some((file) => file.path === path)
    if (entry) {
      const filePath = known ? path : (resolveLayerFiles(entry.layer, files).known[0]?.path ?? null)
      return () => openLayer(entry.ref, filePath ?? null)
    }
    if (known) {
      const line = point.line
      return line !== undefined ? () => jumpToLine(path, 'RIGHT', line) : () => openFile(path)
    }
    return null
  }

  return (
    <CollapsibleCard
      icon={icons.reviewPoints}
      title={t('reviewLayout.overview.reviewPoints')}
      testId="overview-review-points"
      trailing={<span className="text-xs font-normal text-muted tabular-nums">{points.length}</span>}
    >
      {points.length === 0 ? (
        <p className="text-sm text-muted">{t('reviewLayout.overview.noPoints')}</p>
      ) : (
        <ol className="flex flex-col gap-1">
          {points.map((point, index) => {
            const open = target(point)
            const entry = layerOf(point)
            const where = point.path !== undefined ? point.path + (point.line !== undefined ? ':' + point.line : '') : null
            const body = (
              <>
                <span className="mt-0.5 w-4 shrink-0 text-right text-xs text-muted tabular-nums">{index + 1}</span>
                {point.kind && (
                  <Badge
                    size="sm"
                    tone={point.kind === 'check' ? 'neutral' : 'outline'}
                    icon={<Icon icon={point.kind === 'check' ? icons.review : icons.suggestion} size="xs" />}
                    className="mt-0.5"
                    data-testid="review-point-kind"
                  >
                    {t(`didactic.reviewPoints.${point.kind}`)}
                  </Badge>
                )}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="min-w-0 text-sm text-text">
                    <Markdown content={point.text} images={false} />
                  </span>
                  {(entry || point.layer !== undefined || where) && (
                    <span className="flex min-w-0 flex-wrap gap-x-2 text-[11px] text-muted">
                      {point.layer !== undefined && (
                        <span className="min-w-0 truncate" data-testid="review-point-layer">
                          {entry
                            ? t('reviewLayout.overview.pointLayer', { index: point.layer, title: entry.layer.title })
                            : t('didactic.reviewPoints.layer', { layer: point.layer })}
                        </span>
                      )}
                      {where && <span className="min-w-0 truncate font-mono">{where}</span>}
                    </span>
                  )}
                </span>
                {open && <Icon icon={icons.next} size="sm" className="mt-0.5 shrink-0 text-muted" />}
              </>
            )
            return (
              <li key={index} data-testid="review-point" data-kind={point.kind ?? 'unknown'}>
                {open ? (
                  <button
                    type="button"
                    onClick={open}
                    className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left hover:bg-border/40"
                  >
                    {body}
                  </button>
                ) : (
                  <div className="flex items-start gap-2 px-1.5 py-1">{body}</div>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </CollapsibleCard>
  )
}

/**
 * What still stands between the PR and its merge, as the provider computes
 * it (`scm:getMergeOptions`: the blocker, optional checks still running)
 * plus the open threads. Merging itself lives in "Submit review".
 */
function BeforeMergeCard(): React.JSX.Element {
  const { t } = useTranslation()
  const { pr, threads } = useReviewData()
  const setReviewView = useAppStore((s) => s.setReviewView)
  const isOpen = pr.state === 'open'
  const { options, loading, error, reload } = useMergeOptions(pr.repo, pr.number, pr.headSha, isOpen)
  const azure = pr.repo.provider === 'azure'
  const openThreads = threads.filter((thread) => isThreadOpen(thread.status)).length

  let readiness: ReactNode
  if (!isOpen) {
    readiness = (
      <p className="text-sm text-muted">
        {pr.state === 'merged' ? t('reviewLayout.overview.alreadyMerged') : t('reviewLayout.overview.alreadyClosed')}
      </p>
    )
  } else if (error) {
    readiness = (
      <Callout
        tone="danger"
        action={
          <Button size="xs" onClick={reload}>
            {t('prDetail.merge.retry')}
          </Button>
        }
      >
        {t('prDetail.merge.loadFailed', { error })}
      </Callout>
    )
  } else if (!options) {
    readiness = (
      <p className="flex items-center gap-2 text-xs text-muted" role="status">
        <Spinner size="xs" />
        {loading ? t('prDetail.merge.loading') : null}
      </p>
    )
  } else if (options.blocker) {
    readiness = (
      <p className="flex items-start gap-2 text-sm text-text" data-testid="before-merge-blocker" data-blocker={options.blocker}>
        <Icon icon={icons.warning} size="sm" className="mt-0.5 shrink-0 text-warning" />
        {t(
          `prDetail.merge.blockers.${options.blocker === 'approvals_missing' && azure ? 'policies_missing' : options.blocker}`,
          { branch: shortRef(pr.baseRef) },
        )}
      </p>
    )
  } else {
    readiness = (
      <p className="flex items-start gap-2 text-sm text-success" data-testid="before-merge-ready">
        <Icon icon={icons.success} size="sm" className="mt-0.5 shrink-0" />
        {options.checksWarning
          ? t(`prDetail.merge.checksWarning.${options.checksWarning}`)
          : azure
            ? t('prDetail.merge.readyAzure')
            : t('prDetail.merge.ready')}
      </p>
    )
  }

  return (
    <CollapsibleCard icon={icons.merge} title={t('reviewLayout.overview.beforeMerge')} testId="overview-before-merge">
      {readiness}
      <button
        type="button"
        onClick={() => setReviewView('conversation')}
        className="flex items-center gap-2 self-start rounded-md text-sm text-muted hover:text-text"
        data-testid="before-merge-threads"
      >
        <Icon icon={icons.threads} size="sm" className={openThreads > 0 ? 'text-warning' : ''} />
        {t('reviewLayout.overview.openThreads', { count: openThreads })}
      </button>
    </CollapsibleCard>
  )
}

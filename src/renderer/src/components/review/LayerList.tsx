import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { isThreadOpen, prKey } from '../../../../shared/scm'
import { useReviewAnalysis } from '../../hooks/use-review-analysis'
import { useReviewData } from '../../hooks/use-review-data'
import { analysisPhase, type AnalysisPhase } from '../../lib/analysis-status'
import { availableSectionViews } from '../../lib/review-nav'
import { isAnalysisStale } from '../../lib/staleness'
import {
  layerThreadCount,
  layerVerdictKey,
  resolveLayerFiles,
  sameLayerRef,
  unassignedFiles,
  type FlatLayer,
} from '../../lib/walkthrough'
import { useAppStore, type LayerVerdict, type ReviewView } from '../../stores/app-store'
import { Badge, type BadgeTone } from '../ui/Badge'
import { Button } from '../ui/Button'
import { FileRow } from '../ui/FileRow'
import { Icon } from '../ui/Icon'
import { icons, type IconGlyph } from '../ui/icons'
import { InlineError } from '../ui/InlineError'
import { Skeleton } from '../ui/Skeleton'
import { Spinner } from '../ui/Spinner'
import { FileStatusIcon } from '../pr-detail/FileStatusIcon'
import { moveFocusInList } from './nav-keys'
import { VERDICT_MARK } from './verdicts'

const PHASE_TONE: Record<AnalysisPhase, BadgeTone> = {
  checking: 'neutral',
  idle: 'neutral',
  analyzing: 'accent',
  ready: 'success',
  outdated: 'warning',
  failed: 'danger',
}

const SECTION_ICON: Record<string, IconGlyph> = {
  architecture: icons.architecture,
  endpoints: icons.endpoint,
  schema: icons.schema,
  setup: icons.setup,
  cloud: icons.cloud,
}

/**
 * The navigator's Layers mode: the story of the PR (Overview with the
 * analysis' state, each analysis section the analysis has, the Conversation
 * with its open threads), a divider, then the walkthrough's layers grouped by
 * cohort in reading order (number, title, files touched, the reviewer's
 * verdict), the files no layer covers, and "N of M layers judged". Without an
 * analysis the layers' place offers to run one; while it runs, it says so.
 */
export function LayerList(): React.JSX.Element {
  const { t } = useTranslation()
  const analysis = useReviewAnalysis()
  const { pr, threads } = useReviewData()
  const reviewView = useAppStore((s) => s.reviewView)
  const setReviewView = useAppStore((s) => s.setReviewView)
  const verdicts = useAppStore((s) => s.layerVerdicts[prKey(pr.repo, pr.number)])

  const sectionViews = useMemo(
    () => availableSectionViews(analysis.sections.map((section) => section.kind)),
    [analysis.sections],
  )
  const openThreads = threads.filter((thread) => isThreadOpen(thread.status)).length
  const phase = analysisPhase({
    error: analysis.error,
    hasResult: analysis.analysis !== null,
    stale: isAnalysisStale(analysis.analysis, pr.headSha),
    running: analysis.loading || analysis.streaming,
    checkingCache: analysis.checkingCache,
  })
  const flat = analysis.flatLayers
  const judged = flat.filter((entry) => verdicts?.[layerVerdictKey(entry.ref)]).length

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto py-1" onKeyDown={moveFocusInList} data-testid="layer-list">
        <ul aria-label={t('reviewLayout.nav.storyLabel')}>
          <NavEntry
            view="overview"
            current={reviewView === 'overview'}
            icon={icons.overview}
            label={t('reviewLayout.nav.overview')}
            onSelect={() => setReviewView('overview')}
            trailing={
              <Badge size="sm" tone={PHASE_TONE[phase]} data-testid="overview-status">
                {t(`reviewLayout.nav.phase.${phase}`)}
              </Badge>
            }
          />
          {sectionViews.map(({ view, count }) => (
            <NavEntry
              key={view}
              view={view}
              current={reviewView === view}
              icon={SECTION_ICON[view]}
              label={t(`reviewLayout.nav.sections.${view}`)}
              onSelect={() => setReviewView(view)}
              trailing={
                view === 'endpoints' ? (
                  <span className="text-[11px] text-muted tabular-nums">{count}</span>
                ) : null
              }
            />
          ))}
          <NavEntry
            view="conversation"
            current={reviewView === 'conversation'}
            icon={icons.threads}
            label={t('reviewLayout.nav.conversation')}
            onSelect={() => setReviewView('conversation')}
            trailing={
              openThreads > 0 ? (
                <span
                  className="text-[11px] text-muted tabular-nums"
                  title={t('reviewLayout.nav.openThreads', { count: openThreads })}
                >
                  {openThreads}
                </span>
              ) : null
            }
          />
        </ul>
        <div aria-hidden className="mx-3 my-1.5 h-px bg-border" />
        <Layers flat={flat} verdicts={verdicts} />
      </div>
      {flat.length > 0 && (
        <p
          className="shrink-0 border-t border-border px-3 py-1.5 text-[11px] text-muted"
          data-testid="layers-judged"
        >
          {t('prDetail.focus.judged', { count: judged, total: flat.length })}
        </p>
      )}
    </>
  )
}

function NavEntry({
  view,
  current,
  icon,
  label,
  trailing,
  onSelect,
}: {
  view: ReviewView
  current: boolean
  icon: IconGlyph
  label: string
  trailing?: ReactNode
  onSelect: () => void
}): React.JSX.Element {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={current ? 'page' : undefined}
        data-testid="nav-item"
        data-view={view}
        className={`flex w-full min-w-0 items-center gap-2 px-3 py-1.5 text-left text-sm transition-colors duration-100 ${
          current ? 'bg-accent/15 text-text' : 'text-muted hover:bg-border/40 hover:text-text'
        }`}
      >
        <Icon icon={icon} size="sm" className={`shrink-0 ${current ? 'text-accent' : ''}`} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {trailing}
      </button>
    </li>
  )
}

function Layers({
  flat,
  verdicts,
}: {
  flat: FlatLayer[]
  verdicts: Record<string, LayerVerdict> | undefined
}): React.JSX.Element {
  const { t } = useTranslation()
  const { walkthrough } = useReviewAnalysis()
  const { threads, files } = useReviewData()
  const reviewView = useAppStore((s) => s.reviewView)
  const activeLayer = useAppStore((s) => s.activeLayer)
  const selectedFilePath = useAppStore((s) => s.selectedFilePath)
  const openLayer = useAppStore((s) => s.openLayer)
  const openFile = useAppStore((s) => s.openFile)
  const { status, error, cohorts } = walkthrough

  if (status === 'error') {
    return (
      <InlineError
        className="px-3 py-2"
        data-testid="layers-error"
        message={t('prDetail.layers.failed', { error: error ?? '' })}
        onRetry={walkthrough.analyze}
      />
    )
  }

  if (status === 'checking' || status === 'analyzing') {
    return (
      <div className="flex flex-col gap-2 px-3 py-2" data-testid="layers-loading">
        <p className="flex items-center gap-2 text-xs text-muted" role="status">
          <Spinner size="sm" />
          {status === 'checking' ? t('prDetail.layers.checking') : t('prDetail.layers.analyzing')}
        </p>
        <Skeleton className="h-9" />
        <Skeleton className="h-9" />
      </div>
    )
  }

  if (status === 'idle' || status === 'missing' || !cohorts) {
    const missing = status === 'missing'
    return (
      <div className="flex flex-col gap-2 px-3 py-2" data-testid="layers-placeholder">
        <p className="flex items-center gap-1.5 text-sm font-medium text-text">
          <Icon icon={icons.ai} size="sm" className="text-muted" />
          {missing ? t('prDetail.layers.missingTitle') : t('prDetail.layers.placeholderTitle')}
        </p>
        <p className="text-xs text-muted">
          {missing ? t('prDetail.layers.missingHint') : t('prDetail.layers.placeholderHint')}
        </p>
        <Button variant="primary" onClick={walkthrough.analyze} className="self-start">
          {missing ? t('prDetail.layers.reanalyze') : t('prDetail.layers.analyze')}
        </Button>
      </div>
    )
  }

  const leftovers = unassignedFiles(cohorts, files)
  const onLayer = reviewView === 'layer'

  return (
    <div aria-label={t('prDetail.layers.title')} data-testid="layer-navigator">
      {status === 'streaming' && (
        <p className="flex items-center gap-1.5 px-3 py-1 text-[11px] text-muted" role="status">
          <Spinner size="xs" />
          {t('prDetail.layers.streaming')}
        </p>
      )}
      {cohorts.map((cohort, c) => (
        <section key={c} className="mb-1">
          <h3 className="truncate px-3 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">
            {cohort.title || t('prDetail.layers.defaultCohort')}
          </h3>
          <ol>
            {cohort.layers.map((layer, l) => {
              const ref = { cohort: c, layer: l }
              const entry = flat.find((f) => sameLayerRef(f.ref, ref))
              const verdict = verdicts?.[layerVerdictKey(ref)]
              const active = onLayer && sameLayerRef(activeLayer, ref)
              const known = resolveLayerFiles(layer, files).known
              const comments = layerThreadCount(layer, threads)
              const mark = verdict ? VERDICT_MARK[verdict] : null
              return (
                <li key={l}>
                  <button
                    type="button"
                    onClick={() => openLayer(ref, known[0]?.path ?? null)}
                    aria-current={active ? 'step' : undefined}
                    data-testid="layer-item"
                    data-verdict={verdict}
                    className={`flex w-full items-start gap-2 px-3 py-1.5 text-left transition-colors duration-100 ${
                      active ? 'bg-accent/15' : 'hover:bg-border/40'
                    }`}
                  >
                    <span
                      className={`mt-px w-4 shrink-0 text-right text-xs tabular-nums ${
                        active ? 'text-accent' : 'text-muted'
                      }`}
                    >
                      {(entry?.index ?? 0) + 1}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="line-clamp-2 text-sm leading-snug font-semibold text-text">
                        {layer.title}
                      </span>
                      <span className="flex items-center gap-2 text-[11px] text-muted">
                        <span className="rounded bg-border/50 px-1.5">
                          {t('reviewLayout.nav.filesTouched', { count: known.length })}
                        </span>
                        {comments > 0 && (
                          <span className="flex items-center gap-0.5">
                            <Icon icon={icons.comment} size="xs" />
                            {comments}
                          </span>
                        )}
                        {layer.diagram && <Icon icon={icons.diagram} size="xs" />}
                      </span>
                    </span>
                    {mark && verdict && (
                      <span title={t(`prDetail.layers.verdict.${verdict}`)} className="mt-px shrink-0">
                        <Icon
                          icon={mark.icon}
                          size="sm"
                          className={mark.className}
                          aria-label={t(`prDetail.layers.verdict.${verdict}`)}
                        />
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ol>
        </section>
      ))}
      {leftovers.length > 0 && (
        <section className="mb-1" data-testid="layers-unassigned">
          <h3 className="truncate px-3 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">
            {t('prDetail.layers.unassigned')}
          </h3>
          <ul>
            {leftovers.map((file) => (
              <li key={file.path}>
                <FileRow
                  icon={<FileStatusIcon status={file.status} />}
                  name={file.path}
                  path={file.path}
                  additions={file.additions}
                  deletions={file.deletions}
                  selected={reviewView === 'file' && file.path === selectedFilePath}
                  onSelect={() => openFile(file.path, 'layers')}
                  indent={12}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

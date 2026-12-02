import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useRovingTabs } from '../../hooks/use-roving-tabs'
import { useDidacticAnalysis, type UseDidacticAnalysisResult } from '../../hooks/use-didactic-analysis'
import { useProviderStatus } from '../../hooks/use-provider-status'
import { useScmSettings } from '../../hooks/use-scm-settings'
import { isAnalysisLanguageMismatch, isAnalysisStale } from '../../lib/staleness'
import { pickAnalysisNotice } from '../../lib/analysis-status'
import { useLocale } from '../../i18n/use-locale'
import { Button } from '../ui/Button'
import { Callout } from '../ui/Callout'
import { DidacticPlaceholder } from './DidacticPlaceholder'
import { HarnessActivityLog } from './HarnessActivityLog'
import { NoCliProvidersCard } from './NoCliProvidersCard'
import { ActiveModelHint } from './ActiveModelHint'
import { AnalysisStatusBar, type StatusBarNotice } from './AnalysisStatusBar'
import { ResourceViewer, type ViewerResource } from './ResourceViewer'
import { AnalysisSectionCard } from './AnalysisSection'
import type { AnySection } from './section-meta'
import type { RepoRef } from '../../../../shared/types'
import {
  availableInsightTabs,
  insightTabOf,
  resolveInsightTab,
  type InsightTab,
} from '../../lib/insight-tabs'
import { Spinner } from '../ui/Spinner'

/**
 * Overview / Architecture / Endpoints / Data of the detached window. Hidden
 * when the analysis only fills one of them: a single tab is just noise.
 */
function InsightTabStrip({
  tabs,
  active,
  onPick,
}: {
  tabs: readonly InsightTab[]
  active: InsightTab
  onPick: (tab: InsightTab) => void
}): React.JSX.Element | null {
  const { t } = useTranslation()
  const baseId = useId()
  const roving = useRovingTabs<InsightTab>({
    keys: tabs,
    value: active,
    onChange: onPick,
    tabId: (tab) => `${baseId}-insight-${tab}`,
  })
  if (tabs.length < 2) return null
  return (
    <div
      role="tablist"
      aria-label={t('didactic.tabs.ariaLabel')}
      data-testid="insight-tabs"
      className="flex shrink-0 gap-1 overflow-x-auto border-b border-border"
    >
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          {...roving.tabProps(tab)}
          className={`-mb-px whitespace-nowrap border-b-2 px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 ${
            tab === active ? 'border-accent text-text' : 'border-transparent text-muted hover:text-text'
          }`}
        >
          {t(`didactic.tabs.${tab}`)}
        </button>
      ))}
    </div>
  )
}

interface AnalysisGateProps {
  /** The PR's analysis (`useDidacticAnalysis`, or the review's shared one). */
  result: UseDidacticAnalysisResult
  /**
   * The PR head's CURRENT SHA (T42), compared with the one the analysis was
   * sealed with to say when the PR got new commits. `undefined` while unknown.
   */
  currentHeadSha?: string
  /** Extra controls in the status bar, next to Re-analyze (the pop-out). */
  actions?: ReactNode
  /** Always shown between the status bar and the state's body (the Overview's heading and stats). */
  header?: ReactNode
  /** The result (final or streaming sections), once there is something to show. */
  children: (sections: readonly AnySection[], streaming: boolean) => ReactNode
}

/**
 * Every state of a PR's analysis before its content, in one place so the
 * review's Overview and the detached window say the same thing. Precedence
 * (T13): `error` (even over partial content of a failed attempt) > the final
 * `analysis` > streaming WITH content > checking the cache / running /
 * "exploring" without sections (skeleton, with the harness activity log) >
 * "you need an AI CLI" (T60: every provider unavailable outside mock mode) >
 * the initial placeholder with "Analyze PR".
 *
 * Above a result: the status bar (model, when, at most one notice, ONE
 * regenerate button). An empty streaming snapshot in the exploring phase is
 * not a result (T60): agentic providers report tool activity before text.
 */
export function AnalysisGate({
  result,
  currentHeadSha,
  actions,
  header,
  children,
}: AnalysisGateProps): React.JSX.Element {
  const { analysis, streamingSections, phase, activity, checkingCache, loading, error, analyze, reanalyze } =
    result
  const { t } = useTranslation()
  const { locale } = useLocale()
  const providerStatus = useProviderStatus()
  const scmSettings = useScmSettings().info

  const hasStreamedContent = (streamingSections?.length ?? 0) > 0
  const isExploringEmpty = streamingSections !== null && !hasStreamedContent && phase === 'exploring'
  const hasResult = analysis !== null || hasStreamedContent
  // Derived in render (T42): reacts when the analysis or the head changes.
  const isStale = isAnalysisStale(analysis, currentHeadSha)
  // An analysis written in another language than the UI offers a regenerate.
  const isLanguageMismatch = isAnalysisLanguageMismatch(analysis, locale)

  const allProvidersUnavailable =
    providerStatus.statuses !== null &&
    Object.values(providerStatus.statuses).every((s) => s.status === 'unavailable')
  const showNoCliCard = allProvidersUnavailable && scmSettings !== null && !scmSettings.mockScm

  // At most one notice, new commits first (`pickAnalysisNotice`).
  const noticeKind = pickAnalysisNotice(isStale, isLanguageMismatch)
  const notice: StatusBarNotice | null =
    analysis && noticeKind === 'commits' && currentHeadSha
      ? { kind: 'commits', from: analysis.headSha.slice(0, 7), to: currentHeadSha.slice(0, 7) }
      : analysis && noticeKind === 'language'
        ? {
            kind: 'language',
            analysisLanguage: t(`didactic.languageNames.${analysis.language}`),
            uiLanguage: t(`didactic.languageNames.${locale}`),
          }
        : null

  let body: ReactNode
  if (error) {
    // The model stays named on a failure: it is what ran (and what Retry runs).
    body = (
      <div className="flex min-w-0 flex-col gap-2">
        <Callout tone="danger" role="alert">
          {t('didactic.analysis.failed', { error })}
        </Callout>
        <div className="flex min-w-0 items-center gap-2">
          <ActiveModelHint />
          <Button size="sm" className="ml-auto" onClick={analyze}>
            {t('common.retry')}
          </Button>
        </div>
      </div>
    )
  } else if (analysis) {
    body = children(analysis.sections, false)
  } else if (hasStreamedContent && streamingSections) {
    body = (
      <>
        {/* The activity log WHILE writing: the hook clears `activity` with the
            terminal event, so its presence means "not finished yet". */}
        {activity && activity.length > 0 && <HarnessActivityLog items={activity} />}
        {children(streamingSections, true)}
      </>
    )
  } else if (checkingCache || loading || isExploringEmpty) {
    body = (
      <div className="flex min-w-0 flex-col gap-3" data-testid="analysis-skeleton">
        <div role="status" className="flex min-w-0 items-center gap-2 text-xs text-muted">
          <Spinner size="xs" />
          <span className="truncate">
            {checkingCache
              ? t('didactic.analysis.checkingCache')
              : isExploringEmpty
                ? t('didactic.analysis.exploring')
                : t('didactic.analysis.analyzing')}
          </span>
        </div>
        {/* What the agent is doing on the snapshot while there are no sections yet (F13). */}
        {activity && <HarnessActivityLog items={activity} />}
        <ResultSkeleton />
      </div>
    )
  } else if (showNoCliCard) {
    body = <NoCliProvidersCard loading={providerStatus.loading} onRecheck={providerStatus.refetch} />
  } else {
    body = <DidacticPlaceholder onAnalyze={analyze} />
  }

  return (
    <>
      {hasResult && !error && (
        <AnalysisStatusBar
          generatedWith={analysis?.generatedWith}
          generatedAt={analysis?.generatedAt}
          notice={notice}
          busy={loading}
          onRegenerate={reanalyze}
          actions={actions}
        />
      )}
      {header}
      {body}
    </>
  )
}

interface DidacticAnalysisAreaProps {
  repo: RepoRef
  number: number
  /** See `AnalysisGate`; the detached window fetches it (`use-pr-head-sha`). */
  currentHeadSha?: string
}

/**
 * The detached didactic window's body (`#didactic/…`): the PR's analysis by
 * topic (Overview / Architecture / Endpoints / Data tabs), every section as
 * a card with its diagrams and try-it snippets. Mounted per PR (`key`), so
 * its analysis hook and resource viewer start clean for each.
 */
export function DidacticAnalysisArea({
  repo,
  number,
  currentHeadSha,
}: DidacticAnalysisAreaProps): React.JSX.Element {
  const result = useDidacticAnalysis({ repo, number })
  const [viewerResource, setViewerResource] = useState<ViewerResource | null>(null)
  const [pickedTab, setPickedTab] = useState<InsightTab>('overview')

  return (
    <>
      <AnalysisGate result={result} currentHeadSha={currentHeadSha}>
        {(sections) => {
          const tabs = availableInsightTabs(sections.map((section) => section.kind))
          const tab = resolveInsightTab(pickedTab, tabs)
          return (
            <>
              <InsightTabStrip tabs={tabs} active={tab} onPick={setPickedTab} />
              {sections.map((section, i) =>
                insightTabOf(section.kind) === tab ? (
                  <AnalysisSectionCard key={i} section={section} onExpand={setViewerResource} />
                ) : null,
              )}
            </>
          )
        }}
      </AnalysisGate>
      {viewerResource && (
        <ResourceViewer resource={viewerResource} onClose={() => setViewerResource(null)} />
      )}
    </>
  )
}

/** One placeholder bar of the skeleton. Decorative. */
function Bone({ className }: { className: string }): React.JSX.Element {
  return (
    <span
      aria-hidden
      className={`block animate-pulse rounded bg-border/50 motion-reduce:animate-none ${className}`}
    />
  )
}

/** Shaped like the result: a row of tabs, then two flat cards. */
function ResultSkeleton(): React.JSX.Element {
  return (
    <>
      <div aria-hidden className="flex gap-4 border-b border-border pb-2">
        <Bone className="h-2.5 w-14" />
        <Bone className="h-2.5 w-20" />
        <Bone className="h-2.5 w-16" />
      </div>
      <div aria-hidden className="flex flex-col gap-2 rounded-lg border border-border bg-panel p-3">
        <Bone className="h-2.5 w-2/5" />
        <Bone className="h-2 w-full" />
        <Bone className="h-2 w-[86%]" />
        <Bone className="h-2 w-[70%]" />
      </div>
      <div aria-hidden className="flex flex-col gap-2 rounded-lg border border-border bg-panel p-3">
        <Bone className="h-2.5 w-1/3" />
        <Bone className="h-2 w-[92%]" />
        <Bone className="h-16 w-full" />
      </div>
    </>
  )
}

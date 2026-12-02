import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { DidacticDiagram } from '../../../../shared/types'
import { useLayoutTier } from '../../hooks/use-layout-tier'
import { useReviewAnalysis } from '../../hooks/use-review-analysis'
import { sectionViewOf, type SectionViewId } from '../../lib/review-nav'
import { useAppStore, type DiagramSelection } from '../../stores/app-store'
import { AnalysisSectionCard, StreamingCursor } from '../didactic/AnalysisSection'
import { DiagramZoomPan } from '../didactic/DiagramZoomPan'
import { ExpandButton } from '../didactic/ExpandButton'
import { ResourceViewer, type ViewerResource } from '../didactic/ResourceViewer'
import {
  cloudDiagramSubtitle,
  isStreamingSection,
  SECTION_ICON,
  sectionDiagrams,
  sectionMeta,
  type AnySection,
} from '../didactic/section-meta'
import { EmptyState } from '../ui/EmptyState'
import { Icon } from '../ui/Icon'
import { icons } from '../ui/icons'
import { Markdown } from '../ui/Markdown'

/** Views drawn as one wide diagram stage per diagram; the others as cards with snippets. */
const DIAGRAM_VIEWS: ReadonlySet<SectionViewId> = new Set(['architecture', 'schema', 'cloud'])

/**
 * One analysis section full width in the center: Architecture impact,
 * Schema and Cloud as their explanation plus a wide diagram stage (zoom,
 * fit, reset; expandable to the full viewer); Endpoints and Setup as cards
 * with their try-it snippets.
 */
export function SectionView({ view }: { view: SectionViewId }): React.JSX.Element {
  const { t } = useTranslation()
  const tier = useLayoutTier()
  const { sections, streaming } = useReviewAnalysis()
  const selectDiagramNode = useAppStore((s) => s.selectDiagramNode)
  const [viewer, setViewer] = useState<ViewerResource | null>(null)
  const mine = sections.filter((section) => sectionViewOf(section.kind) === view)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-testid="section-view" data-section={view}>
      <div className={`mx-auto flex w-full max-w-[1200px] flex-col gap-3 ${tier.w === 'sm' ? 'p-3' : 'p-5'}`}>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-text">
          <Icon icon={icons[view === 'endpoints' ? 'endpoint' : view]} size="lg" className="text-accent" />
          {t(`reviewLayout.nav.sections.${view}`)}
        </h2>
        {mine.length === 0 ? (
          <EmptyState
            loading={streaming}
            icon={icons[view === 'endpoints' ? 'endpoint' : view]}
            title={streaming ? t('didactic.analysis.analyzing') : t('reviewLayout.section.missing')}
          />
        ) : DIAGRAM_VIEWS.has(view) ? (
          mine.map((section, i) => (
            <DiagramSection
              key={i}
              section={section}
              onExpand={setViewer}
              onSelectNode={selectDiagramNode}
            />
          ))
        ) : (
          mine.map((section, i) => <AnalysisSectionCard key={i} section={section} onExpand={setViewer} />)
        )}
      </div>
      {viewer && <ResourceViewer resource={viewer} onClose={() => setViewer(null)} />}
    </div>
  )
}

/**
 * A diagram section: its explanation, then one wide stage per diagram. The
 * stage is where diagram view switches (Changes / Before / After) and
 * clickable parts plug in: `viewSwitch` renders above the diagram, and
 * `onSelectNode` receives the part the reviewer picked (a layer opens it,
 * and the context panel's "Selected" card shows it).
 */
function DiagramSection({
  section,
  onExpand,
  onSelectNode,
  viewSwitch,
}: {
  section: AnySection
  onExpand: (resource: ViewerResource) => void
  onSelectNode?: (selection: DiagramSelection) => void
  viewSwitch?: ReactNode
}): React.JSX.Element {
  const { t } = useTranslation()
  const meta = sectionMeta(section, t)
  const diagrams = sectionDiagrams(section)
  return (
    <section className="flex min-w-0 flex-col gap-3" data-testid="diagram-section">
      {meta.markdown.trim().length > 0 && (
        <div className="rounded-lg border border-border bg-panel px-4 py-3 text-sm">
          <Markdown content={meta.markdown} images={false} />
          {isStreamingSection(section) && <StreamingCursor />}
        </div>
      )}
      {diagrams.map((diagram, i) => (
        <DiagramStage
          key={section.kind === 'cloud' ? i : diagram.source}
          diagram={diagram}
          title={
            section.kind === 'cloud'
              ? t('didactic.resources.diagramTitle', {
                  section: meta.title,
                  diagram: cloudDiagramSubtitle(i, t),
                })
              : meta.title
          }
          subtitle={section.kind === 'cloud' ? cloudDiagramSubtitle(i, t) : null}
          kindIcon={SECTION_ICON[section.kind]}
          onExpand={onExpand}
          onSelectNode={onSelectNode}
          viewSwitch={viewSwitch}
        />
      ))}
    </section>
  )
}

/**
 * One diagram, wide, with the zoom / pan stage (zoom, fit, reset) and a way
 * into the full-window viewer. `onSelectNode` is the hook for clickable
 * diagram parts; the frame does not report picks yet, so nothing calls it
 * today.
 */
export function DiagramStage({
  diagram,
  title,
  subtitle,
  kindIcon,
  onExpand,
  viewSwitch,
}: {
  diagram: DidacticDiagram
  title: string
  subtitle: string | null
  kindIcon: (typeof SECTION_ICON)[keyof typeof SECTION_ICON]
  onExpand: (resource: ViewerResource) => void
  onSelectNode?: (selection: DiagramSelection) => void
  viewSwitch?: ReactNode
}): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-panel" data-testid="diagram-stage">
      <div className="flex min-h-9 items-center gap-2 border-b border-border py-1 pr-1.5 pl-3">
        <Icon icon={kindIcon} size="sm" className="shrink-0 text-accent" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-text">{subtitle ?? title}</span>
        {viewSwitch}
        <ExpandButton
          onExpand={() => onExpand({ kind: 'diagram', title, diagram })}
          label={t('didactic.resources.expandDiagram')}
          title={t('didactic.resources.expandDiagram')}
        />
      </div>
      <div className="h-[min(62vh,640px)] min-h-[320px]">
        <DiagramZoomPan diagram={diagram} />
      </div>
    </div>
  )
}

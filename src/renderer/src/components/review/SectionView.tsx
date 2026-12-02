import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DidacticDiagram } from '../../../../shared/types'
import { useLayoutTier } from '../../hooks/use-layout-tier'
import { useReviewAnalysis } from '../../hooks/use-review-analysis'
import {
  diagramHasChangeViews,
  diagramHasParts,
  type DiagramNodeSelection,
  type DiagramView as DiagramViewMode,
} from '../../lib/diagram-interaction'
import { DIAGRAM_SECTION_VIEWS, sectionViewOf, type SectionViewId } from '../../lib/review-nav'
import type { LayerRef } from '../../lib/walkthrough'
import { useAppStore, type DiagramSelection } from '../../stores/app-store'
import { AnalysisSectionCard, StreamingCursor } from '../didactic/AnalysisSection'
import { DiagramViewSwitch } from '../didactic/DiagramChangeViews'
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
import { icons, type IconGlyph } from '../ui/icons'
import { Markdown } from '../ui/Markdown'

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
        ) : DIAGRAM_SECTION_VIEWS.has(view) ? (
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

/** Maps a diagram's 1-based layer number to the walkthrough layer (`flattenLayers` order). */
function useLayerOfNumber(): (layer: number | undefined) => LayerRef | null {
  const { flatLayers } = useReviewAnalysis()
  return (layer) => (layer === undefined ? null : (flatLayers[layer - 1]?.ref ?? null))
}

/**
 * A diagram section: its explanation, then one wide stage per diagram, each
 * with its own Changes / Before / After switch (when the diagram marks
 * states) and clickable parts (when it has any).
 */
function DiagramSection({
  section,
  onExpand,
  onSelectNode,
}: {
  section: AnySection
  onExpand: (resource: ViewerResource) => void
  onSelectNode: (selection: DiagramSelection) => void
}): React.JSX.Element {
  const { t } = useTranslation()
  const meta = sectionMeta(section, t)
  const diagrams = sectionDiagrams(section)
  const layerOf = useLayerOfNumber()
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
          onSelectNode={(node) =>
            onSelectNode({ label: node.label, state: node.state, layer: layerOf(node.layer) })
          }
        />
      ))}
    </section>
  )
}

/**
 * One diagram, wide, with the zoom / pan stage (zoom, fit, reset; drag pans,
 * a click on a part selects it, Enter / Space too) and a way into the
 * full-window viewer. An HTML diagram that marks change states gets the
 * Changes / Before / After switch in its header.
 * `onSelectNode` receives the part the reviewer picks (only wired when the
 * diagram has parts); the context panel's Selected card shows it.
 */
function DiagramStage({
  diagram,
  title,
  subtitle,
  kindIcon,
  onExpand,
  onSelectNode,
}: {
  diagram: DidacticDiagram
  title: string
  subtitle: string | null
  kindIcon: IconGlyph
  onExpand: (resource: ViewerResource) => void
  onSelectNode?: (node: DiagramNodeSelection) => void
}): React.JSX.Element {
  const { t } = useTranslation()
  const [view, setView] = useState<DiagramViewMode>('changes')
  const isHtml = diagram.format === 'html'
  const hasViews = isHtml && diagramHasChangeViews(diagram.source)
  const hasParts = isHtml && diagramHasParts(diagram.source)
  const switchNode = hasViews ? <DiagramViewSwitch value={view} onChange={setView} /> : null
  return (
    <div
      className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-panel"
      data-testid="diagram-stage"
    >
      <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-2 border-b border-border py-1 pr-1.5 pl-3">
        <Icon icon={kindIcon} size="sm" className="shrink-0 text-accent" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-text">{subtitle ?? title}</span>
        {hasParts && (
          <span className="hidden text-[11px] text-muted lg:inline">
            {t('reviewLayout.section.partsHint')}
          </span>
        )}
        {switchNode}
        <ExpandButton
          onExpand={() => onExpand({ kind: 'diagram', title, diagram })}
          label={t('didactic.resources.expandDiagram')}
          title={t('didactic.resources.expandDiagram')}
        />
      </div>
      <div className="h-[min(62vh,640px)] min-h-[320px]">
        <DiagramZoomPan
          diagram={diagram}
          view={hasViews ? view : undefined}
          onSelectNode={hasParts ? onSelectNode : undefined}
        />
      </div>
    </div>
  )
}

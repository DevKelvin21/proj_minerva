import { useTranslation } from 'react-i18next'
import { Icon } from '../ui/Icon'
import { icons } from '../ui/icons'
import { flattenLayers } from '../../lib/walkthrough'
import { DidacticSectionCard } from './DidacticSectionCard'
import { Markdown } from '../ui/Markdown'
import { DiagramChangeViews } from './DiagramChangeViews'
import { ReviewPointList } from './ReviewPointList'
import { reviewPointsOf } from '../../../../shared/review-points'
import { CodeSnippet } from './CodeSnippet'
import { ExpandableResource } from './ExpandableResource'
import type { ViewerResource } from './ResourceViewer'
import type { WalkthroughCohort } from '../../../../shared/types'
import {
  cloudDiagramSubtitle,
  isStreamingSection,
  SECTION_ICON,
  sectionDiagrams,
  sectionMeta,
  type AnySection,
} from './section-meta'

/** Glyph, not text: nothing to translate. */
const STREAMING_CURSOR_GLYPH = '▍'

/** Marks a section that is still receiving text (T13). */
export function StreamingCursor(): React.JSX.Element {
  return (
    <span aria-hidden className="inline-block animate-pulse text-sm leading-none text-accent">
      {STREAMING_CURSOR_GLYPH}
    </span>
  )
}

/**
 * The `walkthrough` section as a read-only list (the detached window): cohorts
 * as headings, layers numbered in reading order. In the main window the
 * review navigator is where layers are followed.
 */
function WalkthroughBody({ cohorts }: { cohorts: WalkthroughCohort[] }): React.JSX.Element {
  const { t } = useTranslation()
  const flat = flattenLayers(cohorts)
  let index = 0
  return (
    <div className="flex flex-col gap-2" data-testid="walkthrough-card">
      <p className="text-xs text-muted">{t('didactic.walkthrough.hint')}</p>
      {cohorts.map((cohort, c) => (
        <div key={c} className="flex flex-col gap-1">
          <p className="text-xs font-semibold tracking-wide text-muted uppercase">
            {cohort.title || t('prDetail.layers.defaultCohort')}
          </p>
          <ol className="flex flex-col gap-1">
            {cohort.layers.map((layer, l) => {
              const number = ++index
              return (
                <li key={l} className="flex items-start gap-2 px-1.5 py-1" data-testid="walkthrough-layer">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-border text-[11px] font-semibold text-muted tabular-nums">
                    {number}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm text-text">{layer.title}</span>
                    <span className="flex items-center gap-2 text-[11px] text-muted">
                      {t('didactic.walkthrough.fileCount', { count: layer.files.length })}
                      {layer.diagram && (
                        <span className="flex items-center gap-0.5">
                          <Icon icon={icons.diagram} size="xs" />
                          {t('didactic.walkthrough.withDiagram')}
                        </span>
                      )}
                    </span>
                  </span>
                </li>
              )
            })}
          </ol>
        </div>
      ))}
      {flat.length === 0 && <StreamingCursor />}
    </div>
  )
}

/**
 * One analysis section as a flat card: its markdown, then its diagram(s)
 * (expandable to the zoom/pan viewer) and its try-it snippets. Works for a
 * final section and for a streaming one (cursor while it is open; diagrams
 * only once closed, never half-written).
 */
export function AnalysisSectionCard({
  section,
  onExpand,
}: {
  section: AnySection
  onExpand: (resource: ViewerResource) => void
}): React.JSX.Element {
  const { t } = useTranslation()
  const meta = sectionMeta(section, t)
  const diagrams = sectionDiagrams(section)
  const streaming = isStreamingSection(section)

  return (
    <DidacticSectionCard
      icon={<Icon icon={SECTION_ICON[section.kind]} size="md" />}
      title={meta.title}
      monoTitle={meta.monoTitle}
      onExpandMarkdown={
        section.kind === 'walkthrough'
          ? undefined
          : () =>
              onExpand({
                kind: 'markdown',
                title: t('didactic.resources.wideViewTitle', { title: meta.title }),
                markdown: section.markdown,
              })
      }
    >
      {meta.markdown.trim().length > 0 && <Markdown content={meta.markdown} images={false} />}
      {section.kind === 'summary' && <ReviewPointList points={reviewPointsOf([section])} />}
      {section.kind === 'walkthrough' && <WalkthroughBody cohorts={section.cohorts} />}
      {streaming && <StreamingCursor />}
      {diagrams.map((diagram, i) => {
        const subtitle = section.kind === 'cloud' ? cloudDiagramSubtitle(i, t) : null
        return (
          // Keyed by position: a streaming list only grows, and a closed diagram never changes.
          <div key={section.kind === 'cloud' ? i : diagram.source} className="flex flex-col gap-1.5">
            {subtitle && <p className="text-xs font-medium text-muted">{subtitle}</p>}
            <ExpandableResource
              label={t('didactic.resources.expandDiagram')}
              onExpand={() =>
                onExpand({
                  kind: 'diagram',
                  title: subtitle
                    ? t('didactic.resources.diagramTitle', { section: meta.title, diagram: subtitle })
                    : meta.title,
                  diagram,
                })
              }
            >
              <DiagramChangeViews diagram={diagram} framed={false} />
            </ExpandableResource>
          </div>
        )
      })}
      {(section.kind === 'endpoint' || section.kind === 'setup') &&
        section.snippets.map((snippet, i) => (
          <CodeSnippet
            key={i}
            snippet={snippet}
            onExpand={() => onExpand({ kind: 'snippet', title: snippet.label, snippet })}
          />
        ))}
    </DidacticSectionCard>
  )
}

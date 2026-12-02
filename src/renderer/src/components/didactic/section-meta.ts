import type { TFunction } from 'i18next'
import { icons, type IconGlyph } from '../ui/icons'
import { splitEndpointHeading } from '../../lib/endpoint-heading'
import { reviewPointsOf, summaryWithoutReviewList } from '../../../../shared/review-points'
import type { DidacticDiagram, DidacticSection } from '../../../../shared/types'
import type { DraftDidacticSection } from '../../../../shared/events'

/** A final section, or a streaming one (whose diagrams appear once closed). */
export type AnySection = DidacticSection | DraftDidacticSection

export const SECTION_ICON: Record<DidacticSection['kind'], IconGlyph> = {
  summary: icons.summary,
  walkthrough: icons.walkthrough,
  setup: icons.setup,
  architecture: icons.architecture,
  endpoint: icons.endpoint,
  schema: icons.schema,
  cloud: icons.cloud,
}

export interface SectionMeta {
  title: string
  /** The title is a route (endpoint cards): mono. */
  monoTitle: boolean
  /** The markdown the card shows (an endpoint's route heading moves to the title). */
  markdown: string
}

/**
 * Title of a section (`didactic.sections.*`). An endpoint card is titled by
 * its route, the first heading of its markdown, which then leaves the body;
 * without a heading it falls back to "Endpoint".
 */
export function sectionMeta(section: AnySection, t: TFunction): SectionMeta {
  const fallback = t(`didactic.sections.${section.kind}`)
  if (section.kind === 'summary' && reviewPointsOf([section]).length > 0) {
    // The points are listed under the Markdown: its "What to review" list would say it twice.
    return { title: fallback, monoTitle: false, markdown: summaryWithoutReviewList(section.markdown) }
  }
  if (section.kind === 'endpoint') {
    const { title, body } = splitEndpointHeading(section.markdown)
    if (title) return { title, monoTitle: true, markdown: body }
  }
  return { title: fallback, monoTitle: false, markdown: section.markdown }
}

/**
 * Fixed subtitle per position for a `cloud` section's diagrams (T77): the
 * first is always the big picture, the second the zoom on what the PR
 * touches; a third should never arrive, but a generic "Diagram N" keeps it
 * labelled instead of breaking the render.
 */
export function cloudDiagramSubtitle(index: number, t: TFunction): string {
  if (index === 0) return t('didactic.cloudDiagram.fullSystem')
  if (index === 1) return t('didactic.cloudDiagram.prImpact')
  return t('didactic.cloudDiagram.numbered', { number: index + 1 })
}

/** The diagrams a section carries now (a streaming one: only those already closed). */
export function sectionDiagrams(section: AnySection): DidacticDiagram[] {
  if (section.kind === 'architecture' || section.kind === 'schema') {
    return section.diagram ? [section.diagram] : []
  }
  if (section.kind === 'cloud') return section.diagrams ?? []
  return []
}

/** The section is still receiving text (a streaming draft). */
export function isStreamingSection(section: AnySection): boolean {
  return 'streaming' in section && section.streaming === true
}

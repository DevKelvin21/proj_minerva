/**
 * What the review navigator lists above the walkthrough layers, derived from
 * the analysis' sections: each analysis section becomes one center view
 * ("Architecture impact", "Endpoints (2)", …) when the analysis has it. Pure.
 */
import type { DidacticSection } from '../../../shared/types'

/** Center views that show analysis sections (mirrors `SectionView` in the store). */
export type SectionViewId = 'architecture' | 'endpoints' | 'schema' | 'setup' | 'cloud'

/** Navigator order: how the system fits, what the API gains, data, running it, infra. */
export const SECTION_VIEWS: readonly SectionViewId[] = [
  'architecture',
  'endpoints',
  'schema',
  'setup',
  'cloud',
]

const VIEW_OF: Partial<Record<DidacticSection['kind'], SectionViewId>> = {
  architecture: 'architecture',
  endpoint: 'endpoints',
  schema: 'schema',
  setup: 'setup',
  cloud: 'cloud',
}

/** The center view a section belongs to; `null` for the summary and the walkthrough (Overview, layers). */
export function sectionViewOf(kind: DidacticSection['kind']): SectionViewId | null {
  return VIEW_OF[kind] ?? null
}

/** Each section view the analysis fills, with how many sections it holds (endpoints count). */
export function availableSectionViews(
  kinds: readonly DidacticSection['kind'][],
): Array<{ view: SectionViewId; count: number }> {
  const counts = new Map<SectionViewId, number>()
  for (const kind of kinds) {
    const view = sectionViewOf(kind)
    if (view) counts.set(view, (counts.get(view) ?? 0) + 1)
  }
  return SECTION_VIEWS.filter((view) => counts.has(view)).map((view) => ({
    view,
    count: counts.get(view) ?? 0,
  }))
}

/**
 * Views drawn as one wide diagram stage per diagram (the others: cards with
 * snippets). Typed over strings so any review view can be checked against it.
 */
export const DIAGRAM_SECTION_VIEWS: ReadonlySet<string> = new Set<SectionViewId>([
  'architecture',
  'schema',
  'cloud',
])

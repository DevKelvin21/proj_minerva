import { createContext, useContext, useMemo } from 'react'
import type { DidacticSection, RepoRef } from '../../../shared/types'
import type { DraftDidacticSection } from '../../../shared/events'
import { findWalkthrough, flattenLayers, type FlatLayer } from '../lib/walkthrough'
import { useDidacticAnalysis, type UseDidacticAnalysisResult } from './use-didactic-analysis'
import { walkthroughOf, type UseWalkthroughResult } from './use-walkthrough'

/**
 * The ONE didactic analysis of the PR under review, shared by the navigator,
 * the center and the context panel (instead of one `useDidacticAnalysis`
 * per surface): same attach / stream / analyze semantics, plus what every
 * surface derives from it.
 */
export interface ReviewAnalysis extends UseDidacticAnalysisResult {
  /** The final sections, else the streaming ones, else none. */
  sections: ReadonlyArray<DidacticSection | DraftDidacticSection>
  /** Sections are still arriving (no final result yet). */
  streaming: boolean
  walkthrough: UseWalkthroughResult
  /** The walkthrough's layers in reading order (empty without one). */
  flatLayers: FlatLayer[]
}

const NO_SECTIONS: ReadonlyArray<DidacticSection | DraftDidacticSection> = []

export const ReviewAnalysisContext = createContext<ReviewAnalysis | null>(null)

/** Mounted once per PR by the review (remounted with `key`, like every per-PR hook). */
export function useReviewAnalysisSource(repo: RepoRef, number: number): ReviewAnalysis {
  const result = useDidacticAnalysis({ repo, number })
  const { analysis, streamingSections } = result
  const sections = analysis?.sections ?? streamingSections ?? NO_SECTIONS
  const section = useMemo(() => findWalkthrough(sections), [sections])
  const walkthrough = walkthroughOf(result, section)
  const cohorts = walkthrough.cohorts
  const flatLayers = useMemo(() => flattenLayers(cohorts ?? []), [cohorts])
  return {
    ...result,
    sections,
    streaming: analysis === null && streamingSections !== null,
    walkthrough,
    flatLayers,
  }
}

export function useReviewAnalysis(): ReviewAnalysis {
  const value = useContext(ReviewAnalysisContext)
  if (!value) throw new Error('useReviewAnalysis outside ReviewAnalysisContext')
  return value
}

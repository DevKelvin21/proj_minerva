import { useEffect } from 'react'
import { prKey } from '../../../../shared/scm'
import { useReviewAnalysis } from '../../hooks/use-review-analysis'
import { useReviewData } from '../../hooks/use-review-data'
import { findFlatLayer, layerVerdictKey, resolveLayerFiles, stepLayer } from '../../lib/walkthrough'
import { useAppStore, type LayerVerdict } from '../../stores/app-store'

/** Keys of the layer view's verdict buttons. */
export const VERDICT_KEYS: Readonly<Record<string, LayerVerdict | undefined>> = {
  '1': 'good',
  '2': 'changes',
  '3': 'question',
}

/** `true` when a key press belongs to a text field (no single-key shortcuts there). */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

/**
 * The review's single-key shortcuts, while the review is on screen and no
 * text field, dialog or palette has the keyboard:
 *
 * - `J` / `K`: next / previous walkthrough layer (from any other view, `J`
 *   opens the first layer and `K` the last).
 * - `1` / `2` / `3` on a layer: Looks good / Needs changes / Question
 *   (the same key again clears it). Verdicts stay in this session.
 */
export function useReviewKeys(): void {
  const { flatLayers } = useReviewAnalysis()
  const { pr, files } = useReviewData()
  const reviewKey = prKey(pr.repo, pr.number)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || isTypingTarget(event.target)) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const state = useAppStore.getState()
      if (state.mainView !== 'review' || state.settingsOpen || state.commandPaletteOpen) return
      const key = event.key.toLowerCase()

      if ((key === 'j' || key === 'k') && flatLayers.length > 0) {
        const from = state.reviewView === 'layer' ? state.activeLayer : null
        const next = stepLayer(flatLayers, from, key === 'j' ? 1 : -1)
        if (!next) return
        event.preventDefault()
        const entry = findFlatLayer(flatLayers, next)
        const first = entry ? (resolveLayerFiles(entry.layer, files).known[0]?.path ?? null) : null
        state.openLayer(next, first)
        return
      }

      const verdict = VERDICT_KEYS[event.key]
      if (!verdict || state.reviewView !== 'layer' || !state.activeLayer) return
      if (!findFlatLayer(flatLayers, state.activeLayer)) return
      event.preventDefault()
      const layerKey = layerVerdictKey(state.activeLayer)
      const current = state.layerVerdicts[reviewKey]?.[layerKey]
      state.setLayerVerdict(reviewKey, layerKey, current === verdict ? null : verdict)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [flatLayers, files, reviewKey])
}

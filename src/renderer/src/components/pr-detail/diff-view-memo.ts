import type { LayerFocus } from '../../lib/walkthrough'

/** The props of `DiffView` the comparator looks at by value; the rest go by identity. */
interface ComparableDiffViewProps {
  layerFocus?: LayerFocus & { token: number }
}

function sameLayerFocus(
  a: ComparableDiffViewProps['layerFocus'],
  b: ComparableDiffViewProps['layerFocus'],
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  if (a.token !== b.token || a.keys.size !== b.keys.size) return false
  if (a.first?.side !== b.first?.side || a.first?.line !== b.first?.line) return false
  for (const key of a.keys) if (!b.keys.has(key)) return false
  return true
}

/**
 * `React.memo` comparator for `DiffView`. The layer view rebuilds
 * `layerFocus` as a new object whenever it renders (every analysis progress
 * push while a walkthrough streams, every pixel of a panel drag), so it is
 * compared by value; every other prop by identity.
 */
export function sameDiffViewProps<P extends ComparableDiffViewProps>(prev: P, next: P): boolean {
  const prevKeys = Object.keys(prev) as Array<keyof P>
  const nextKeys = Object.keys(next) as Array<keyof P>
  if (prevKeys.length !== nextKeys.length) return false
  for (const key of nextKeys) {
    if (key === 'layerFocus') continue
    if (!Object.is(prev[key], next[key])) return false
  }
  return sameLayerFocus(prev.layerFocus, next.layerFocus)
}

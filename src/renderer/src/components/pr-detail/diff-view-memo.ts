import type { LayerFocus } from '../../lib/walkthrough'

/** The props of `DiffView` the comparator looks at by value; the rest go by identity. */
interface ComparableDiffViewProps {
  fileTreeToggle?: { open: boolean; count: number; onToggle: () => void }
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
 * `React.memo` comparator for `DiffView`. The Files tab rebuilds
 * `fileTreeToggle` and `layerFocus` as new objects on every render (the
 * drawer layout, under 640 px, is common when tiled), so those two are
 * compared by value (`onToggle` always toggles the drawer, so its identity
 * does not matter); every other prop by identity. `banner` is a new element
 * whenever a layer is active, so layers mode still re-renders.
 */
export function sameDiffViewProps<P extends ComparableDiffViewProps>(prev: P, next: P): boolean {
  const prevKeys = Object.keys(prev) as Array<keyof P>
  const nextKeys = Object.keys(next) as Array<keyof P>
  if (prevKeys.length !== nextKeys.length) return false
  for (const key of nextKeys) {
    if (key === 'fileTreeToggle' || key === 'layerFocus') continue
    if (!Object.is(prev[key], next[key])) return false
  }
  const a = prev.fileTreeToggle
  const b = next.fileTreeToggle
  if (Boolean(a) !== Boolean(b) || (a && b && (a.open !== b.open || a.count !== b.count))) {
    return false
  }
  return sameLayerFocus(prev.layerFocus, next.layerFocus)
}

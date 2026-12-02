import type { TFunction } from 'i18next'
import { rangeLabel, type FlatLayer } from '../../lib/walkthrough'

/**
 * How a question to Ask AI names the layer it is about: its number, title
 * and files with their line ranges, so the agent knows where to read.
 */
export function layerReference(entry: FlatLayer, t: TFunction): string {
  const files = entry.layer.files
    .map((ref) => (ref.ranges.length > 0 ? `${ref.path}:${rangeLabel(ref.ranges)}` : ref.path))
    .join(', ')
  return t('reviewLayout.context.layerReference', {
    index: entry.index + 1,
    title: entry.layer.title,
    files,
  })
}

/** How a question to Ask AI names the file on screen. */
export function fileReference(path: string, t: TFunction): string {
  return t('reviewLayout.context.fileReference', { path })
}

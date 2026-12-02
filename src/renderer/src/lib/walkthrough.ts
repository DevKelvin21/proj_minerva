/**
 * Pure helpers for the guided walkthrough (the review navigator's layers and
 * the layer view): finding the `walkthrough` section of an analysis,
 * flattening cohorts into a navigable list, resolving a layer's files against
 * the PR's real file list, turning its line ranges into the diff position
 * keys the diff bodies highlight (`lineThreadKey`, side + line) and cutting a
 * diff down to those lines. No React, no I/O.
 */
import type { DraftDidacticSection } from '../../../shared/events'
import type {
  CommentThread,
  DidacticSection,
  DiffFile,
  WalkthroughCohort,
  WalkthroughFileRef,
  WalkthroughLayer,
  WalkthroughLineRange,
} from '../../../shared/types'
import { lineThreadKey, type LineSide } from './line-threads'
import type { DiffHunk, DiffLine } from './diff-parser'
import { linePositions } from './diff-threads'

/** Position of a layer inside the walkthrough (both 0-based). */
export interface LayerRef {
  cohort: number
  layer: number
}

/** Stable key of a layer for per-layer state (verdicts). */
export function layerVerdictKey(ref: LayerRef): string {
  return ref.cohort + ':' + ref.layer
}

export interface FlatLayer {
  ref: LayerRef
  /** 0-based position in reading order across every cohort. */
  index: number
  cohortTitle: string
  layer: WalkthroughLayer
}

/** The walkthrough section of a final or streaming analysis, if any. */
export function findWalkthrough(
  sections: readonly (DidacticSection | DraftDidacticSection)[],
): { markdown: string; cohorts: WalkthroughCohort[]; streaming?: boolean } | null {
  for (const section of sections) {
    if (section.kind === 'walkthrough') return section
  }
  return null
}

export function flattenLayers(cohorts: readonly WalkthroughCohort[]): FlatLayer[] {
  const flat: FlatLayer[] = []
  cohorts.forEach((cohort, c) => {
    cohort.layers.forEach((layer, l) => {
      flat.push({ ref: { cohort: c, layer: l }, index: flat.length, cohortTitle: cohort.title, layer })
    })
  })
  return flat
}

export function sameLayerRef(a: LayerRef | null, b: LayerRef | null): boolean {
  if (a === null || b === null) return a === b
  return a.cohort === b.cohort && a.layer === b.layer
}

/** The flat entry of `ref`, or `null` when it no longer exists (e.g. a re-analysis shrank the list). */
export function findFlatLayer(flat: readonly FlatLayer[], ref: LayerRef | null): FlatLayer | null {
  if (!ref) return null
  return flat.find((entry) => sameLayerRef(entry.ref, ref)) ?? null
}

/** Layer `delta` steps away in reading order, clamped to the ends (`null` when there is nowhere to go). */
export function stepLayer(flat: readonly FlatLayer[], ref: LayerRef | null, delta: number): LayerRef | null {
  if (flat.length === 0) return null
  const current = findFlatLayer(flat, ref)
  if (!current) return delta >= 0 ? flat[0].ref : flat[flat.length - 1].ref
  const next = current.index + delta
  if (next < 0 || next >= flat.length) return null
  return flat[next].ref
}

/**
 * The layer's files that exist in the PR (in the layer's order) and the paths
 * the model referenced that are not in the diff (shown as a warning, never as
 * a selectable file).
 */
export function resolveLayerFiles(
  layer: WalkthroughLayer,
  files: readonly DiffFile[],
): { known: WalkthroughFileRef[]; unknownPaths: string[] } {
  const byPath = new Map(files.map((file) => [file.path, file] as const))
  const known: WalkthroughFileRef[] = []
  const unknownPaths: string[] = []
  for (const ref of layer.files) {
    if (byPath.has(ref.path)) known.push(ref)
    else unknownPaths.push(ref.path)
  }
  return { known, unknownPaths }
}

/** Files of the PR no layer mentions (listed apart so nothing is lost). */
export function unassignedFiles(
  cohorts: readonly WalkthroughCohort[],
  files: readonly DiffFile[],
): DiffFile[] {
  const covered = new Set<string>()
  for (const cohort of cohorts) {
    for (const layer of cohort.layers) {
      for (const ref of layer.files) covered.add(ref.path)
    }
  }
  return files.filter((file) => !covered.has(file.path))
}

/** Side of the diff a layer's line numbers refer to for `file` (see `WalkthroughFileRef`). */
export function layerSide(file: Pick<DiffFile, 'status'>): LineSide {
  return file.status === 'removed' ? 'LEFT' : 'RIGHT'
}

export interface LayerFocus {
  /** Diff position keys (`lineThreadKey`) inside the layer's ranges for this file. */
  keys: ReadonlySet<string>
  /** First line of the first range, to scroll to; `null` for a whole-file reference. */
  first: { side: LineSide; line: number } | null
}

/** Cap on highlighted lines per file so a bogus `1-999999` range can't build a huge set. */
const MAX_HIGHLIGHT_LINES = 5_000

export function layerFocus(ref: WalkthroughFileRef, file: Pick<DiffFile, 'status'>): LayerFocus {
  const side = layerSide(file)
  const keys = new Set<string>()
  let first: LayerFocus['first'] = null
  for (const range of ref.ranges) {
    if (first === null) first = { side, line: range.start }
    for (let line = range.start; line <= range.end; line++) {
      if (keys.size >= MAX_HIGHLIGHT_LINES) break
      keys.add(lineThreadKey(line, side))
    }
  }
  return { keys, first }
}

/** `12-40, 55` style label of a file's ranges (empty for a whole-file reference). */
export function rangeLabel(ranges: readonly WalkthroughLineRange[]): string {
  return ranges.map((r) => (r.start === r.end ? String(r.start) : `${r.start}-${r.end}`)).join(', ')
}

export function rangeLineCount(ranges: readonly WalkthroughLineRange[]): number {
  return ranges.reduce((sum, r) => sum + (r.end - r.start + 1), 0)
}

/** Open comment threads that sit on any file of the layer (file-level or line-level). */
export function layerThreadCount(layer: WalkthroughLayer, threads: readonly CommentThread[]): number {
  const paths = new Set(layer.files.map((f) => f.path))
  return threads.filter((thread) => thread.path !== undefined && paths.has(thread.path)).length
}

/** Unchanged lines kept around a layer's lines when the diff shows only them. */
export const LAYER_CONTEXT_LINES = 2

/**
 * The hunks cut down to the lines a layer covers (`keys`, see `layerFocus`)
 * plus `margin` lines around them, split where the kept lines stop being
 * contiguous (each piece gets its own `@@` header). A deletion run belongs to
 * the layer when the line right before or after it does: layer ranges are
 * new-file lines, and the lines a change removed have none. Empty `keys`
 * (a whole-file reference) keeps the hunks as they are.
 */
export function layerHunks(
  hunks: readonly DiffHunk[],
  keys: ReadonlySet<string>,
  margin: number = LAYER_CONTEXT_LINES,
): DiffHunk[] {
  if (keys.size === 0) return [...hunks]
  const result: DiffHunk[] = []
  for (const hunk of hunks) {
    const lines = hunk.lines
    const inLayer = lines.map((line) => linePositions(line).some((key) => keys.has(key)))
    // Deletion runs follow their neighbours.
    for (let i = 0; i < lines.length; ) {
      if (lines[i].kind !== 'del' || inLayer[i]) {
        i++
        continue
      }
      let end = i
      while (end < lines.length && lines[end].kind === 'del') end++
      const touches = (i > 0 && inLayer[i - 1]) || (end < lines.length && inLayer[end])
      if (touches) for (let j = i; j < end; j++) inLayer[j] = true
      i = end
    }
    const keep = inLayer.map((_, i) =>
      inLayer.slice(Math.max(0, i - margin), Math.min(lines.length, i + margin + 1)).some(Boolean),
    )
    let oldNext = hunk.oldStart
    let newNext = hunk.newStart
    let piece: DiffLine[] = []
    let pieceOld = 0
    let pieceNew = 0
    const flush = (): void => {
      if (piece.length === 0) return
      const oldLines = piece.filter((line) => line.kind !== 'add').length
      const newLines = piece.filter((line) => line.kind !== 'del').length
      // A side with no lines names the line BEFORE the change (0 for a new or deleted file).
      const oldStart = oldLines === 0 ? Math.max(0, pieceOld - 1) : pieceOld
      const newStart = newLines === 0 ? Math.max(0, pieceNew - 1) : pieceNew
      result.push({
        header: '@@ -' + oldStart + ',' + oldLines + ' +' + newStart + ',' + newLines + ' @@',
        oldStart,
        oldLines,
        newStart,
        newLines,
        lines: piece,
      })
      piece = []
    }
    lines.forEach((line, i) => {
      if (keep[i]) {
        if (piece.length === 0) {
          pieceOld = oldNext
          pieceNew = newNext
        }
        piece.push(line)
      } else {
        flush()
      }
      if (line.kind !== 'add') oldNext++
      if (line.kind !== 'del') newNext++
    })
    flush()
  }
  return result
}

/**
 * Threads anchored inside a layer: on one of its files, on a line its ranges
 * cover (any line of a whole-file reference, and file-level threads).
 */
export function layerThreads(
  layer: WalkthroughLayer,
  threads: readonly CommentThread[],
): CommentThread[] {
  const byPath = new Map(layer.files.map((ref) => [ref.path, ref] as const))
  return threads.filter((thread) => {
    if (thread.path === undefined) return false
    const ref = byPath.get(thread.path)
    if (!ref) return false
    if (ref.ranges.length === 0 || thread.line === undefined) return true
    const line = thread.line
    const end = thread.lineEnd ?? line
    return ref.ranges.some((range) => line <= range.end && end >= range.start)
  })
}

/**
 * Structured review points: the short "what to verify" list of an analysis.
 *
 * The model writes them as `@@@POINT` markers (see `main/ai/prompts/
 * analyze-pr.ts` and `main/ai/stream-parser.ts`); they end up on the
 * `summary` section (`points`). Everything here is pure and shared: main
 * validates the model output with it, the renderer reads it back through
 * `reviewPointsOf`, which also derives a fallback from the "What to review"
 * bullets of analyses written before points existed.
 *
 * Model output is untrusted: every field is validated and capped, and a
 * malformed point is dropped instead of failing the analysis. `text` is
 * inline Markdown (it may carry `code`): render it with the app's Markdown
 * component, never as raw HTML.
 */
import type { DidacticSection } from './types'
import type { DraftDidacticSection } from './events'

/** `check`: something the reviewer must verify, or that may be a bug. `note`: a suggestion or context. */
export type ReviewPointKind = 'check' | 'note'

export interface ReviewPoint {
  kind: ReviewPointKind
  /** One short sentence, inline Markdown, at most `MAX_REVIEW_POINT_CHARS`. */
  text: string
  /** 1-based walkthrough layer in reading order across cohorts (`flattenLayers` index + 1). */
  layer?: number
  /** Repo-relative path of the diff the point is about. */
  path?: string
  /** NEW-file line (OLD-file for a deleted file), only with `path`. */
  line?: number
}

/**
 * What the renderer lists. `kind` is absent only for points derived from the
 * Markdown of an older analysis (no structured points): there is no way to
 * know whether a bullet was a check or a note.
 */
export type ReviewPointView = Omit<ReviewPoint, 'kind'> & { kind?: ReviewPointKind }

/** The prompt asks for 2 to 6; a few extra are tolerated, the rest dropped. */
export const MAX_REVIEW_POINTS = 8
export const MAX_REVIEW_POINT_CHARS = 280
/** Walkthroughs have at most 4 cohorts × 6 layers; anything past this is noise. */
export const MAX_REVIEW_POINT_LAYER = 99
export const MAX_REVIEW_POINT_PATH_CHARS = 300
const MAX_LINE = 1_000_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** C0/C1 controls and the bidi overrides/isolates that can disguise text. */
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g

/** Plain one-line text: controls removed, whitespace collapsed, capped with an ellipsis. */
export function cleanPointText(raw: string, max = MAX_REVIEW_POINT_CHARS): string {
  const text = raw.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  return text.slice(0, max - 1).trimEnd() + '…'
}

/** A small positive layer number (`"2"` or `2`), or `undefined`. */
export function parseLayerNumber(raw: unknown): number | undefined {
  const n =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && /^\d{1,3}$/.test(raw.trim())
        ? Number(raw.trim())
        : NaN
  return Number.isInteger(n) && n >= 1 && n <= MAX_REVIEW_POINT_LAYER ? n : undefined
}

/** A positive line number, or `undefined`. */
function parseLine(raw: unknown): number | undefined {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d{1,7}$/.test(raw) ? Number(raw) : NaN
  return Number.isInteger(n) && n >= 1 && n <= MAX_LINE ? n : undefined
}

/**
 * A repo-relative path as a diff names it, or `undefined`: no absolute or
 * home paths, no `..` segments, no backslashes, no URLs, no controls.
 */
export function parsePointPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const path = raw.trim()
  if (path.length === 0 || path.length > MAX_REVIEW_POINT_PATH_CHARS) return undefined
  if (path !== path.replace(CONTROL_RE, '')) return undefined
  if (/^[/~]/.test(path) || path.includes('\\') || path.includes('://') || /^[a-z]:/i.test(path)) return undefined
  if (path.split('/').some((segment) => segment === '..' || segment === '')) return undefined
  return path
}

/** `path`, `path:42` or `path:42-50` (the range start is kept). */
export function parsePointAt(raw: string): { path?: string; line?: number } {
  const match = /^(.*):(\d+)(?:-\d+)?$/.exec(raw.trim())
  const path = parsePointPath(match ? match[1] : raw)
  if (path === undefined) return {}
  const line = match ? parseLine(match[2]) : undefined
  return line === undefined ? { path } : { path, line }
}

/** A validated point, or `null` (unknown kind or empty text). Bad optional fields are left out. */
export function mapReviewPoint(raw: unknown): ReviewPoint | null {
  if (!isRecord(raw)) return null
  if (raw.kind !== 'check' && raw.kind !== 'note') return null
  if (typeof raw.text !== 'string') return null
  const text = cleanPointText(raw.text)
  if (text.length === 0) return null
  const point: ReviewPoint = { kind: raw.kind, text }
  const layer = parseLayerNumber(raw.layer)
  if (layer !== undefined) point.layer = layer
  const path = parsePointPath(raw.path)
  if (path !== undefined) {
    point.path = path
    const line = parseLine(raw.line)
    if (line !== undefined) point.line = line
  }
  return point
}

/** Every valid point of a list, in order, at most `MAX_REVIEW_POINTS`. */
export function mapReviewPoints(raw: unknown): ReviewPoint[] {
  if (!Array.isArray(raw)) return []
  const points: ReviewPoint[] = []
  for (const item of raw) {
    const point = mapReviewPoint(item)
    if (point) points.push(point)
    if (points.length >= MAX_REVIEW_POINTS) break
  }
  return points
}

/** The heading line of the review list in older summaries (`**What to review:**`, `### Qué revisar`). */
const REVIEW_HEADING_RE =
  /^\s{0,3}(?:#{1,6}\s+)?(?:\*\*|__)?\s*(?:what to review|what to check|qu[eé] revisar)\b[^\n]*$/i
const BULLET_RE = /^\s{0,3}(?:[-*+]|\d{1,2}[.)])\s+(.*)$/

/** Where the review list of a summary's Markdown starts and ends (line indexes), or `null`. */
function findReviewList(lines: readonly string[]): { start: number; end: number; bullets: string[] } | null {
  const start = lines.findIndex((line) => REVIEW_HEADING_RE.test(line))
  if (start < 0) return null
  const bullets: string[] = []
  let end = start + 1
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]
    const bullet = BULLET_RE.exec(line)
    if (bullet) {
      bullets.push(bullet[1])
      end = i + 1
      continue
    }
    if (line.trim().length === 0) {
      // Blank lines between the heading and the list, or inside a loose list.
      continue
    }
    if (bullets.length > 0 && /^\s+\S/.test(line)) {
      // An indented continuation of the previous bullet.
      bullets[bullets.length - 1] += ' ' + line.trim()
      end = i + 1
      continue
    }
    break
  }
  return bullets.length > 0 ? { start, end, bullets } : null
}

/**
 * The "What to review" bullets of an older summary as kind-less points (no
 * layer or path either: the Markdown does not say). Empty when there is no
 * such list.
 */
export function reviewPointsFromMarkdown(markdown: string): ReviewPointView[] {
  const list = findReviewList(markdown.split('\n'))
  if (!list) return []
  return list.bullets
    .map((bullet) => cleanPointText(bullet))
    .filter((text) => text.length > 0)
    .slice(0, MAX_REVIEW_POINTS)
    .map((text) => ({ text }))
}

/**
 * The summary Markdown without its "What to review" list, for a view that
 * already lists the points (an older analysis, or a model that wrote both).
 * Unchanged when there is no such list.
 */
export function summaryWithoutReviewList(markdown: string): string {
  const lines = markdown.split('\n')
  const list = findReviewList(lines)
  if (!list) return markdown
  return [...lines.slice(0, list.start), ...lines.slice(list.end)].join('\n').trimEnd()
}

type AnySection = DidacticSection | DraftDidacticSection

/**
 * The review points of a final or streaming analysis: the structured points
 * of its summary when it has any, else the bullets under "What to review" of
 * the summary's Markdown (older analyses), else none.
 */
export function reviewPointsOf(
  source: { sections: readonly AnySection[] } | readonly AnySection[],
): ReviewPointView[] {
  const sections: readonly AnySection[] = Array.isArray(source)
    ? source
    : (source as { sections: readonly AnySection[] }).sections
  const summary = sections.find((section) => section.kind === 'summary')
  if (!summary || summary.kind !== 'summary') return []
  if (summary.points && summary.points.length > 0) return summary.points
  return reviewPointsFromMarkdown(summary.markdown)
}

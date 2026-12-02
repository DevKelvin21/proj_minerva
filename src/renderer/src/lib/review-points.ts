/**
 * Review points of the Overview: what the AI asks the reviewer to check.
 * The analysis does not carry structured points yet, so they are read from
 * the summary's "What to review" bullets; the shape already has room for the
 * structured ones (kind, layer, file and line) so they can plug in as is.
 * Pure, no React.
 */
import type { LayerRef } from './walkthrough'

export type ReviewPointKind = 'check' | 'note'

export interface ReviewPoint {
  /** Markdown of the point (one bullet). */
  text: string
  /** `check` = something to verify, `note` = context; absent = unknown (bullets). */
  kind?: ReviewPointKind
  /** The walkthrough layer the point is about, when known. */
  layer?: LayerRef
  path?: string
  line?: number
}

/**
 * Heading of the "what to review" block in the summary, in the languages the
 * analysis is written in: a markdown heading or a bold line, any case,
 * optional trailing colon.
 */
const HEADING_RE =
  /^\s*(?:#{1,6}\s*|\*\*|__)?\s*(what to review|things to review|review points|qué revisar|que revisar|puntos de revisión|puntos a revisar)\s*:?\s*(?:\*\*|__)?\s*:?\s*$/i
const BULLET_RE = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/
/** A bullet's continuation line (indented, not a new bullet). */
const CONTINUATION_RE = /^\s{2,}\S/

export interface SummaryReviewPoints {
  points: ReviewPoint[]
  /** The summary without the extracted block (what the Summary card shows). */
  rest: string
}

/** The "What to review" bullets of a summary, and the summary without them. */
export function extractReviewPoints(markdown: string): SummaryReviewPoints {
  const lines = markdown.split('\n')
  const start = lines.findIndex((line) => HEADING_RE.test(line))
  if (start < 0) return { points: [], rest: markdown }

  const points: ReviewPoint[] = []
  let end = start + 1
  let sawBullet = false
  for (; end < lines.length; end++) {
    const line = lines[end]
    const bullet = BULLET_RE.exec(line)
    if (bullet) {
      points.push({ text: bullet[1].trim() })
      sawBullet = true
      continue
    }
    if (line.trim() === '') {
      // Blank lines between bullets are fine; one after the list ends it.
      const next = lines.slice(end + 1).find((l) => l.trim() !== '')
      if (sawBullet && (next === undefined || !BULLET_RE.test(next))) break
      continue
    }
    if (sawBullet && CONTINUATION_RE.test(line) && points.length > 0) {
      points[points.length - 1].text += ' ' + line.trim()
      continue
    }
    break
  }
  if (points.length === 0) return { points: [], rest: markdown }
  const rest = [...lines.slice(0, start), ...lines.slice(end)].join('\n').replace(/\n{3,}/g, '\n\n')
  return { points, rest: rest.trim() }
}

/** How many points of each kind (unknown kinds count in neither). */
export function countReviewPoints(points: readonly ReviewPoint[]): Record<ReviewPointKind, number> {
  const counts: Record<ReviewPointKind, number> = { check: 0, note: 0 }
  for (const point of points) if (point.kind) counts[point.kind] += 1
  return counts
}

/**
 * A layer's explanation broken into its parts for the context panel: its
 * bullets when it has any (each with the lines that continue it), else its
 * paragraphs. Headings stay with the part that follows them.
 */
export function explanationParts(markdown: string): string[] {
  const lines = markdown.split('\n')
  if (lines.some((line) => BULLET_RE.test(line))) {
    const parts: string[] = []
    const lead: string[] = []
    for (const line of lines) {
      const bullet = BULLET_RE.exec(line)
      if (bullet) parts.push(bullet[1].trim())
      else if (parts.length > 0 && line.trim() !== '' && CONTINUATION_RE.test(line))
        parts[parts.length - 1] += ' ' + line.trim()
      else if (line.trim() !== '' && parts.length === 0) lead.push(line)
      else if (line.trim() !== '') parts.push(line.trim())
    }
    return lead.length > 0 ? [lead.join('\n').trim(), ...parts] : parts
  }
  return markdown
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => block !== '')
}

/**
 * The first paragraph of a markdown text without its headings: the lede the
 * Overview shows under the PR title. Empty when there is none.
 */
export function leadParagraph(markdown: string): string {
  const blocks = markdown
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => block !== '' && !/^#{1,6}\s/.test(block) && !BULLET_RE.test(block.split('\n')[0]))
  return blocks[0] ?? ''
}

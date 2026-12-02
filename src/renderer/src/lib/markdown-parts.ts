/**
 * Small cuts of model-written Markdown for the review layout: the Overview's
 * lede and a layer's explanation broken into parts. The review points
 * themselves come from `shared/review-points.ts` (`reviewPointsOf`). Pure.
 */

const BULLET_RE = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/
/** A bullet's continuation line (indented, not a new bullet). */
const CONTINUATION_RE = /^\s{2,}\S/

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

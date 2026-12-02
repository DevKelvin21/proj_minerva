/**
 * A deliberately large mock PR for performance work: shopwave/web#250, 81
 * files and ~16k diff lines (one of them a 4,000-line generated file). Only served when `MINERVA_MOCK_LARGE_PR=1` (see
 * `mock-service.ts`), so the default mock universe the e2e suite counts on
 * stays exactly as it is. The patches are generated, valid unified diffs of
 * TypeScript so syntax highlighting does real work.
 */
import type { DiffFile, PullRequestDetail, UserRef } from '../../../shared/types'
import { prWebUrl } from '../../../shared/scm'
import { githubRepo } from '../../../shared/scm-guards'
import type { PrFixture } from './fixtures'

export const LARGE_PR_NUMBER = 250
const FILE_COUNT = 80

const author: UserRef = {
  login: 'dkumar',
  avatarUrl: 'https://avatars.githubusercontent.com/u/1005?v=4',
}

/** One ~40-line TypeScript block, varied by `seed` so lines are not all identical. */
function codeBlock(name: string, seed: number): string[] {
  return [
    'import { tokens, type Token } from "@shopwave/design-tokens"',
    'import type { CSSProperties } from "react"',
    '',
    '/** ' + name + ': maps the legacy palette onto design tokens (block ' + seed + '). */',
    'export interface ' + name + 'Props {',
    '  variant: "primary" | "secondary" | "ghost"',
    '  size?: "sm" | "md" | "lg"',
    '  disabled?: boolean',
    '  onSelect?: (value: number) => void',
    '}',
    '',
    'const SIZES: Record<NonNullable<' + name + 'Props["size"]>, number> = {',
    '  sm: ' + (8 + (seed % 4)) + ',',
    '  md: ' + (12 + (seed % 5)) + ',',
    '  lg: ' + (16 + (seed % 6)) + ',',
    '}',
    '',
    'export function ' +
      name.charAt(0).toLowerCase() +
      name.slice(1) +
      'Style(props: ' +
      name +
      'Props): CSSProperties {',
    '  const token: Token = tokens.color[props.variant]',
    '  const padding = SIZES[props.size ?? "md"]',
    '  // Disabled controls keep their layout but drop to the muted token.',
    '  if (props.disabled) {',
    '    return { color: tokens.color.muted, padding, opacity: 0.6 }',
    '  }',
    '  return {',
    '    color: token.foreground,',
    '    background: token.background,',
    '    borderRadius: tokens.radius.md + ' + (seed % 3) + ',',
    '    padding: padding + "px " + padding * 2 + "px",',
    '    transition: "background 120ms ease-out",',
    '  }',
    '}',
    '',
    'export const ' + name.toUpperCase() + '_VARIANTS = ["primary", "secondary", "ghost"] as const',
    '',
    'export function is' + name + 'Variant(value: string): value is ' + name + 'Props["variant"] {',
    '  return (' + name.toUpperCase() + '_VARIANTS as readonly string[]).includes(value)',
    '}',
    '',
  ]
}

function largeFile(index: number): DiffFile {
  const name = 'Widget' + index
  const path = 'src/design-system/widgets/' + name + '.tsx'
  if (index % 4 === 0) {
    // A new file: 4 blocks (~160 lines), all added.
    const lines = [0, 1, 2, 3].flatMap((b) => codeBlock(name + 'Part' + b, index * 7 + b))
    return {
      path,
      status: 'added',
      additions: lines.length,
      deletions: 0,
      isBinary: false,
      patch: '@@ -0,0 +1,' + lines.length + ' @@\n' + lines.map((l) => '+' + l).join('\n'),
    }
  }
  // A modified file: 3 hunks, each rewriting a block with context around it.
  const hunks: string[] = []
  let additions = 0
  let deletions = 0
  let oldStart = 1
  let newStart = 1
  for (let h = 0; h < 3; h++) {
    const before = codeBlock(name + 'Legacy' + h, index * 5 + h)
    const after = codeBlock(name + 'V2' + h, index * 5 + h + 1)
    const context = before.slice(0, 3)
    const removed = before.slice(3)
    const added = after.slice(3)
    const oldLen = context.length + removed.length
    const newLen = context.length + added.length
    hunks.push(
      '@@ -' +
        oldStart +
        ',' +
        oldLen +
        ' +' +
        newStart +
        ',' +
        newLen +
        ' @@\n' +
        [
          ...context.map((l) => ' ' + l),
          ...removed.map((l) => '-' + l),
          ...added.map((l) => '+' + l),
        ].join('\n'),
    )
    additions += added.length
    deletions += removed.length
    oldStart += oldLen + 20
    newStart += newLen + 20
  }
  return {
    path,
    status: 'modified',
    additions,
    deletions,
    isBinary: false,
    patch: hunks.join('\n'),
  }
}

/** One huge generated file (4,000 added lines), the worst case for a single diff. */
function generatedTokensFile(): DiffFile {
  const lines: string[] = ['export const GENERATED_TOKENS = {']
  for (let i = 0; i < 3998; i++) {
    lines.push(
      '  "color-' +
        i +
        '": { value: "#' +
        ((i * 2654435761) % 0xffffff).toString(16).padStart(6, '0') +
        '", weight: ' +
        (i % 9) +
        ' }, // swatch ' +
        i,
    )
  }
  lines.push('} as const')
  return {
    path: 'src/design-system/tokens/generated-tokens.ts',
    status: 'added',
    additions: lines.length,
    deletions: 0,
    isBinary: false,
    patch: '@@ -0,0 +1,' + lines.length + ' @@\n' + lines.map((l) => '+' + l).join('\n'),
  }
}

export function largePrFixture(): PrFixture {
  const repo = githubRepo('shopwave', 'web')
  const files = [
    generatedTokensFile(),
    ...Array.from({ length: FILE_COUNT }, (_, i) => largeFile(i + 1)),
  ]
  const detail: PullRequestDetail = {
    id: 'shopwave/web#' + LARGE_PR_NUMBER,
    number: LARGE_PR_NUMBER,
    title: 'Migrate every widget to design tokens',
    author,
    repo,
    state: 'open',
    isDraft: false,
    createdAt: '2026-07-01T09:00:00.000Z',
    updatedAt: '2026-07-04T09:00:00.000Z',
    headRef: 'chore/design-tokens',
    baseRef: 'main',
    webUrl: prWebUrl(repo, LARGE_PR_NUMBER),
    headSha: 'e250e250e250e250e250e250e250e250e250e250',
    commentCount: 0,
    reviewDecision: 'review_required',
    ciStatus: 'success',
    additions: files.reduce((sum, f) => sum + f.additions, 0),
    deletions: files.reduce((sum, f) => sum + f.deletions, 0),
    changedFiles: files.length,
    bodyMarkdown: 'Large generated PR for performance measurements (`MINERVA_MOCK_LARGE_PR=1`).',
    labels: [{ name: 'refactor', color: '64748b' }],
    reviewers: [],
    commits: 12,
  }
  return { detail, files, threads: [] }
}

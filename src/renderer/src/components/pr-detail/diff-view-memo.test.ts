import { describe, expect, it } from 'vitest'
import { sameDiffViewProps } from './diff-view-memo'

type Props = Parameters<typeof sameDiffViewProps>[0] & Record<string, unknown>

const base = {
  file: { path: 'a.ts', status: 'modified', additions: 1, deletions: 0, isBinary: false },
  mode: 'split',
  onModeChange: () => {},
  wordWrap: false,
  onToggleWordWrap: () => {},
  repo: { provider: 'github', owner: 'o', name: 'r', fullName: 'o/r' },
  number: 1,
  threads: [],
  reloadThreads: async () => [],
  layerFocus: undefined,
  linesOnly: false,
} as unknown as Props

describe('sameDiffViewProps', () => {
  it('skips a render when only a fresh but equal layer focus arrives', () => {
    const a = {
      ...base,
      layerFocus: { keys: new Set(['R:1']), first: { side: 'RIGHT', line: 1 }, token: 2 },
    } as Props
    const b = {
      ...base,
      layerFocus: { keys: new Set(['R:1']), first: { side: 'RIGHT', line: 1 }, token: 2 },
    } as Props
    expect(sameDiffViewProps(a, b)).toBe(true)
  })

  it('renders when the layer is picked again, the lines filter flips, or any other prop changes', () => {
    const focus = (token: number) => ({ keys: new Set<string>(), first: null, token })
    expect(
      sameDiffViewProps({ ...base, layerFocus: focus(1) }, { ...base, layerFocus: focus(2) }),
    ).toBe(false)
    expect(
      sameDiffViewProps(
        { ...base, layerFocus: { keys: new Set(['R:1']), first: null, token: 1 } },
        { ...base, layerFocus: { keys: new Set(['R:2']), first: null, token: 1 } },
      ),
    ).toBe(false)
    expect(sameDiffViewProps(base, { ...base, linesOnly: true })).toBe(false)
    expect(sameDiffViewProps(base, { ...base, threads: [] })).toBe(false)
    expect(sameDiffViewProps(base, { ...base, wordWrap: true })).toBe(false)
    expect(sameDiffViewProps(base, { ...base })).toBe(true)
  })
})

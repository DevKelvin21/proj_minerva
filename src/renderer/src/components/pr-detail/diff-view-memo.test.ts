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
  fileTreeToggle: undefined,
  layerFocus: undefined,
  banner: null,
} as unknown as Props

describe('sameDiffViewProps', () => {
  it('skips a render when only fresh but equal toggle and focus objects arrive', () => {
    const a = {
      ...base,
      fileTreeToggle: { open: false, count: 3, onToggle: () => {} },
      layerFocus: { keys: new Set(['R:1']), first: { side: 'RIGHT', line: 1 }, token: 2 },
    } as Props
    const b = {
      ...base,
      fileTreeToggle: { open: false, count: 3, onToggle: () => {} },
      layerFocus: { keys: new Set(['R:1']), first: { side: 'RIGHT', line: 1 }, token: 2 },
    } as Props
    expect(sameDiffViewProps(a, b)).toBe(true)
  })

  it('renders when the drawer opens, the layer is picked again, or any other prop changes', () => {
    const toggle = (open: boolean) => ({ open, count: 3, onToggle: () => {} })
    expect(
      sameDiffViewProps(
        { ...base, fileTreeToggle: toggle(false) },
        { ...base, fileTreeToggle: toggle(true) },
      ),
    ).toBe(false)
    const focus = (token: number) => ({ keys: new Set<string>(), first: null, token })
    expect(
      sameDiffViewProps({ ...base, layerFocus: focus(1) }, { ...base, layerFocus: focus(2) }),
    ).toBe(false)
    expect(sameDiffViewProps(base, { ...base, threads: [] })).toBe(false)
    expect(sameDiffViewProps(base, { ...base, wordWrap: true })).toBe(false)
    expect(sameDiffViewProps(base, { ...base })).toBe(true)
  })
})

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '../ui/Icon'
import { icons } from '../ui/icons'
import { prKey } from '../../../../shared/scm'
import type { CommentThread, DiffFile, RepoRef } from '../../../../shared/types'
import type { DiffViewMode } from '../../stores/app-store'
import { useAppStore } from '../../stores/app-store'
import { parsePatch } from '../../lib/diff-parser'
import { indexLineThreads, lineThreadKey, threadSide, type LineSide } from '../../lib/line-threads'
import { diffSide, lineContextItem } from '../../lib/chat-context'
import { useChatStore } from '../../stores/chat-store'
import type { ChatContextItem } from '../../../../shared/chat'
import {
  autoRevealRanges,
  buildDiffSections,
  classifyAnchor,
  expandRange,
  type DiffSection,
  type HiddenGap,
  type LineRange,
} from '../../lib/expand-context'
import {
  linePositions,
  threadRangeKeys,
  unplacedThreads,
  type DiffThreadsModel,
} from '../../lib/diff-threads'
import { useElementWidthClass } from '../../hooks/use-element-width'
import { useFileLines } from '../../hooks/use-file-content'
import { useThreadActions } from '../../hooks/thread-actions'
import { SPLIT_DIFF_MIN_WIDTH } from '../../lib/layout'
import { noPatchMessage } from '../../lib/scm-labels'
import { useLineHighlights } from '../../hooks/use-line-highlights'
import { layerHunks, type LayerFocus } from '../../lib/walkthrough'
import { sameDiffViewProps } from './diff-view-memo'
import { DiffToolbar } from './DiffToolbar'
import { SplitDiff } from './SplitDiff'
import { InlineDiff } from './InlineDiff'
import { InlineThreadCard } from './InlineThreadCard'
import type { ChatLineBinding, LineComposerBinding, LinePosition } from './diff-body'

const EMPTY_KEYS: ReadonlySet<string> = new Set()

/** Toolbar compaction threshold (px of the diff panel). */
const COMPACT_TOOLBAR_WIDTH = 520

/** The only widths the diff cares about: under the toolbar's and split's thresholds. */
function diffWidthClass(width: number): { compact: boolean; tooNarrowForSplit: boolean } {
  return width < COMPACT_TOOLBAR_WIDTH
    ? COMPACT_NARROW
    : width < SPLIT_DIFF_MIN_WIDTH
      ? NARROW
      : WIDE
}
const COMPACT_NARROW = { compact: true, tooNarrowForSplit: true }
const NARROW = { compact: false, tooNarrowForSplit: true }
const WIDE = { compact: false, tooNarrowForSplit: false }
const NO_HEAD_LINES: readonly string[] = []
const NO_ITEMS: ChatContextItem[] = []

interface DiffViewProps {
  file: DiffFile
  mode: DiffViewMode
  onModeChange: (mode: DiffViewMode) => void
  wordWrap: boolean
  onToggleWordWrap: () => void
  repo: RepoRef
  number: number
  /** Every thread of the PR; filtered here to this file's. */
  threads: CommentThread[]
  reloadThreads: () => Promise<CommentThread[]>
  /**
   * Walkthrough layer on screen in THIS file (the layer view): its lines get
   * a marker and the diff scrolls to the first one. `token` bumps every time
   * the reviewer picks a layer or file again, so re-picking the same layer
   * scrolls again.
   */
  layerFocus?: LayerFocus & { token: number }
  /**
   * With `layerFocus`: show only the lines the layer covers (plus a little
   * context, `layerHunks`) instead of the whole file's diff. A whole-file
   * reference (no ranges) shows everything either way.
   */
  linesOnly?: boolean
}

/**
 * Main panel: toolbar + diff (split or inline) of the selected file, with its
 * comment threads always next to the code they talk about.
 *
 * Expand context: hidden lines (before, between and after hunks) come from
 * the head file (`scm:getFileContent`), fetched on the first expand click, or
 * right away when a thread sits on a hidden line: those lines are revealed
 * automatically (`autoRevealRanges`) so the thread shows in place. Threads no
 * row can host (file-level, past the end of the file, or the file could not
 * be fetched) render above the diff with a code excerpt.
 *
 * F16/T86 — `effectiveMode`: under `SPLIT_DIFF_MIN_WIDTH` (560px of REAL panel)
 * split is unreadable, so inline renders even if split is the saved
 * preference. The preference is not overwritten in the store.
 *
 * Mounted with `key={file.path}`: expanded ranges and hidden threads reset per file.
 *
 * Memoized (`sameDiffViewProps`): the review re-renders on every analysis
 * progress push (the shared analysis) and on every pixel of a panel drag,
 * and re-rendering a 4,000-line diff each time froze the window
 * (docs/perf-2026-12.md).
 */
export const DiffView = memo(function DiffView({
  file,
  mode,
  onModeChange,
  wordWrap,
  onToggleWordWrap,
  repo,
  number,
  threads,
  reloadThreads,
  layerFocus,
  linesOnly = false,
}: DiffViewProps): React.JSX.Element {
  const { t } = useTranslation()
  const actions = useThreadActions()
  const { ref, value: widthClass } = useElementWidthClass<
    HTMLElement,
    ReturnType<typeof diffWidthClass>
  >(diffWidthClass)
  const scrollRef = useRef<HTMLDivElement>(null)
  const splitTooNarrow = widthClass?.tooNarrowForSplit ?? false
  const effectiveMode: DiffViewMode = mode === 'split' && splitTooNarrow ? 'inline' : mode
  const hunks = useMemo(() => parsePatch(file.patch ?? ''), [file.patch])
  const { getTokens } = useLineHighlights(file.path, file.patch)
  // The layer view's "only the lines this layer covers": the hunks cut down
  // to the layer's lines. `layerFocus` is a fresh object per parent render,
  // so the cut is keyed on its keys' content.
  const layerKeys = layerFocus?.keys ?? EMPTY_KEYS
  const onlyKeysSignature = linesOnly && layerKeys.size > 0 ? [...layerKeys].join('|') : ''
  const onlyKeys = useMemo(
    () => (onlyKeysSignature === '' ? null : new Set(onlyKeysSignature.split('|'))),
    [onlyKeysSignature],
  )
  const shownHunks = useMemo(
    () => (onlyKeys ? layerHunks(hunks, onlyKeys) : hunks),
    [hunks, onlyKeys],
  )

  const [userRanges, setUserRanges] = useState<LineRange[]>([])
  const [wantContent, setWantContent] = useState(false)
  const [hiddenKeys, setHiddenKeys] = useState<ReadonlySet<string>>(() => new Set())

  const expandedThreadId = useAppStore((s) => s.expandedThreadId)
  const setExpandedThreadId = useAppStore((s) => s.setExpandedThreadId)
  const pendingThreadFocus = useAppStore((s) => s.pendingThreadFocus)
  const clearPendingThreadFocus = useAppStore((s) => s.clearPendingThreadFocus)
  const pendingLineFocus = useAppStore((s) => s.pendingLineFocus)
  const clearPendingLineFocus = useAppStore((s) => s.clearPendingLineFocus)
  const lineComposer = useAppStore((s) => s.lineComposer)
  const openLineComposer = useAppStore((s) => s.openLineComposer)
  const closeLineComposer = useAppStore((s) => s.closeLineComposer)
  const openAskPanel = useAppStore((s) => s.openAskPanel)
  const [noteTarget, setNoteTarget] = useState<LinePosition | null>(null)

  const fileThreads = useMemo(
    () => threads.filter((t) => t.path === file.path),
    [threads, file.path],
  )
  const lineThreads = useMemo(() => fileThreads.filter((t) => t.line !== undefined), [fileThreads])
  const byPosition = useMemo(() => indexLineThreads(threads, file.path), [threads, file.path])

  const hasDiff = !file.isBinary && Boolean(file.patch) && hunks.length > 0
  // Cut down to a layer's lines, the gaps between pieces hold changed lines:
  // revealing them from the head file would show them as unchanged.
  const canExpand = hasDiff && file.status !== 'removed' && onlyKeys === null
  const threadsInHiddenLines = useMemo(
    () =>
      canExpand &&
      lineThreads.some(
        (t) => classifyAnchor(hunks, t.line!, threadSide(t), null).placement === 'gap',
      ),
    [canExpand, lineThreads, hunks],
  )
  const head = useFileLines(
    canExpand && (wantContent || threadsInHiddenLines)
      ? { repo, number, headSha: actions.headSha, path: file.path, side: 'head' }
      : null,
  )
  // A deleted file's new side is empty (known without a fetch), so its diff
  // has no "more lines below" to offer.
  const headLines =
    file.status === 'removed' ? NO_HEAD_LINES : head.status === 'ready' ? head.lines : null

  const sections = useMemo((): DiffSection[] => {
    if (onlyKeys) {
      return shownHunks.map((hunk, index) => ({
        type: 'hunk',
        key: 'layer-' + index,
        hunkIndex: index,
        hunk,
      }))
    }
    const auto = headLines
      ? autoRevealRanges(
          hunks,
          lineThreads.map((t) => ({ line: t.line!, lineEnd: t.lineEnd, side: threadSide(t) })),
          headLines.length,
        )
      : []
    return buildDiffSections(hunks, headLines, [...userRanges, ...auto])
  }, [onlyKeys, shownHunks, hunks, headLines, lineThreads, userRanges])

  const visibleKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const section of sections) {
      const lines =
        section.type === 'hunk'
          ? section.hunk.lines
          : section.type === 'context'
            ? section.lines
            : []
      for (const line of lines) for (const key of linePositions(line)) keys.add(key)
    }
    return keys
  }, [sections])

  // Showing only a layer's lines, the threads elsewhere in the file belong to
  // the whole-file view, not above this one; file-level threads stay.
  const unplaced = useMemo(
    () =>
      unplacedThreads(fileThreads, visibleKeys).filter(
        (thread) => onlyKeys === null || thread.line === undefined,
      ),
    [fileThreads, visibleKeys, onlyKeys],
  )
  const placingThreads = head.status === 'loading'

  const toggleHidden = useCallback((key: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const model: DiffThreadsModel = useMemo(() => {
    const focused = lineThreads.find((t) => t.id === expandedThreadId)
    return {
      byPosition,
      hiddenKeys,
      toggleHidden,
      focusedThreadId: expandedThreadId,
      rangeKeys: threadRangeKeys(lineThreads),
      focusedKeys: focused ? threadRangeKeys([focused]) : new Set<string>(),
    }
  }, [byPosition, hiddenKeys, toggleHidden, expandedThreadId, lineThreads])

  // The old side's lines belong to the file as it was (its previous path
  // when renamed), the new side's to the PR head: chat chips and the comment
  // composer name the file of their side.
  const pr = prKey(repo, number)
  const oldPath = file.previousPath ?? file.path
  const draftItems = useChatStore((s) => s.drafts[pr]?.items ?? NO_ITEMS)
  const addContextItem = useChatStore((s) => s.addContextItem)

  const chat: ChatLineBinding = useMemo(() => {
    const pathOf = (side: LineSide): string => (side === 'LEFT' ? oldPath : file.path)
    const notes = new Map<string, string>()
    for (const item of draftItems) {
      if (item.kind !== 'line') continue
      const side = diffSide(item.side)
      if (item.path === pathOf(side)) notes.set(lineThreadKey(item.line, side), item.note)
    }
    // Closing the note input (Esc, ×, or the line went in the chat) hands
    // focus back to the sparkle that opened it, so the keyboard stays on the row.
    const closeNote = (): void => {
      if (noteTarget) {
        const key = lineThreadKey(noteTarget.line, noteTarget.side)
        scrollRef.current?.querySelector<HTMLElement>(`[data-line-chat="${key}"]`)?.focus()
      }
      setNoteTarget(null)
    }
    return {
      pendingLines: new Set(notes.keys()),
      noteTarget,
      openNote: (side, line) => setNoteTarget({ side, line }),
      closeNote,
      noteFor: (side, line) => notes.get(lineThreadKey(line, side)),
      addLine: (side, line, code, note) => {
        const added = addContextItem(
          pr,
          lineContextItem({ path: pathOf(side), side, line, code, note }),
        )
        if (added) {
          closeNote()
          openAskPanel(true)
        }
        return added
      },
    }
  }, [draftItems, noteTarget, oldPath, file.path, addContextItem, pr, openAskPanel])

  const composer: LineComposerBinding = useMemo(() => {
    const pathOf = (side: LineSide): string => (side === 'LEFT' ? oldPath : file.path)
    const here =
      lineComposer &&
      (lineComposer.path === pathOf(lineComposer.side) || lineComposer.path === file.path)
    return {
      target: here ? lineComposer : null,
      open: (side, line) => openLineComposer({ path: pathOf(side), side, line }),
      close: closeLineComposer,
    }
  }, [lineComposer, oldPath, file.path, openLineComposer, closeLineComposer])

  // Arriving from the Comments view or a `path:line` chip: scroll to the
  // thread once its row exists. While the file is still being fetched to
  // reveal hidden lines, wait (the effect re-runs when it lands).
  useEffect(() => {
    if (!pendingThreadFocus || pendingThreadFocus.path !== file.path) return
    const el = document.getElementById(`thread-${pendingThreadFocus.threadId}`)
    if (!el && head.status === 'loading') return
    // Not among this file's threads yet: they are being refetched (the
    // activity inbox reopened the PR for a newer comment). Wait for them.
    if (!el && !lineThreads.some((thread) => thread.id === pendingThreadFocus.threadId)) return
    el?.scrollIntoView({ block: 'center' })
    clearPendingThreadFocus()
  }, [pendingThreadFocus, file.path, head.status, sections, lineThreads, clearPendingThreadFocus])

  // Scroll to the first line of the active layer's range in this file (its
  // row carries `data-new-line`/`data-old-line`). A line hidden in a collapsed
  // gap has no row yet: nothing to scroll to, the marker shows once expanded.
  const layerFirst = layerFocus?.first ?? null
  const layerToken = layerFocus?.token ?? 0
  useEffect(() => {
    if (!layerFirst || !scrollRef.current) return
    const attr = layerFirst.side === 'LEFT' ? 'data-old-line' : 'data-new-line'
    const el = scrollRef.current.querySelector(`[${attr}="${layerFirst.line}"]`)
    el?.scrollIntoView({ block: 'center' })
    // `layerToken` is the "scroll again" signal, not a value this effect reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerFirst?.side, layerFirst?.line, layerToken, sections])

  // Arriving from a chat chip or "Use as comment": scroll to the line once
  // its row exists (after the layer scroll above, so this one wins). A line
  // in a collapsed gap has no row: nothing to scroll to.
  useEffect(() => {
    if (!pendingLineFocus || !scrollRef.current) return
    if (pendingLineFocus.path !== file.path && pendingLineFocus.path !== oldPath) return
    const attr = pendingLineFocus.side === 'LEFT' ? 'data-old-line' : 'data-new-line'
    const el = scrollRef.current.querySelector(`[${attr}="${pendingLineFocus.line}"]`)
    if (!el && head.status === 'loading') return
    el?.scrollIntoView({ block: 'center' })
    clearPendingLineFocus()
  }, [pendingLineFocus, file.path, oldPath, head.status, sections, clearPendingLineFocus])

  function handleExpand(gap: HiddenGap, direction: 'up' | 'down' | 'all'): void {
    setUserRanges((prev) => [...prev, expandRange(gap, direction)])
    setWantContent(true)
  }

  async function handleCreateThread(
    line: number,
    side: LineSide,
    bodyMarkdown: string,
  ): Promise<void> {
    const comment = await window.minerva.scm.postComment({
      repo,
      number,
      bodyMarkdown,
      path: file.path,
      line,
      side,
    })
    const refreshed = await reloadThreads()
    const created = refreshed.find(
      (t) =>
        t.isLineThread &&
        t.path === file.path &&
        t.line === line &&
        t.comments.some((c) => c.id === comment.id),
    )
    if (created) setExpandedThreadId(created.id)
  }

  const unplacedBlock =
    unplaced.length > 0 ? (
      <div
        data-testid="unplaced-threads"
        className="flex flex-col gap-2 border-b border-border bg-panel/40 p-2"
      >
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <Icon icon={icons.commentWarning} size="sm" className="shrink-0" />
          {placingThreads
            ? t('prDetail.diff.loadingUnplaced', { count: unplaced.length })
            : head.status === 'error'
              ? t('prDetail.diff.unplacedLoadError', { error: head.error })
              : t('prDetail.diff.unplaced', { count: unplaced.length })}
        </p>
        {!placingThreads &&
          unplaced.map((thread) => (
            <InlineThreadCard
              key={thread.id}
              thread={thread}
              placement="above"
              highlighted={thread.id === expandedThreadId}
            />
          ))}
      </div>
    ) : null

  const bodyProps = {
    sections,
    hunkCount: shownHunks.length,
    wordWrap,
    getTokens,
    threads: model,
    layerKeys,
    expander: {
      loading: head.status === 'loading',
      error:
        head.status === 'error'
          ? head.error
          : head.status === 'unavailable'
            ? t(`prDetail.fileContent.${head.reason}`)
            : null,
      onExpand: handleExpand,
    },
    onCreateThread: handleCreateThread,
    composer,
    chat,
  }

  return (
    <section ref={ref} className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <DiffToolbar
        file={file}
        mode={effectiveMode}
        onModeChange={onModeChange}
        wordWrap={wordWrap}
        onToggleWordWrap={onToggleWordWrap}
        splitTooNarrow={splitTooNarrow}
        compact={widthClass?.compact ?? false}
      />

      <div ref={scrollRef} className="flex-1 overflow-auto" data-testid="diff-scroll">
        {!hasDiff ? (
          <>
            <p className="p-4 text-sm text-muted" data-patch-omitted={file.patchOmitted}>
              {file.isBinary ? t('prDetail.diff.noPreview') : noPatchMessage(file.patchOmitted, t)}
            </p>
            {unplacedBlock}
          </>
        ) : (
          <>
            {unplacedBlock}
            {effectiveMode === 'split' ? (
              <SplitDiff {...bodyProps} />
            ) : (
              <InlineDiff {...bodyProps} />
            )}
          </>
        )}
      </div>
    </section>
  )
}, sameDiffViewProps)

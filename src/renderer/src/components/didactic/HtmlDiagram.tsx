import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { themeCssVariables } from '../../../../shared/theme/appearance'
import type { DiagramStateLabels } from '../../../../shared/diagram-kit'
import { useAppearanceStore, useResolvedAppearance } from '../../stores/appearance-store'
import { buildDiagramDocument, sanitizeDiagramHtml } from '../../lib/diagram-document'
import {
  isActivationKey,
  readDiagramPart,
  type DiagramNodeSelection,
  type DiagramView,
} from '../../lib/diagram-interaction'
import { Callout } from '../ui/Callout'
import type { DiagramSize } from './diagram-size'

interface HtmlDiagramProps {
  source: string
  /**
   * Lightbox mode (`DiagramZoomPan`): a fixed layout width so the zoom has a
   * natural size to scale. Without `onSelectNode` the frame takes no pointer
   * events, so dragging pans the view instead of landing inside the frame;
   * with it, the frame gets them and `DiagramZoomPan` pans from its document.
   */
  naturalSize?: boolean
  /** Fires once the document loaded and was measured (to fit the zoom). */
  onRendered?: (size: DiagramSize) => void
  /** `false` draws straight on the card; `true` (default) adds the bordered box. */
  framed?: boolean
  /**
   * Which side of the PR to draw (default `changes`): everything with its
   * state marks, the system `before` the PR (its additions hidden, nothing
   * marked removed) or `after` it (what it removes hidden). Switching only
   * flips `data-view` on the frame's root, the document is not rebuilt.
   */
  view?: DiagramView
  /**
   * Makes the diagram's `[data-part]` elements clickable and focusable
   * (Enter/Space) and reports the validated part, in lightbox mode too (the
   * zoom pans from the frame's document there). The frame still runs no
   * script: the listeners are the parent's.
   */
  onSelectNode?: (node: DiagramNodeSelection) => void
}

/** Layout width of the lightbox render; the zoom then fits it to the dialog. */
const NATURAL_WIDTH_PX = 960
/** Before the first measure, and the floor afterwards. */
const MIN_HEIGHT_PX = 48
/** A runaway diagram never grows the panel past this. */
const MAX_HEIGHT_PX = 6000

/** Applies the view to a loaded frame document (`changes` = no attribute). */
function applyView(doc: Document, view: DiagramView): void {
  if (view === 'changes') doc.documentElement.removeAttribute('data-view')
  else doc.documentElement.setAttribute('data-view', view)
}

/** The model's parts, in document order. */
function partsOf(doc: Document): Element[] {
  return Array.from(doc.querySelectorAll('[data-part]'))
}

/**
 * An AI-written HTML diagram (`@@@HTML` blocks, the analysis format since
 * Mermaid was dropped) drawn in a sandboxed, script-less, network-less
 * iframe: see `lib/diagram-document.ts` for the three layers that keep the
 * untrusted source inert. The frame takes the height of its content, which
 * the parent can measure because the frame is same-origin (and, without
 * scripts, that is safe). The document is rebuilt when the theme changes, so
 * the diagram follows it like the rest of the app. The same same-origin
 * access lets the parent switch the change view and listen for clicks on
 * parts, without ever giving the frame `allow-scripts`.
 */
export function HtmlDiagram({
  source,
  naturalSize = false,
  onRendered,
  framed = true,
  view = 'changes',
  onSelectNode,
}: HtmlDiagramProps): React.JSX.Element {
  const { t } = useTranslation()
  const { appearance, colors } = useResolvedAppearance()
  const contrast = useAppearanceStore((s) => s.settings.contrast)
  const body = useMemo(() => sanitizeDiagramHtml(source), [source])
  const interactive = onSelectNode !== undefined
  const stateLabels = useMemo<DiagramStateLabels>(
    () => ({
      new: t('didactic.diagram.states.new'),
      changed: t('didactic.diagram.states.changed'),
      same: t('didactic.diagram.states.same'),
      removed: t('didactic.diagram.states.removed'),
    }),
    [t],
  )
  // The document is built with the view it first shows; later switches only
  // flip the root attribute (`applyView`), so they never reload the frame.
  const [initialView] = useState(view)
  const srcDoc = useMemo(
    () =>
      body === null
        ? null
        : buildDiagramDocument(body, themeCssVariables(colors, appearance, contrast), appearance, {
            stateLabels,
            view: initialView,
            interactive,
          }),
    [body, colors, appearance, contrast, stateLabels, initialView, interactive],
  )
  const [height, setHeight] = useState<number | null>(null)
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const viewRef = useRef(view)
  const onSelectRef = useRef(onSelectNode)
  /** Index of the selected part among `partsOf(doc)`, restored when the frame reloads (theme change). */
  const selectedRef = useRef<number | null>(null)

  useEffect(() => {
    onSelectRef.current = onSelectNode
  }, [onSelectNode])

  /** Content height of the frame's document, or `null` while it has no box (hidden tab). */
  const measure = useCallback((): number | null => {
    const root = frameRef.current?.contentDocument?.documentElement
    if (!root) return null
    const measured = Math.ceil(root.getBoundingClientRect().height)
    if (measured <= 0) return null
    const next = Math.min(MAX_HEIGHT_PX, Math.max(MIN_HEIGHT_PX, measured))
    setHeight((prev) => (prev === next ? prev : next))
    return next
  }, [])

  // A new view hides or shows parts: flip the root attribute, then measure
  // on the next frame (the content height changed, the frame width did not).
  useEffect(() => {
    viewRef.current = view
    const doc = frameRef.current?.contentDocument
    if (!doc?.documentElement) return
    applyView(doc, view)
    const id = requestAnimationFrame(() => measure())
    return () => cancelAnimationFrame(id)
  }, [view, measure])

  // Callback ref (gotcha 10): re-measure when the WIDTH changes (a resized
  // panel reflows the content, a hidden tab becomes visible). Height changes
  // are ours and are ignored, so measuring never feeds back into itself.
  const attachFrame = useCallback(
    (node: HTMLIFrameElement | null) => {
      frameRef.current = node
      if (!node) return
      let lastWidth = -1
      const observer = new ResizeObserver((entries) => {
        const width = Math.round(entries[0].contentRect.width)
        if (width === lastWidth) return
        lastWidth = width
        measure()
      })
      observer.observe(node)
      return () => observer.disconnect()
    },
    [measure],
  )

  /** Marks one part selected (or none) and reports it. */
  const select = useCallback((doc: Document, part: Element) => {
    const selection = readDiagramPart({
      part: part.getAttribute('data-part'),
      layer: part.getAttribute('data-layer'),
      classes: Array.from(part.classList),
    })
    if (!selection) return
    const parts = partsOf(doc)
    for (const other of parts) other.removeAttribute('data-selected')
    part.setAttribute('data-selected', '')
    selectedRef.current = parts.indexOf(part)
    onSelectRef.current?.(selection)
  }, [])

  /**
   * Wires a freshly loaded document: parts become focusable buttons and the
   * parent listens on the document (the frame itself runs no script). The
   * listeners go away with the document when the frame reloads.
   */
  const wireParts = useCallback(
    (doc: Document) => {
      const parts = partsOf(doc)
      parts.forEach((part, index) => {
        part.setAttribute('tabindex', '0')
        part.setAttribute('role', 'button')
        const selection = readDiagramPart({
          part: part.getAttribute('data-part'),
          layer: part.getAttribute('data-layer'),
          classes: Array.from(part.classList),
        })
        if (selection) part.setAttribute('aria-label', selection.label)
        if (index === selectedRef.current) part.setAttribute('data-selected', '')
      })
      const partOf = (target: EventTarget | null): Element | null => {
        // `Element` of the frame's realm: an `instanceof` against the app's would fail.
        const element = target as Element | null
        return element && typeof element.closest === 'function' ? element.closest('[data-part]') : null
      }
      doc.addEventListener('click', (event) => {
        const part = partOf(event.target)
        if (part) select(doc, part)
      })
      doc.addEventListener('keydown', (event) => {
        if (!isActivationKey(event.key)) return
        const part = partOf(event.target)
        if (!part || part !== event.target) return
        event.preventDefault()
        select(doc, part)
      })
    },
    [select],
  )

  const handleLoad = useCallback(() => {
    const doc = frameRef.current?.contentDocument
    if (doc?.documentElement) {
      applyView(doc, viewRef.current)
      if (interactive) wireParts(doc)
    }
    const measured = measure()
    if (measured !== null) {
      onRendered?.({ width: naturalSize ? NATURAL_WIDTH_PX : (frameRef.current?.clientWidth ?? 0), height: measured })
    }
  }, [measure, naturalSize, onRendered, interactive, wireParts])

  if (srcDoc === null) {
    // Refused by the sanitizer (too heavy, or markup that re-parses differently).
    return (
      <Callout tone="warning">
        <p className="font-medium">{t('didactic.diagram.unrenderable')}</p>
      </Callout>
    )
  }

  const frame = (
    <iframe
      ref={attachFrame}
      title={t('didactic.diagram.frameTitle')}
      sandbox="allow-same-origin"
      referrerPolicy="no-referrer"
      srcDoc={srcDoc}
      onLoad={handleLoad}
      data-testid="html-diagram"
      data-view={view}
      className={
        'block border-0 bg-transparent ' +
        (naturalSize ? (interactive ? '' : 'pointer-events-none') : 'w-full')
      }
      style={{
        // Layout and paint inside the frame never spill into the app's.
        contain: 'strict',
        height: height ?? MIN_HEIGHT_PX,
        ...(naturalSize ? { width: NATURAL_WIDTH_PX } : {}),
      }}
    />
  )

  if (naturalSize) return frame
  return (
    <div className={framed ? 'min-w-0 rounded-md border border-border bg-bg p-2' : 'min-w-0 py-1'}>
      {frame}
    </div>
  )
}

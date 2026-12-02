import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react'
import { Icon } from '../ui/Icon'
import { icons } from '../ui/icons'
import { useTranslation } from 'react-i18next'
import { IconButton } from '../ui/IconButton'
import type { DidacticDiagram } from '../../../../shared/types'
import type { DiagramNodeSelection, DiagramView as DiagramViewMode } from '../../lib/diagram-interaction'
import { DiagramView } from './DiagramView'
import type { DiagramSize } from './diagram-size'

interface DiagramZoomPanProps {
  diagram: DidacticDiagram
  /** Changes / Before / After of an HTML diagram (see `HtmlDiagram`). */
  view?: DiagramViewMode
  /**
   * Makes the diagram's parts clickable (and focusable). The frame then takes
   * pointer events itself: a drag that starts on it still pans (past a few
   * pixels), a click selects the part under it.
   */
  onSelectNode?: (node: DiagramNodeSelection) => void
}

const MIN_ZOOM = 0.25
const MAX_ZOOM = 4
const ZOOM_STEP = 0.15
const FIT_PADDING_PX = 32
/** A press that moves less than this (screen px) is a click, not a pan. */
const DRAG_THRESHOLD_PX = 4

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * Zoom (wheel, 0.25x-4x, toward the cursor) + pan (drag) + reset (double
 * click) for a rendered diagram of either format (T14, `ResourceViewer`'s
 * lightbox).
 *
 * The diagram renders ONCE, in `naturalSize` mode (Mermaid: the SVG pinned
 * to its viewBox px; HTML: the frame at a fixed layout width, without pointer
 * events so the drag lands here), and reports that natural size through
 * `onRendered`. Zoom and pan are only a CSS `transform` on its wrapper, and
 * "fit" divides the container by the reported size.
 *
 * With `onSelectNode` (an HTML diagram with clickable parts) the frame keeps
 * its pointer events, so the parent listens on the frame's same-origin
 * document as well: a press that moves past `DRAG_THRESHOLD_PX` pans (and
 * swallows the click that follows), a press that does not is the part's
 * click, and the wheel zooms toward the cursor as it does outside the frame.
 */
export function DiagramZoomPan({ diagram, view, onSelectNode }: DiagramZoomPanProps): React.JSX.Element {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const naturalSizeRef = useRef<DiagramSize | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)
  const dragOrigin = useRef<{
    startX: number
    startY: number
    originX: number
    originY: number
  } | null>(null)

  const resetView = useCallback(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [])

  const zoomBy = useCallback((factor: number, cursor?: { x: number; y: number }) => {
    setZoom((prevZoom) => {
      const nextZoom = clamp(prevZoom * factor, MIN_ZOOM, MAX_ZOOM)
      const container = containerRef.current
      if (cursor && container) {
        const rect = container.getBoundingClientRect()
        const cx = cursor.x - rect.left - rect.width / 2
        const cy = cursor.y - rect.top - rect.height / 2
        const ratio = nextZoom / prevZoom
        setPan((prevPan) => ({
          x: cx - (cx - prevPan.x) * ratio,
          y: cy - (cy - prevPan.y) * ratio,
        }))
      }
      return nextZoom
    })
  }, [])

  // The natural size comes from the diagram itself (`onRendered`), never
  // from getBoundingClientRect / zoom: measuring the rect and dividing by the
  // current zoom is order-dependent (StrictMode fires `onRendered` twice and
  // the factor compounded down to MIN_ZOOM). With the reported size the fit
  // is idempotent: same inputs, same zoom.
  const fitToContainer = useCallback(() => {
    const container = containerRef.current
    const size = naturalSizeRef.current
    if (!container || !size || size.width === 0 || size.height === 0) {
      resetView()
      return
    }

    const containerRect = container.getBoundingClientRect()
    const scaleX = (containerRect.width - FIT_PADDING_PX) / size.width
    const scaleY = (containerRect.height - FIT_PADDING_PX) / size.height
    setZoom(clamp(Math.min(scaleX, scaleY), MIN_ZOOM, MAX_ZOOM))
    setPan({ x: 0, y: 0 })
  }, [resetView])

  const handleWheel = useCallback(
    (e: ReactWheelEvent<HTMLDivElement>) => {
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1 + ZOOM_STEP : 1 / (1 + ZOOM_STEP)
      zoomBy(factor, { x: e.clientX, y: e.clientY })
    },
    [zoomBy],
  )

  // Initial fit: once the diagram reports its natural size, fit it on the
  // next frame (the rAF lets the natural-size style apply first). Without it
  // the viewer opened at 100% with pan (0,0), which for a large diagram
  // showed a corner, or nothing.
  const panRef = useRef(pan)
  const zoomRef = useRef(zoom)
  useEffect(() => {
    panRef.current = pan
    zoomRef.current = zoom
  }, [pan, zoom])

  /**
   * Pan and zoom from inside an interactive frame (it keeps its pointer
   * events so its parts can be clicked). The pointer is mapped to the app's
   * coordinates (the frame's box, which already carries the pan and the
   * zoom, plus its client point scaled by the zoom), since the frame itself
   * moves while it is dragged. Wired once per loaded document (a theme
   * change reloads the frame with a new one).
   */
  const wiredDocs = useRef(new WeakSet<Document>())
  const wireFrame = useCallback(() => {
    const frame = containerRef.current?.querySelector('iframe')
    const doc = frame?.contentDocument
    if (!frame || !doc || wiredDocs.current.has(doc)) return
    wiredDocs.current.add(doc)
    const toApp = (event: MouseEvent): { x: number; y: number } => {
      const rect = frame.getBoundingClientRect()
      return { x: rect.left + event.clientX * zoomRef.current, y: rect.top + event.clientY * zoomRef.current }
    }
    let press: { x: number; y: number; panX: number; panY: number } | null = null
    let dragged = false
    doc.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      const at = toApp(event)
      press = { x: at.x, y: at.y, panX: panRef.current.x, panY: panRef.current.y }
      dragged = false
    })
    doc.addEventListener('pointermove', (event) => {
      if (!press) return
      const at = toApp(event)
      const dx = at.x - press.x
      const dy = at.y - press.y
      if (!dragged && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
      if (!dragged) {
        // Keep the drag's events in this document when the pointer leaves the frame.
        const target = event.target as Element | null
        if (target && typeof target.setPointerCapture === 'function') {
          try {
            target.setPointerCapture(event.pointerId)
          } catch {
            // The pointer is already gone (released between events): nothing to keep.
          }
        }
      }
      dragged = true
      setPan({ x: press.panX + dx, y: press.panY + dy })
    })
    const release = (): void => {
      press = null
    }
    doc.addEventListener('pointerup', release)
    doc.addEventListener('pointercancel', release)
    // A drag is not a click on the part it started on (capture: before the part's listener).
    doc.addEventListener(
      'click',
      (event) => {
        if (!dragged) return
        dragged = false
        event.stopImmediatePropagation()
        event.preventDefault()
      },
      true,
    )
    doc.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault()
        const factor = event.deltaY < 0 ? 1 + ZOOM_STEP : 1 / (1 + ZOOM_STEP)
        zoomBy(factor, toApp(event))
      },
      { passive: false },
    )
  }, [zoomBy])

  const handleRendered = useCallback(
    (size: DiagramSize) => {
      naturalSizeRef.current = size
      if (onSelectNode) wireFrame()
      requestAnimationFrame(() => fitToContainer())
    },
    [fitToContainer, onSelectNode, wireFrame],
  )

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      dragOrigin.current = { startX: e.clientX, startY: e.clientY, originX: pan.x, originY: pan.y }
      setIsDragging(true)
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    [pan.x, pan.y],
  )

  const handlePointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const origin = dragOrigin.current
    if (!origin) return
    setPan({
      x: origin.originX + (e.clientX - origin.startX),
      y: origin.originY + (e.clientY - origin.startY),
    })
  }, [])

  const endDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    dragOrigin.current = null
    setIsDragging(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }, [])

  return (
    <div className="flex h-full flex-col">
      <div
        ref={containerRef}
        className={
          'relative flex-1 overflow-hidden bg-bg ' +
          (isDragging ? 'cursor-grabbing' : 'cursor-grab')
        }
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onDoubleClick={resetView}
      >
        <div
          className="absolute top-1/2 left-1/2 w-max"
          style={{
            transform:
              'translate(-50%, -50%) translate(' +
              pan.x +
              'px, ' +
              pan.y +
              'px) scale(' +
              zoom +
              ')',
            transformOrigin: 'center center',
          }}
        >
          <DiagramView
            diagram={diagram}
            naturalSize
            onRendered={handleRendered}
            view={view}
            onSelectNode={onSelectNode}
          />
        </div>
      </div>
      <div className="flex items-center justify-center gap-2 border-t border-border bg-panel px-3 py-2">
        <IconButton
          icon={<Icon icon={icons.zoomOut} size="sm" />}
          label={t('didactic.diagram.zoomOut')}
          onClick={() => zoomBy(1 / (1 + ZOOM_STEP))}
        />
        <span className="w-12 text-center text-xs text-muted tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <IconButton
          icon={<Icon icon={icons.zoomIn} size="sm" />}
          label={t('didactic.diagram.zoomIn')}
          onClick={() => zoomBy(1 + ZOOM_STEP)}
        />
        <IconButton
          icon={<Icon icon={icons.fit} size="sm" />}
          label={t('didactic.diagram.fit')}
          onClick={fitToContainer}
        />
        <IconButton icon={<Icon icon={icons.resetView} size="sm" />} label={t('didactic.diagram.reset')} onClick={resetView} />
      </div>
    </div>
  )
}

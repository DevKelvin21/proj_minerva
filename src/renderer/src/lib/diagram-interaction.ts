/**
 * Pure helpers behind the change views and clickable parts of an HTML
 * diagram (`components/didactic/HtmlDiagram.tsx`). The diagram is model
 * output: the attributes read here (`data-part`, `data-layer`, the `is-*`
 * state classes) are validated and capped before anything reaches React,
 * and the label is plain text (React renders it as text, never as HTML).
 * No DOM here, so the rules are unit-tested; the component does the DOM part.
 */
import {
  DIAGRAM_PART_STATES,
  DIAGRAM_VIEWS,
  type DiagramPartState,
  type DiagramView,
} from '../../../shared/diagram-kit'
import { cleanPointText, parseLayerNumber } from '../../../shared/review-points'

export type { DiagramPartState, DiagramView }

/** What `HtmlDiagram`'s `onSelectNode` receives for a clicked or activated part. */
export interface DiagramNodeSelection {
  /** The part's `data-part`: plain text, one line, at most `MAX_PART_LABEL_CHARS`. */
  label: string
  /** The walkthrough layer that changes it (1-based, like review points). */
  layer?: number
  /** From the part's `is-*` class. */
  state?: DiagramPartState
}

export const MAX_PART_LABEL_CHARS = 80

export function isDiagramView(value: unknown): value is DiagramView {
  return typeof value === 'string' && (DIAGRAM_VIEWS as readonly string[]).includes(value)
}

/** The raw attributes of a clicked part, as the component reads them off the element. */
export interface RawDiagramPart {
  part: string | null
  layer: string | null
  classes: readonly string[]
}

/** A validated selection, or `null` when the part has no usable label. */
export function readDiagramPart(raw: RawDiagramPart): DiagramNodeSelection | null {
  if (raw.part === null) return null
  const label = cleanPointText(raw.part, MAX_PART_LABEL_CHARS)
  if (label.length === 0) return null
  const selection: DiagramNodeSelection = { label }
  const layer = raw.layer === null ? undefined : parseLayerNumber(raw.layer)
  if (layer !== undefined) selection.layer = layer
  const state = DIAGRAM_PART_STATES.find((s) => raw.classes.includes('is-' + s))
  if (state) selection.state = state
  return selection
}

/** Keys that activate a focused part, like a button. */
export function isActivationKey(key: string): boolean {
  return key === 'Enter' || key === ' ' || key === 'Spacebar'
}

/**
 * Whether a diagram source uses change states or before/after tags, so a
 * Changes / Before / After switch means something for it. Text match only:
 * a false positive just shows a switch that changes little.
 */
export function diagramHasChangeViews(source: string): boolean {
  return /\bis-(?:new|changed|removed)\b|\bdata-when\s*=/.test(source)
}

/** Whether a diagram source has parts that can be clicked. */
export function diagramHasParts(source: string): boolean {
  return /\bdata-part\s*=/.test(source)
}

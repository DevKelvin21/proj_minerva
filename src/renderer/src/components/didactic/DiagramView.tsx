import type { DidacticDiagram } from '../../../../shared/types'
import type { DiagramNodeSelection, DiagramView as DiagramViewMode } from '../../lib/diagram-interaction'
import { HtmlDiagram } from './HtmlDiagram'
import { MermaidDiagram } from './MermaidDiagram'
import type { DiagramSize } from './diagram-size'

interface DiagramViewProps {
  diagram: DidacticDiagram
  naturalSize?: boolean
  onRendered?: (size: DiagramSize) => void
  framed?: boolean
  /** HTML diagrams only (see `HtmlDiagram`); legacy Mermaid ignores it. */
  view?: DiagramViewMode
  /** HTML diagrams only (see `HtmlDiagram`); never fires for legacy Mermaid. */
  onSelectNode?: (node: DiagramNodeSelection) => void
}

/**
 * One analysis diagram in its format: HTML (every new analysis) in the
 * sandboxed `HtmlDiagram`, or Mermaid for analyses persisted before the
 * switch. Callers remount it with `key={diagram.source}` when it can change.
 */
export function DiagramView({ diagram, view, onSelectNode, ...props }: DiagramViewProps): React.JSX.Element {
  return diagram.format === 'html' ? (
    <HtmlDiagram source={diagram.source} view={view} onSelectNode={onSelectNode} {...props} />
  ) : (
    <MermaidDiagram code={diagram.source} {...props} />
  )
}

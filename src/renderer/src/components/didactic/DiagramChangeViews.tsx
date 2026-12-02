import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DIAGRAM_VIEWS } from '../../../../shared/diagram-kit'
import type { DidacticDiagram } from '../../../../shared/types'
import {
  diagramHasChangeViews,
  diagramHasParts,
  type DiagramNodeSelection,
  type DiagramView as DiagramViewMode,
} from '../../lib/diagram-interaction'
import { SEGMENTED_TRACK, segmentClasses } from '../ui/segmented-classes'
import { DiagramView } from './DiagramView'

/**
 * The Changes / Before / After switch of a diagram that marks change states
 * (`diagramHasChangeViews`). Shared by the cards below and the review's
 * diagram stage (`review/SectionView.tsx`), which drives the view itself.
 */
export function DiagramViewSwitch({
  value,
  onChange,
}: {
  value: DiagramViewMode
  onChange: (view: DiagramViewMode) => void
}): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <div
      role="group"
      aria-label={t('didactic.diagram.views.ariaLabel')}
      data-testid="diagram-view-switch"
      className={'flex w-fit shrink-0 gap-0.5 ' + SEGMENTED_TRACK}
    >
      {DIAGRAM_VIEWS.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          onClick={() => onChange(option)}
          className={'px-2 py-0.5 ' + segmentClasses(option === value)}
        >
          {t(`didactic.diagram.views.${option}`)}
        </button>
      ))}
    </div>
  )
}

interface DiagramChangeViewsProps {
  diagram: DidacticDiagram
  framed?: boolean
}

/**
 * A diagram card's body with the minimal controls of its change states: the
 * Changes / Before / After switch (only for HTML diagrams that mark states or
 * tag before/after parts) and a line naming the part last clicked (only when
 * the diagram has `data-part`s). Used where there is no context panel to
 * show the selection (the detached window); the review's diagram stage
 * drives `view` / `onSelectNode` itself. Legacy Mermaid diagrams render as
 * before, with no controls.
 */
export function DiagramChangeViews({ diagram, framed }: DiagramChangeViewsProps): React.JSX.Element {
  const { t } = useTranslation()
  const [view, setView] = useState<DiagramViewMode>('changes')
  const [selected, setSelected] = useState<DiagramNodeSelection | null>(null)
  const isHtml = diagram.format === 'html'
  const hasViews = isHtml && diagramHasChangeViews(diagram.source)
  const hasParts = isHtml && diagramHasParts(diagram.source)

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {hasViews && <DiagramViewSwitch value={view} onChange={setView} />}
      <DiagramView
        diagram={diagram}
        framed={framed}
        view={hasViews ? view : undefined}
        onSelectNode={hasParts ? setSelected : undefined}
      />
      {hasParts && (
        <p data-testid="diagram-selection" aria-live="polite" className="min-w-0 truncate text-xs text-muted">
          {selected === null
            ? t('didactic.diagram.selectHint')
            : selected.layer !== undefined
              ? t('didactic.diagram.selectedWithLayer', { label: selected.label, layer: selected.layer })
              : t('didactic.diagram.selected', { label: selected.label })}
        </p>
      )}
    </div>
  )
}

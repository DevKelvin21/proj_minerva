import { useTranslation } from 'react-i18next'
import type { ReviewPointView } from '../../../../shared/review-points'
import { Icon } from '../ui/Icon'
import { icons } from '../ui/icons'
import { Markdown } from '../ui/Markdown'

/**
 * The review points of an analysis (`reviewPointsOf`) as a plain list: kind
 * icon, the sentence (inline Markdown, model-written, so no images) and its
 * anchors (layer, `path:line`). Display only; a review layout can make the
 * anchors navigate.
 */
export function ReviewPointList({ points }: { points: readonly ReviewPointView[] }): React.JSX.Element | null {
  const { t } = useTranslation()
  if (points.length === 0) return null
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="review-points">
      <h4 className="text-xs font-semibold text-muted">{t('didactic.reviewPoints.title')}</h4>
      <ul className="flex min-w-0 flex-col gap-1.5">
        {points.map((point, i) => (
          <li
            key={i}
            data-kind={point.kind ?? 'unknown'}
            className="flex min-w-0 gap-2 rounded-md border border-border bg-bg px-2.5 py-1.5 text-sm"
          >
            <span className="mt-0.5 shrink-0 text-muted">
              <Icon icon={point.kind === 'note' ? icons.suggestion : icons.review} size="sm" />
              <span className="sr-only">
                {point.kind === 'note' ? t('didactic.reviewPoints.note') : t('didactic.reviewPoints.check')}
              </span>
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <Markdown content={point.text} images={false} />
              {(point.layer !== undefined || point.path !== undefined) && (
                <div className="flex min-w-0 flex-wrap gap-1.5 text-xs text-muted">
                  {point.layer !== undefined && (
                    <span>{t('didactic.reviewPoints.layer', { layer: point.layer })}</span>
                  )}
                  {point.path !== undefined && (
                    <span className="min-w-0 truncate font-mono">
                      {point.line !== undefined ? point.path + ':' + point.line : point.path}
                    </span>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

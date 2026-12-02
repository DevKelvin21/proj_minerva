import type { LayerVerdict } from '../../stores/app-store'
import { icons, type IconGlyph } from '../ui/icons'

/** The reviewer's verdicts on a layer, in the verdict bar's order (keys 1, 2, 3). */
export const VERDICTS: readonly LayerVerdict[] = ['good', 'changes', 'question']

/** The mark of a judged layer: status roles only, never a hard-coded color. */
export const VERDICT_MARK: Record<
  LayerVerdict,
  { icon: IconGlyph; className: string; on: string; key: string }
> = {
  good: {
    icon: icons.success,
    className: 'text-success',
    on: 'border-success bg-success/15 text-success',
    key: '1',
  },
  changes: {
    icon: icons.error,
    className: 'text-danger',
    on: 'border-danger bg-danger/15 text-danger',
    key: '2',
  },
  question: {
    icon: icons.unsure,
    className: 'text-warning',
    on: 'border-warning bg-warning/15 text-warning',
    key: '3',
  },
}

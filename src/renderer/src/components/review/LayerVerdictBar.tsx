import { useTranslation } from 'react-i18next'
import type { LayerVerdict } from '../../stores/app-store'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { icons } from '../ui/icons'
import { Kbd } from '../ui/Kbd'
import { VERDICT_MARK, VERDICTS } from './verdicts'

interface LayerVerdictBarProps {
  /** Verdict of the layer on screen; `null` = not judged yet. */
  verdict: LayerVerdict | null
  onVerdict: (verdict: LayerVerdict | null) => void
  onNext: (() => void) | null
  judged: number
  total: number
}

/**
 * Bottom bar of the layer view: the reviewer's verdict on the layer (1 / 2 /
 * 3; picking the same one again clears it), how many layers are judged, and
 * the next layer (J). Verdicts stay in this session: Minerva never posts
 * them anywhere.
 */
export function LayerVerdictBar({
  verdict,
  onVerdict,
  onNext,
  judged,
  total,
}: LayerVerdictBarProps): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <footer
      data-testid="layer-verdict-bar"
      className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border bg-panel px-3 py-2"
    >
      <div
        role="group"
        aria-label={t('prDetail.focus.verdictsLabel')}
        className="flex min-w-0 flex-wrap items-center gap-1.5"
      >
        {VERDICTS.map((item) => {
          const on = verdict === item
          const mark = VERDICT_MARK[item]
          return (
            <button
              key={item}
              type="button"
              aria-pressed={on}
              onClick={() => onVerdict(on ? null : item)}
              className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium transition-colors duration-150 ${
                on ? mark.on : 'border-border text-text hover:border-accent'
              }`}
            >
              <Icon icon={mark.icon} size="md" className={mark.className} />
              {t(`prDetail.layers.verdict.${item}`)}
              <Kbd>{mark.key}</Kbd>
            </button>
          )
        })}
      </div>
      <span className="ml-auto text-xs text-muted" data-testid="walkthrough-judged">
        {t('prDetail.focus.judged', { count: judged, total })}
      </span>
      <Button variant="primary" size="md" onClick={onNext ?? undefined} disabled={!onNext}>
        {t('prDetail.focus.next')}
        <Kbd>J</Kbd>
        <Icon icon={icons.next} size="md" />
      </Button>
    </footer>
  )
}

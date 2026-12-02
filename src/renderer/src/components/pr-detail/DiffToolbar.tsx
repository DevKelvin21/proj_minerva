import { Icon } from '../ui/Icon'
import { icons } from '../ui/icons'
import { useTranslation } from 'react-i18next'
import type { DiffFile } from '../../../../shared/types'
import type { DiffViewMode } from '../../stores/app-store'
import { SPLIT_DIFF_MIN_WIDTH } from '../../lib/layout'
import { Button } from '../ui/Button'
import { DiffStat } from '../ui/DiffStat'
import { Menu } from '../ui/Menu'

interface DiffToolbarProps {
  file: DiffFile
  /** The EFFECTIVE mode (resolved by `DiffView`), not the raw store preference. */
  mode: DiffViewMode
  onModeChange: (mode: DiffViewMode) => void
  wordWrap: boolean
  onToggleWordWrap: () => void
  /** The panel is narrower than split needs (F16/T86): the option stays disabled and explained. */
  splitTooNarrow?: boolean
  /** Narrow panel: the file name only, without the full path. */
  compact?: boolean
}

/**
 * The diff's file header: the path, the +/- counts and ONE "View" menu with
 * the layout options (split, unified, wrap lines) instead of three
 * always-visible toggles.
 */
export function DiffToolbar({
  file,
  mode,
  onModeChange,
  wordWrap,
  onToggleWordWrap,
  splitTooNarrow = false,
  compact = false,
}: DiffToolbarProps): React.JSX.Element {
  const { t } = useTranslation()
  // Compact (F16/T86): the full path is the first thing to go when the header
  // does not fit; the file name says where you are and the path stays in `title`.
  const basename = file.path.slice(file.path.lastIndexOf('/') + 1)

  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
      <span className="min-w-0 flex-1 truncate font-mono text-xs text-text" title={file.path}>
        {compact ? (
          basename
        ) : file.status === 'renamed' && file.previousPath ? (
          <>
            <span className="text-muted line-through">{file.previousPath}</span>
            <span className="text-muted"> → </span>
            {file.path}
          </>
        ) : (
          file.path
        )}
      </span>

      <DiffStat additions={file.additions} deletions={file.deletions} size="md" />

      <Menu
        label={t('prDetail.toolbar.viewMenu')}
        items={[
          {
            key: 'split',
            label: t('prDetail.toolbar.split'),
            icon: <Icon icon={icons.splitView} size="sm" />,
            checked: mode === 'split',
            disabled: splitTooNarrow,
            title: splitTooNarrow
              ? t('prDetail.toolbar.splitTooNarrow', { width: SPLIT_DIFF_MIN_WIDTH })
              : undefined,
            onSelect: () => onModeChange('split'),
          },
          {
            key: 'inline',
            label: t('prDetail.toolbar.inline'),
            icon: <Icon icon={icons.unifiedView} size="sm" />,
            checked: mode === 'inline',
            onSelect: () => onModeChange('inline'),
          },
          {
            key: 'wrap',
            label: t('prDetail.toolbar.wordWrap'),
            icon: <Icon icon={icons.wrapLines} size="sm" />,
            checked: wordWrap,
            onSelect: onToggleWordWrap,
          },
        ]}
        trigger={(props) => (
          <Button
            {...props}
            variant="ghost"
            size="xs"
            data-testid="diff-view-menu"
            title={t('prDetail.toolbar.viewMenu')}
            icon={<Icon icon={mode === 'split' ? icons.splitView : icons.unifiedView} size="sm" />}
          >
            {!compact && t('prDetail.toolbar.view')}
            <Icon icon={icons.dropdown} size="xs" />
          </Button>
        )}
      />
    </div>
  )
}

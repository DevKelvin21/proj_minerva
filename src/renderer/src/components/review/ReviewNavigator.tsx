import { useTranslation } from 'react-i18next'
import { useLayoutTier } from '../../hooks/use-layout-tier'
import { useRovingTabs } from '../../hooks/use-roving-tabs'
import { useReviewData } from '../../hooks/use-review-data'
import {
  DRAWER_WIDTH,
  drawerWidth,
  NAVIGATOR_DEFAULT_WIDTH,
  NAVIGATOR_MAX_WIDTH,
  NAVIGATOR_MIN_WIDTH,
  reviewColumnsAreDrawers,
} from '../../lib/layout'
import { useAppStore, type NavMode } from '../../stores/app-store'
import { Drawer } from '../ui/Drawer'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { icons } from '../ui/icons'
import { ResizeHandle } from '../ui/ResizeHandle'
import { SEGMENTED_TRACK, segmentClasses } from '../ui/segmented-classes'
import { InlineError } from '../ui/InlineError'
import { FileTree } from '../pr-detail/FileTree'
import { LayerList } from './LayerList'

const NAV_MODES: readonly NavMode[] = ['layers', 'files']

/**
 * The review's left navigator (~240px, draggable within its clamp): a
 * Layers | Files switch and a hide button on top, then
 *
 * - Layers: the story (Overview, the analysis sections, the Conversation)
 *   and the walkthrough's ordered layers with the reviewer's verdicts;
 * - Files: the changed files as a tree or a flat list.
 *
 * Picking an entry shows it in the center. Folded, a slim strip keeps the
 * button to bring it back. On `md`/`sm` it is a drawer opened from the PR
 * header, closed again by any pick.
 */
export function ReviewNavigator(): React.JSX.Element {
  const { t } = useTranslation()
  const tier = useLayoutTier()
  const collapsed = useAppStore((s) => s.navigatorCollapsed)
  const drawerOpen = useAppStore((s) => s.navigatorDrawerOpen)
  const closeDrawer = useAppStore((s) => s.closeNavigatorDrawer)
  const toggleNavigator = useAppStore((s) => s.toggleNavigator)
  const width = useAppStore((s) => s.navigatorWidth)
  const setWidth = useAppStore((s) => s.setNavigatorWidth)

  if (reviewColumnsAreDrawers(tier.w)) {
    if (!drawerOpen) return <></>
    return (
      <Drawer
        side="left"
        label={t('reviewLayout.nav.ariaLabel')}
        width={drawerWidth(DRAWER_WIDTH.navigator, tier.width)}
        onClose={closeDrawer}
        testId="navigator-drawer"
      >
        <NavigatorBody />
      </Drawer>
    )
  }

  if (collapsed) {
    return (
      <div className="flex w-10 shrink-0 flex-col items-center border-r border-border bg-panel py-1.5">
        <IconButton
          size="sm"
          icon={<Icon icon={icons.navigator} size="md" />}
          label={t('reviewLayout.nav.expand')}
          onClick={toggleNavigator}
          data-testid="navigator-toggle"
          aria-expanded={false}
        />
      </div>
    )
  }

  return (
    <div style={{ width }} className="relative flex shrink-0 border-r border-border bg-panel">
      <NavigatorBody />
      <ResizeHandle
        edge="right"
        value={width}
        min={NAVIGATOR_MIN_WIDTH}
        max={NAVIGATOR_MAX_WIDTH}
        onChange={setWidth}
        onReset={() => setWidth(NAVIGATOR_DEFAULT_WIDTH)}
        label={t('reviewLayout.nav.resize')}
        title={t('reviewLayout.nav.resizeHint')}
        data-testid="navigator-resize"
      />
    </div>
  )
}

function NavigatorBody(): React.JSX.Element {
  const { t } = useTranslation()
  const tier = useLayoutTier()
  const navMode = useAppStore((s) => s.navMode)
  const setNavMode = useAppStore((s) => s.setNavMode)
  const toggleNavigator = useAppStore((s) => s.toggleNavigator)
  const tabs = useRovingTabs<NavMode>({
    keys: NAV_MODES,
    value: navMode,
    onChange: setNavMode,
    tabId: (key) => `review-nav-${key}`,
    panelId: (key) => `review-nav-${key}-panel`,
  })
  const asDrawer = reviewColumnsAreDrawers(tier.w)

  return (
    <nav
      aria-label={t('reviewLayout.nav.ariaLabel')}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      data-testid="review-navigator"
    >
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-2 py-1.5">
        <div
          role="tablist"
          aria-label={t('reviewLayout.nav.modes')}
          className={`flex min-w-0 flex-1 ${SEGMENTED_TRACK}`}
        >
          {NAV_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              {...tabs.tabProps(mode)}
              className={`flex min-w-0 flex-1 items-center justify-center gap-1 px-1.5 py-1 ${segmentClasses(navMode === mode)}`}
            >
              <Icon icon={mode === 'layers' ? icons.walkthrough : icons.changedFiles} size="xs" />
              <span className="truncate">{t(`reviewLayout.nav.${mode}`)}</span>
            </button>
          ))}
        </div>
        <IconButton
          size="sm"
          icon={<Icon icon={asDrawer ? icons.close : icons.sidebarCollapse} size="sm" />}
          label={asDrawer ? t('reviewLayout.nav.close') : t('reviewLayout.nav.collapse')}
          onClick={toggleNavigator}
          data-testid="navigator-toggle"
          aria-expanded
        />
      </div>
      <div {...tabs.panelProps(navMode)} className="flex min-h-0 flex-1 flex-col">
        {navMode === 'layers' ? <LayerList /> : <FilesPanel />}
      </div>
    </nav>
  )
}

function FilesPanel(): React.JSX.Element {
  const { t } = useTranslation()
  const { files, filesLoading, filesError } = useReviewData()
  const fileTreeMode = useAppStore((s) => s.fileTreeMode)
  const setFileTreeMode = useAppStore((s) => s.setFileTreeMode)
  const selectedPath = useAppStore((s) => (s.reviewView === 'file' ? s.selectedFilePath : null))
  const openFile = useAppStore((s) => s.openFile)

  if (filesError) {
    return <InlineError className="p-3" message={t('prDetail.files.loadError', { error: filesError })} />
  }
  if (filesLoading) return <p className="p-3 text-xs text-muted">{t('prDetail.files.loading')}</p>
  if (files.length === 0) return <p className="p-3 text-xs text-muted">{t('prDetail.files.empty')}</p>

  return (
    <FileTree
      files={files}
      mode={fileTreeMode}
      onModeChange={setFileTreeMode}
      selectedPath={selectedPath}
      onSelectFile={openFile}
    />
  )
}

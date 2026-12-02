import { useTranslation } from 'react-i18next'
import { prKey } from '../../../../shared/scm'
import { useLayoutTier } from '../../hooks/use-layout-tier'
import { useRovingTabs } from '../../hooks/use-roving-tabs'
import { useReviewAnalysis } from '../../hooks/use-review-analysis'
import { useReviewData } from '../../hooks/use-review-data'
import {
  clampContextWidth,
  CONTEXT_PANEL_DEFAULT_WIDTH,
  CONTEXT_PANEL_MIN_WIDTH,
  DRAWER_WIDTH,
  drawerWidth,
  reviewColumnsAreDrawers,
} from '../../lib/layout'
import { findFlatLayer } from '../../lib/walkthrough'
import type { DiagramPartState } from '../../lib/diagram-interaction'
import { DIAGRAM_SECTION_VIEWS } from '../../lib/review-nav'
import {
  reviewLeftFootprint,
  useAppStore,
  type ContextPanelMode,
  type ReviewView,
} from '../../stores/app-store'
import { useChatDraft, useChatStore } from '../../stores/chat-store'
import { AskTab } from '../chat/AskTab'
import { Badge, type BadgeTone } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Drawer } from '../ui/Drawer'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { icons } from '../ui/icons'
import { ResizeHandle } from '../ui/ResizeHandle'
import { SEGMENTED_TRACK, segmentClasses } from '../ui/segmented-classes'
import { ActivityPanel } from './ActivityPanel'
import { LayerContextPanel } from './LayerContextPanel'
import { fileReference, layerReference } from './references'

const MODES: readonly ContextPanelMode[] = ['context', 'ask']

/**
 * The review's right panel (~300px, resizable, hideable for the session):
 * it explains what the center shows. A switch on top picks between the
 * context of the view (Activity on the Overview and the other PR-level
 * views, This layer on a layer, plus the picked diagram part) and Ask AI
 * (the chat, scoped to the layer or file on screen when asked). Both stay
 * mounted, so a half-typed question survives switching. On `md`/`sm` it is
 * a drawer over the center (the title bar's panel button).
 */
export function ContextPanel(): React.JSX.Element {
  const { t } = useTranslation()
  const tier = useLayoutTier()
  const open = useAppStore((s) => s.contextPanelOpen)
  const drawerOpen = useAppStore((s) => s.contextDrawerOpen)
  const closeDrawer = useAppStore((s) => s.closeContextDrawer)
  const preferredWidth = useAppStore((s) => s.contextPanelWidth)
  const setWidth = useAppStore((s) => s.setContextPanelWidth)
  const leftFootprint = useAppStore((s) => reviewLeftFootprint(s, tier.width))

  if (reviewColumnsAreDrawers(tier.w)) {
    if (!drawerOpen) return <></>
    return (
      <Drawer
        side="right"
        label={t('reviewLayout.context.ariaLabel')}
        width={drawerWidth(DRAWER_WIDTH.context, tier.width)}
        onClose={closeDrawer}
        testId="context-drawer"
      >
        <ContextBody />
      </Drawer>
    )
  }
  if (!open) return <></>

  // The painted width is the preference clamped against the CURRENT window
  // and everything docked on the left; the stored value stays the preference.
  const width = clampContextWidth(preferredWidth, tier.width, leftFootprint)
  const maxWidth = clampContextWidth(Number.POSITIVE_INFINITY, tier.width, leftFootprint)
  return (
    <aside
      style={{ width }}
      aria-label={t('reviewLayout.context.ariaLabel')}
      className="relative flex shrink-0 flex-col border-l border-border bg-panel"
      data-testid="context-panel"
    >
      <ResizeHandle
        edge="left"
        value={width}
        min={CONTEXT_PANEL_MIN_WIDTH}
        max={maxWidth}
        onChange={setWidth}
        onReset={() => setWidth(CONTEXT_PANEL_DEFAULT_WIDTH)}
        label={t('reviewLayout.context.resize')}
        title={t('reviewLayout.context.resizeHint')}
      />
      <ContextBody />
    </aside>
  )
}

function ContextBody(): React.JSX.Element {
  const { t } = useTranslation()
  const tier = useLayoutTier()
  const { pr } = useReviewData()
  const mode = useAppStore((s) => s.contextPanelMode)
  const setMode = useAppStore((s) => s.setContextPanelMode)
  const toggle = useAppStore((s) => s.toggleContextPanel)
  const view = useAppStore((s) => s.reviewView)
  const tabs = useRovingTabs<ContextPanelMode>({
    keys: MODES,
    value: mode,
    onChange: setMode,
    tabId: (key) => `context-tab-${key}`,
    panelId: (key) => `context-panel-${key}`,
  })
  const onLayer = view === 'layer'
  const asDrawer = reviewColumnsAreDrawers(tier.w)
  const contextPanel = tabs.panelProps('context')
  const askPanel = tabs.panelProps('ask')

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-w-0 shrink-0 items-center gap-1.5 border-b border-border px-2 py-1.5">
        <IconButton
          size="sm"
          icon={<Icon icon={asDrawer ? icons.close : icons.contextPanelHide} size="sm" />}
          label={asDrawer ? t('reviewLayout.context.close') : t('reviewLayout.context.hide')}
          onClick={toggle}
          data-testid="context-panel-hide"
        />
        <div
          role="tablist"
          aria-label={t('reviewLayout.context.modes')}
          className={`flex min-w-0 flex-1 ${SEGMENTED_TRACK}`}
        >
          {MODES.map((key) => (
            <button
              key={key}
              type="button"
              {...tabs.tabProps(key)}
              className={`flex min-w-0 flex-1 items-center justify-center gap-1 px-1.5 py-1 ${segmentClasses(mode === key)}`}
            >
              <Icon
                icon={key === 'ask' ? icons.ai : onLayer ? icons.walkthrough : icons.activity}
                size="xs"
              />
              <span className="truncate">
                {key === 'ask'
                  ? t('reviewLayout.context.ask')
                  : onLayer
                    ? t('reviewLayout.context.thisLayer')
                    : t('reviewLayout.context.activity')}
              </span>
            </button>
          ))}
        </div>
      </header>
      <div
        {...contextPanel}
        className={`min-h-0 flex-1 flex-col ${mode === 'context' ? 'flex' : 'hidden'}`}
      >
        <SelectedCard view={view} />
        {onLayer ? <LayerContextPanel /> : <ActivityPanel />}
      </div>
      <div
        {...askPanel}
        className={`min-h-0 flex-1 flex-col ${mode === 'ask' ? 'flex' : 'hidden'}`}
      >
        <AskScope />
        <AskTab key={prKey(pr.repo, pr.number)} repo={pr.repo} number={pr.number} />
      </div>
    </div>
  )
}

/**
 * Ask AI about what the center shows: on a layer or a file, one click puts
 * its reference (the layer's files and ranges, or the path) at the start of
 * the question, so the agent reads the right lines.
 */
function AskScope(): React.JSX.Element | null {
  const { t } = useTranslation()
  const { pr } = useReviewData()
  const { flatLayers } = useReviewAnalysis()
  const view = useAppStore((s) => s.reviewView)
  const activeLayer = useAppStore((s) => s.activeLayer)
  const filePath = useAppStore((s) => s.selectedFilePath)
  const key = prKey(pr.repo, pr.number)
  const draft = useChatDraft(key)
  const setDraftText = useChatStore((s) => s.setDraftText)

  const entry = view === 'layer' ? findFlatLayer(flatLayers, activeLayer) : null
  const reference =
    entry !== null ? layerReference(entry, t) : view === 'file' && filePath ? fileReference(filePath, t) : null
  if (reference === null) return null
  const label = entry
    ? t('reviewLayout.context.scopeLayer', { index: entry.index + 1, title: entry.layer.title })
    : t('reviewLayout.context.scopeFile', { path: filePath })
  const already = draft.text.startsWith(reference)

  return (
    <div
      className="flex min-w-0 shrink-0 items-center gap-2 border-b border-border px-3 py-1.5 text-[11px] text-muted"
      data-testid="ask-scope"
    >
      <Icon icon={entry ? icons.walkthrough : icons.file} size="xs" className="shrink-0" />
      <span className="min-w-0 flex-1 truncate" title={label}>
        {label}
      </span>
      <Button
        variant="link"
        size="xs"
        disabled={already}
        onClick={() => setDraftText(key, reference + (draft.text ? '\n\n' + draft.text : ''))}
      >
        {t('reviewLayout.context.askAboutThis')}
      </Button>
    </div>
  )
}

/** Pill tone of each change state (the diagram kit's colors: new green, changed blue, removed red). */
const STATE_TONE: Record<DiagramPartState, BadgeTone> = {
  new: 'success',
  changed: 'info',
  same: 'neutral',
  removed: 'danger',
}

/**
 * The diagram part the reviewer picked last (clickable diagram parts report
 * it through `selectDiagramNode`): its name, its change state and the
 * walkthrough layer that changes it, one click away. Only on the views that
 * draw diagrams; nothing shows until a diagram reports a pick.
 */
function SelectedCard({ view }: { view: ReviewView }): React.JSX.Element | null {
  const { t } = useTranslation()
  const { flatLayers } = useReviewAnalysis()
  const selection = useAppStore((s) => s.diagramSelection)
  const clear = useAppStore((s) => s.selectDiagramNode)
  const openLayer = useAppStore((s) => s.openLayer)
  if (!selection || !DIAGRAM_SECTION_VIEWS.has(view)) return null
  const layer = findFlatLayer(flatLayers, selection.layer)
  return (
    <section
      className="m-2 flex shrink-0 flex-col gap-1.5 rounded-md border border-accent/40 bg-accent/5 p-2.5 text-xs"
      data-testid="diagram-selection"
      aria-label={t('reviewLayout.context.selected')}
      aria-live="polite"
    >
      <p className="text-[10px] font-semibold tracking-wide text-muted uppercase">
        {t('reviewLayout.context.selected')}
      </p>
      <p className="flex min-w-0 items-center gap-1.5 font-semibold text-text">
        <Icon icon={icons.selection} size="sm" className="shrink-0 text-accent" />
        <span className="min-w-0 flex-1 truncate" data-testid="diagram-selection-label">
          {selection.label}
        </span>
        {selection.state && (
          <Badge size="sm" tone={STATE_TONE[selection.state]} data-testid="diagram-selection-state">
            {t(`didactic.diagram.states.${selection.state}`)}
          </Badge>
        )}
        <IconButton
          size="xs"
          icon={<Icon icon={icons.close} size="xs" />}
          label={t('common.dismiss')}
          onClick={() => clear(null)}
        />
      </p>
      {layer ? (
        <Button
          variant="link"
          size="xs"
          className="min-w-0 self-start"
          onClick={() => openLayer(layer.ref, null)}
        >
          <span className="truncate">
            {t('reviewLayout.context.openSelectedLayer', { index: layer.index + 1, title: layer.layer.title })}
          </span>
        </Button>
      ) : (
        <p className="text-muted">{t('reviewLayout.context.selectedNoLayer')}</p>
      )}
    </section>
  )
}

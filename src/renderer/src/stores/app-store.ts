/**
 * Estado global de la UI (layout + selección), no de datos de dominio: los
 * datos de PRs viven en `main` y se piden vía IPC (T4, ver `src/renderer/src/hooks`).
 *
 * Se guarda el `PullRequestSummary` seleccionado completo (no solo su id):
 * los canales `scm:getPullRequestDetail/Files/CommentThreads` piden
 * `{ repo, number }`, no un id de string, así que el selector de la lista ya
 * tiene todo lo necesario para pedir el detalle sin tener que volver a buscarlo.
 *
 * Los componentes deben consumir slices vía selector (`useAppStore((s) => s.x)`)
 * en vez de desestructurar el store completo, para no re-renderizar de más.
 */
import type { SyntheticEvent } from 'react'
import { create } from 'zustand'
import {
  clampContextWidth,
  clampNavigatorWidth,
  clampSidebarWidth,
  CONTEXT_PANEL_DEFAULT_WIDTH,
  CONTEXT_PANEL_MIN_WIDTH,
  NAVIGATOR_DEFAULT_WIDTH,
  reviewColumnsAreDrawers,
  SIDEBAR_MIN_WIDTH,
  sidebarFootprint,
  sidebarIsDrawer,
  widthTier,
} from '../lib/layout'
import type {
  AiSettingsInfo,
  PrStateFilter,
  PullRequestSummary,
  ScmSettingsInfo,
} from '../../../shared/types'
import { prKey, type ScmAuthStatus, type ScmProviderId } from '../../../shared/scm'
import type { LayerRef } from '../lib/walkthrough'
import type { DiagramPartState } from '../lib/diagram-interaction'
import { DEFAULT_SETTINGS_PAGE, isSettingsPageId, type SettingsPageId } from '../lib/settings-pages'
import type { LineSide } from '../lib/line-threads'
import type { ViewerFilter } from '../lib/dashboard'

/** An analysis section shown full width in the review's center. */
export type SectionView = 'architecture' | 'endpoints' | 'schema' | 'setup' | 'cloud'
/**
 * What the review's center shows, ONE thing at a time: the Overview, the
 * Conversation, one walkthrough layer (`activeLayer`), one analysis section,
 * or one file's full diff (`selectedFilePath`).
 */
export type ReviewView = 'overview' | 'conversation' | 'layer' | 'file' | SectionView
/** The review navigator's two lists: the story with its ordered layers, or the file tree. */
export type NavMode = 'layers' | 'files'
export type DiffViewMode = 'split' | 'inline'
/** How the navigator's Files mode lists the files: folder tree or flat list. */
export type FileTreeMode = 'tree' | 'list'
/**
 * The context panel's switch: what the center shows explained (Activity on
 * the Overview, This layer on a layer) or the Ask AI chat.
 */
export type ContextPanelMode = 'context' | 'ask'
/** How many recently opened PRs the collapsed sidebar rail keeps. */
const MAX_RECENT_PRS = 5

/** What the left column shows: the review queue or the activity inbox. */
export type SidebarView = 'queue' | 'inbox'
/** The reviewer's call on one walkthrough layer (the layer view's verdict bar). */
export type LayerVerdict = 'good' | 'changes' | 'question'

/**
 * A part of a diagram the reviewer picked (clickable diagram parts report
 * it): shown in the context panel's "Selected" card, with its layer when the
 * diagram knows one.
 */
export interface DiagramSelection {
  label: string
  /** From the part's `is-*` class (`new`, `changed`, `same`, `removed`). */
  state?: DiagramPartState
  layer: LayerRef | null
}

/**
 * What the center shows: the home dashboard (repos, features, stacks) or the
 * review of `selectedPr`. The app opens on `home`; picking a PR anywhere
 * switches to `review`; "Home" goes back WITHOUT dropping `selectedPr`, so
 * returning to the PR is a re-render, not a refetch.
 */
export type MainView = 'home' | 'review'

/** Page inside the home dashboard. `repoKey` / `featureKey` are opaque ids (see `lib/dashboard.ts`). */
export type HomeRoute =
  { kind: 'overview' } | { kind: 'repo'; repoKey: string } | { kind: 'feature'; featureKey: string }

/**
 * Set when a PR was opened from a stack (board, "Review stack" button): the
 * review view then offers "i of n" with previous/next over `keys`, the
 * stack's PRs root-first depth-first. Kept while the user moves between PRs
 * of that same stack; dropped when a PR outside it is opened.
 */
export interface StackNavContext {
  /** `prKey` of the stack's root (identifies the stack). */
  rootKey: string
  keys: string[]
}

const CONTEXT_PANEL_WIDTH_KEY = 'minerva.contextPanelWidth'
const SIDEBAR_COLLAPSED_KEY = 'minerva.sidebarCollapsed'
const SIDEBAR_WIDTH_KEY = 'minerva.sidebarWidth'

/** Persisted dragged sidebar width; absent or invalid = the tier's default (`null`). */
function readInitialSidebarWidth(): number | null {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_KEY)
    const parsed = raw === null ? Number.NaN : Number(raw)
    return Number.isFinite(parsed) ? Math.max(Math.round(parsed), SIDEBAR_MIN_WIDTH) : null
  } catch {
    return null
  }
}

/** Persisted "docked sidebar hidden" flag; anything but the literal 'true' = shown. */
function readInitialSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'
  } catch {
    return false
  }
}

function sameRoute(a: HomeRoute, b: HomeRoute): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'repo' && b.kind === 'repo') return a.repoKey === b.repoKey
  if (a.kind === 'feature' && b.kind === 'feature') return a.featureKey === b.featureKey
  return true
}

/**
 * The left column shows only its rail: folded by the user on the home
 * dashboard (`sidebarCollapsed`, persisted), and folded by default while a
 * PR is under review unless the user unfolded it this session
 * (`reviewSidebarExpanded`), so the review gets the room.
 */
export function sidebarFolded(
  state: Pick<AppState, 'mainView' | 'selectedPr' | 'sidebarCollapsed' | 'reviewSidebarExpanded'>,
): boolean {
  return state.mainView === 'review' && state.selectedPr !== null
    ? !state.reviewSidebarExpanded
    : state.sidebarCollapsed
}

/**
 * Room docked on the left of the review's center: the sidebar (or its rail)
 * plus the navigator when it is a docked, unfolded column. Used to clamp the
 * context panel the same way when dragging and when painting.
 */
export function reviewLeftFootprint(
  state: Pick<
    AppState,
    | 'mainView'
    | 'selectedPr'
    | 'sidebarCollapsed'
    | 'reviewSidebarExpanded'
    | 'sidebarWidth'
    | 'navigatorCollapsed'
    | 'navigatorWidth'
  >,
  viewportWidth: number,
): number {
  const sidebar = sidebarFootprint(state.sidebarWidth, sidebarFolded(state), viewportWidth)
  const navigator =
    reviewColumnsAreDrawers(widthTier(viewportWidth)) || state.navigatorCollapsed
      ? 0
      : state.navigatorWidth
  return sidebar + navigator
}

/**
 * Persisted width of the context panel (the user's PREFERRED width: painting
 * clamps it against the current window, `clampContextWidth`, without
 * overwriting it, so it comes back when the window widens). Invalid or
 * absent = the default.
 */
function readInitialContextPanelWidth(): number {
  try {
    const raw = window.localStorage.getItem(CONTEXT_PANEL_WIDTH_KEY)
    const parsed = raw === null ? Number.NaN : Number(raw)
    if (!Number.isFinite(parsed)) return CONTEXT_PANEL_DEFAULT_WIDTH
    return Math.max(Math.round(parsed), CONTEXT_PANEL_MIN_WIDTH)
  } catch {
    return CONTEXT_PANEL_DEFAULT_WIDTH
  }
}

/**
 * Foco pendiente al navegar desde un chip `path:line` de la Conversación hacia
 * la vista de archivo: `DiffView` lo consume para hacer scroll al hilo
 * una vez que el archivo correspondiente terminó de montarse, y lo limpian
 * (`clearPendingThreadFocus`) para no repetir el scroll en renders futuros.
 */
interface PendingThreadFocus {
  path: string
  line: number
  threadId: string
}

/** A diff line to scroll to once its file is on screen (a chat chip). */
export interface PendingLineFocus {
  path: string
  side: LineSide
  line: number
}

/**
 * The new-comment composer open under one diff line. `path` is the file on
 * that side (the OLD path of a renamed file for `LEFT`). `draft` prefills it
 * (an AI answer, "Use as comment"); `token` changes on every open so the
 * composer remounts with the new draft.
 */
export interface LineComposerTarget {
  path: string
  side: LineSide
  line: number
  draft?: string
  token: number
}

/**
 * An AI answer to put in a thread's reply box ("Use as reply" in the chat).
 * The thread's card appends it after anything already typed, then clears it
 * (`consumeReplyRequest`); nothing is posted.
 */
export interface ReplyRequest {
  threadId: string
  text: string
  token: number
}

let uiToken = 0
function nextToken(): number {
  uiToken += 1
  return uiToken
}
/**
 * Where `openPrAt` lands inside the review (the activity inbox's deep links):
 * a line thread in the file view, a thread in the Conversation, or just
 * the PR.
 */
export type PrFocusTarget =
  | { kind: 'line'; path: string; line: number; threadId: string }
  | { kind: 'conversation'; threadId: string }
  | { kind: 'overview' }

interface AppState {
  selectedPr: PullRequestSummary | null
  searchQuery: string
  /**
   * Open / Closed / All on the Home repo page: `'open'` is the dashboard
   * (with the stack board), the others list that repo through
   * `scm:listPullRequests`. Session only, back to `'open'` on another repo
   * (like `repoFilter`): no reason to remember "Closed" across launches.
   */
  repoStateFilter: PrStateFilter
  /** What the review's center shows. Reset to the Overview per PR. */
  reviewView: ReviewView
  /** The navigator's list (Layers | Files). Session only. */
  navMode: NavMode
  /** Docked navigator folded by the user (`xl`/`lg`). Session only. */
  navigatorCollapsed: boolean
  /** Navigator drawer open over the center (`md`/`sm`). */
  navigatorDrawerOpen: boolean
  /** Docked navigator width (px), dragged within its clamp. Session only. */
  navigatorWidth: number
  /** Context panel docked and shown (`xl`/`lg`). Session only, on by default. */
  contextPanelOpen: boolean
  /** Context panel drawer open over the center (`md`/`sm`). Closed by default. */
  contextDrawerOpen: boolean
  /** Context panel width (px), dragged from its left edge; persisted in `localStorage`. */
  contextPanelWidth: number
  /** The context panel's switch. Session only. */
  contextPanelMode: ContextPanelMode
  /**
   * The user unfolded the sidebar while reviewing: it stays a column on the
   * next PR too (this session). Off = the review folds it to its rail.
   */
  reviewSidebarExpanded: boolean
  /**
   * A layer shows only the lines it covers (`true`, default) or its files'
   * whole diff. Session only.
   */
  layerLinesOnly: boolean
  /** The diagram part picked last (see `DiagramSelection`); reset per PR and when the center changes view. */
  diagramSelection: DiagramSelection | null
  /** Bumped on every layer pick (even the same one again): the layer view scrolls to it again. */
  layerPickToken: number
  /**
   * Drawer de la lista de PRs (F16/T82): SOLO tiene efecto en los tiers donde
   * la sidebar no está acoplada (`md`/`sm`, ver `sidebarIsDrawer`): ahí el
   * rail de 56px queda siempre y este flag abre la lista encima. En `xl`/`lg`
   * la lista es una columna fija y este flag se ignora — así, al ensanchar la
   * ventana, no queda un overlay abierto encima de la columna.
   */
  sidebarOpen: boolean

  /**
   * File on screen: the file view's file, and the file a layer view shows
   * among its layer's files. Reset per PR.
   */
  selectedFilePath: string | null
  diffViewMode: DiffViewMode
  fileTreeMode: FileTreeMode
  wordWrap: boolean
  /**
   * Layer of the guided walkthrough on screen (`reviewView === 'layer'`), or
   * the last one picked. Reset per PR.
   */
  activeLayer: LayerRef | null

  /**
   * Thread focused in the diff (jumped to from the Comments view, a `path:line`
   * chip, or just created): its card is open and its line range highlighted.
   * Threads themselves always show under their line.
   */
  expandedThreadId: string | null
  pendingThreadFocus: PendingThreadFocus | null
  pendingLineFocus: PendingLineFocus | null
  lineComposer: LineComposerTarget | null
  replyRequest: ReplyRequest | null
  /**
   * Conversation-tab twin of `pendingThreadFocus`: the thread to scroll to
   * (and highlight, through `expandedThreadId`) once the threads load.
   */
  pendingConversationFocus: string | null
  /**
   * Bumped by `openPrAt`: the open review refetches its threads, so a comment
   * that arrived after the PR was opened is there to land on.
   */
  threadsRefreshToken: number

  /**
   * Per-provider SCM auth status: single source of truth for TitleBar,
   * Sidebar, Settings and the data hooks. Written by `useScmAuth`
   * (initial fetch + polling). `null` until the first answer.
   * `usePullRequests` refetches when it changes, so signing in clears the
   * "not authenticated" list without reloading the app.
   */
  scmAuth: Record<ScmProviderId, ScmAuthStatus> | null
  /** Last `scm:getSettings` / `scm:setGithubAccount` answer; `null` until loaded. */
  scmSettings: ScmSettingsInfo | null

  /**
   * Modal de settings (T12, engrane en TitleBar; forma multi-proveedor desde
   * T26). `aiModelInfo` es la última respuesta conocida de
   * `settings:get`/`settings:setAiProvider`/`settings:setProviderModel`
   * (selección efectiva de proveedor+modelo + catálogo): se guarda en el
   * store en vez de en estado local de un solo hook para que todos los
   * consumidores (el modal y el hint sutil del panel didáctico, `useSettings`
   * en ambos) compartan el mismo valor sin refetchear cada uno por su lado
   * innecesariamente.
   */
  settingsOpen: boolean
  /**
   * Page of the Settings dialog: the one a caller asked for, else the last
   * one visited this session (`general` at first). Session only.
   */
  settingsPage: SettingsPageId
  /**
   * How Settings opened, for the tiled layout where the page list and the
   * page take turns: `page` = straight to `settingsPage` (a caller named it),
   * `list` = the page list first.
   */
  settingsEntry: 'list' | 'page'
  /** The Cmd/Ctrl+K command palette (title bar "Jump to…" button). Session only. */
  commandPaletteOpen: boolean
  /** The last PRs opened this session, newest first (the collapsed sidebar rail). */
  recentPrs: PullRequestSummary[]
  /** Verdicts per PR (`prKey`) and layer (`layerVerdictKey`). Session only, never sent anywhere. */
  layerVerdicts: Record<string, Record<string, LayerVerdict>>
  aiModelInfo: AiSettingsInfo | null

  /** Left column: the queue or the inbox. Session only. */
  sidebarView: SidebarView
  /**
   * Docked sidebar (`xl`/`lg`) folded to the rail by the user (the sidebar's
   * own toggle or Cmd/Ctrl+B). Persisted in `localStorage`. Ignored on the
   * drawer tiers, where `sidebarOpen` rules.
   */
  sidebarCollapsed: boolean
  /**
   * Docked sidebar width the user dragged to (px), persisted in
   * `localStorage`; `null` = the tier's default (`SIDEBAR_WIDTH`). Painted
   * through `dockedSidebarWidth`, which clamps it against the current window.
   */
  sidebarWidth: number | null
  /**
   * Bumped after a write that changes PR data (a retarget): the PR list, the
   * open PR's detail and the stacks refetch when it changes.
   */
  scmDataVersion: number

  mainView: MainView
  homeRoute: HomeRoute
  /** Viewer filter of the repo page. Session only (like `repoStateFilter`). */
  repoFilter: ViewerFilter
  stackNav: StackNavContext | null

  selectPr: (pr: PullRequestSummary | null) => void
  /**
   * Back to the dashboard OVERVIEW (the Home buttons), keeping `selectedPr` for a
   * cheap return. Breadcrumb crumbs use `navigateHome` for a specific page.
   */
  goHome: () => void
  /** Shows a dashboard page (and the home view, if the review was on screen). */
  navigateHome: (route: HomeRoute) => void
  /** Back to the review of `selectedPr`; no-op without one. */
  showReview: () => void
  setRepoFilter: (filter: ViewerFilter) => void
  setRepoStateFilter: (filter: PrStateFilter) => void
  /**
   * Arms (or clears) the stack navigation BEFORE `selectPr`: `selectPr` keeps
   * it only while the picked PR is one of `keys`.
   */
  setStackNav: (nav: StackNavContext | null) => void
  toggleSidebarCollapsed: () => void
  /**
   * The ONE sidebar toggle (its own button, Cmd/Ctrl+B, the palette), by the
   * current window width: folds or unfolds the docked column on `xl`/`lg`,
   * opens or closes the drawer over the rail on `md`/`sm`.
   */
  toggleSidebarPanel: () => void
  /** Brings the sidebar up on `view` (a rail button): unfolds the column or opens the drawer. */
  expandSidebar: (view: SidebarView) => void
  /** Brings the sidebar up on the Inbox, whatever the tier (docked column unfolded, drawer opened). */
  showInbox: () => void
  /** Sets (clamped, persisted) or resets (`null`) the docked sidebar width. */
  setSidebarWidth: (width: number | null) => void
  /**
   * Swaps in a fresher summary of the SELECTED PR (same `prKey`) without the
   * reset `selectPr` does (tab, file, threads). No-op for any other PR.
   */
  replaceSelectedPr: (pr: PullRequestSummary) => void
  setSidebarView: (view: SidebarView) => void
  bumpScmData: () => void
  setSearchQuery: (query: string) => void
  /** Shows `view` in the review's center (closing the navigator drawer on narrow tiers). */
  setReviewView: (view: ReviewView) => void
  setNavMode: (mode: NavMode) => void
  /** Folds/unfolds the docked navigator, or opens/closes its drawer on narrow tiers. */
  toggleNavigator: () => void
  closeNavigatorDrawer: () => void
  setNavigatorWidth: (width: number) => void
  closeSidebar: () => void
  /**
   * Shows/hides the context panel: the docked column on `xl`/`lg` (title bar
   * button, the panel's own hide button, the palette), the drawer on `md`/`sm`.
   */
  toggleContextPanel: () => void
  /** Closes the context drawer of the narrow tiers (no-op otherwise). */
  closeContextDrawer: () => void
  /** Sets the context panel width (clamped against the window and persisted). */
  setContextPanelWidth: (width: number) => void
  setContextPanelMode: (mode: ContextPanelMode) => void
  /**
   * Shows Ask AI in the context panel, opening the panel. `fromDiff` (context
   * just added from a diff line or thread): on the drawer tiers the panel
   * would cover the diff, so it stays closed there.
   */
  openAskPanel: (fromDiff?: boolean) => void
  setSelectedFilePath: (path: string | null) => void
  setDiffViewMode: (mode: DiffViewMode) => void
  setFileTreeMode: (mode: FileTreeMode) => void
  toggleWordWrap: () => void
  setLayerLinesOnly: (only: boolean) => void
  /** Picks a layer (and the file to show with it) without changing the view; `null` clears it. */
  setActiveLayer: (ref: LayerRef | null, path?: string) => void
  /** Shows the layer view on `ref` (navigator in Layers mode), on `path` when given. */
  openLayer: (ref: LayerRef, path: string | null) => void
  /**
   * Shows the file view on `path`, the navigator in Files mode (or kept in
   * Layers mode for a file no layer covers).
   */
  openFile: (path: string, navMode?: NavMode) => void
  /**
   * Records the diagram part the reviewer picked (`null` clears it) and shows
   * the context panel's Selected card: docked, the panel opens on its context
   * view; its "Open layer" button then opens the part's layer.
   */
  selectDiagramNode: (selection: DiagramSelection | null) => void
  setExpandedThreadId: (threadId: string | null) => void
  /** Shows the file view on `path` with the thread `threadId` opened and scrolled to. */
  openLineThread: (path: string, line: number, threadId: string) => void
  clearPendingThreadFocus: () => void
  /** The file view on `path`, scrolled to `line` (a chat chip). */
  jumpToLine: (path: string, side: LineSide, line: number) => void
  clearPendingLineFocus: () => void
  /**
   * Opens the new-comment composer under a line. With `navigate` (from the
   * chat) also shows the file view on that file and scrolls there.
   */
  openLineComposer: (
    target: { path: string; side: LineSide; line: number; draft?: string },
    navigate?: boolean,
  ) => void
  closeLineComposer: () => void
  /**
   * The thread's reply box gets `text` (`ReplyRequest`): in the file view for
   * a thread on a file, in the Conversation for a PR-level one (no `path`).
   */
  requestThreadReply: (thread: {
    threadId: string
    path?: string
    line?: number
    text: string
  }) => void
  /** Drops the reply request once a card applied it (no-op when a newer one replaced it). */
  consumeReplyRequest: (token: number) => void
  /** The Conversation, scrolled to the thread (opened and ringed). */
  openConversationThread: (threadId: string) => void
  clearPendingConversationFocus: () => void
  /**
   * `selectPr` plus a landing spot, in one go (`selectPr` alone clears any
   * focus). Used by the activity inbox.
   */
  openPrAt: (pr: PullRequestSummary, target: PrFocusTarget) => void
  setScmAuth: (statuses: Record<ScmProviderId, ScmAuthStatus>) => void
  setScmSettings: (info: ScmSettingsInfo) => void
  /**
   * Opens Settings on `page`, or on the last page of the session. Anything
   * that is not a page id is ignored, so it can be passed straight as an
   * `onClick` (the click event then opens the last page).
   */
  openSettings: (page?: SettingsPageId | SyntheticEvent) => void
  /** The page the Settings dialog shows (its page list). */
  setSettingsPage: (page: SettingsPageId) => void
  closeSettings: () => void
  openCommandPalette: () => void
  closeCommandPalette: () => void
  /** Sets (or, with `null`, clears) the verdict of one layer of one PR. */
  setLayerVerdict: (prKey: string, layer: string, verdict: LayerVerdict | null) => void
  setAiModelInfo: (info: AiSettingsInfo) => void
}

export const useAppStore = create<AppState>((set, get) => ({
  selectedPr: null,
  searchQuery: '',
  repoStateFilter: 'open',
  reviewView: 'overview',
  navMode: 'layers',
  navigatorCollapsed: false,
  navigatorDrawerOpen: false,
  navigatorWidth: NAVIGATOR_DEFAULT_WIDTH,
  contextPanelOpen: true,
  contextDrawerOpen: false,
  contextPanelWidth: readInitialContextPanelWidth(),
  contextPanelMode: 'context',
  reviewSidebarExpanded: false,
  layerLinesOnly: true,
  diagramSelection: null,
  layerPickToken: 0,
  sidebarOpen: false,

  selectedFilePath: null,
  diffViewMode: 'split',
  fileTreeMode: 'tree',
  // Wrap activado por defecto (T49): sin wrap las líneas largas obligan a
  // scroll horizontal y en split el lado nuevo arranca fuera de la vista.
  wordWrap: true,
  activeLayer: null,

  expandedThreadId: null,
  pendingThreadFocus: null,
  pendingLineFocus: null,
  lineComposer: null,
  replyRequest: null,
  pendingConversationFocus: null,
  threadsRefreshToken: 0,

  scmAuth: null,
  scmSettings: null,

  settingsOpen: false,
  settingsPage: DEFAULT_SETTINGS_PAGE,
  settingsEntry: 'list',
  commandPaletteOpen: false,
  recentPrs: [],
  layerVerdicts: {},
  aiModelInfo: null,

  sidebarView: 'queue',
  sidebarCollapsed: readInitialSidebarCollapsed(),
  sidebarWidth: readInitialSidebarWidth(),
  scmDataVersion: 0,

  mainView: 'home',
  homeRoute: { kind: 'overview' },
  repoFilter: 'all',
  stackNav: null,

  selectPr: (pr) =>
    set((state) => ({
      selectedPr: pr,
      // A PR opens the review; clearing the selection shows the dashboard.
      mainView: pr ? 'review' : 'home',
      // The stack context survives only while the PR is in that stack.
      stackNav:
        pr && state.stackNav && state.stackNav.keys.includes(prKey(pr.repo, pr.number))
          ? state.stackNav
          : null,
      reviewView: 'overview',
      selectedFilePath: null,
      activeLayer: null,
      diagramSelection: null,
      navigatorDrawerOpen: false,
      contextDrawerOpen: false,
      recentPrs: pr
        ? [
            pr,
            ...state.recentPrs.filter(
              (recent) => prKey(recent.repo, recent.number) !== prKey(pr.repo, pr.number),
            ),
          ].slice(0, MAX_RECENT_PRS)
        : state.recentPrs,
      expandedThreadId: null,
      pendingThreadFocus: null,
      pendingLineFocus: null,
      lineComposer: null,
      replyRequest: null,
      pendingConversationFocus: null,
      // Elegir un PR cierra el drawer de la lista (F16/T82): en `md`/`sm` la
      // lista tapa el centro, y el gesto natural tras elegir es ver el PR.
      sidebarOpen: false,
    })),
  goHome: () =>
    set({
      mainView: 'home',
      homeRoute: { kind: 'overview' },
      sidebarOpen: false,
      navigatorDrawerOpen: false,
      contextDrawerOpen: false,
    }),
  navigateHome: (route) =>
    set((state) => {
      // Both filters belong to a repo page: a new repo starts at "All" and "Open".
      const newRepo =
        route.kind === 'repo' &&
        !(state.homeRoute.kind === 'repo' && state.homeRoute.repoKey === route.repoKey)
      return {
        mainView: 'home',
        homeRoute: sameRoute(state.homeRoute, route) ? state.homeRoute : route,
        repoFilter: newRepo ? 'all' : state.repoFilter,
        repoStateFilter: newRepo ? 'open' : state.repoStateFilter,
        sidebarOpen: false,
        navigatorDrawerOpen: false,
        contextDrawerOpen: false,
      }
    }),
  showReview: () => set((state) => (state.selectedPr ? { mainView: 'review' } : {})),
  setRepoFilter: (filter) => set({ repoFilter: filter }),
  setRepoStateFilter: (filter) => set({ repoStateFilter: filter }),
  setStackNav: (nav) => set({ stackNav: nav }),
  toggleSidebarCollapsed: () =>
    set((state) => {
      const collapsed = !state.sidebarCollapsed
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(collapsed))
      } catch {
        // Session-only when storage is unavailable.
      }
      return { sidebarCollapsed: collapsed }
    }),
  toggleSidebarPanel: () => {
    const state = get()
    if (sidebarIsDrawer(widthTier(window.innerWidth))) {
      set({ sidebarOpen: !state.sidebarOpen })
    } else if (state.mainView === 'review' && state.selectedPr) {
      // The review folds the column by default; the user's choice lasts the session.
      set({ reviewSidebarExpanded: !state.reviewSidebarExpanded })
    } else {
      get().toggleSidebarCollapsed()
    }
  },
  expandSidebar: (view) => {
    if (sidebarIsDrawer(widthTier(window.innerWidth))) {
      set({ sidebarView: view, sidebarOpen: true })
      return
    }
    set({ sidebarView: view })
    const state = get()
    if (state.mainView === 'review' && state.selectedPr) set({ reviewSidebarExpanded: true })
    else if (state.sidebarCollapsed) get().toggleSidebarCollapsed()
  },
  showInbox: () => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'false')
    } catch {
      // Session-only when storage is unavailable.
    }
    set({
      sidebarView: 'inbox',
      sidebarCollapsed: false,
      reviewSidebarExpanded: true,
      sidebarOpen: true,
    })
  },
  setSidebarWidth: (width) => {
    const next = width === null ? null : clampSidebarWidth(width, window.innerWidth)
    try {
      if (next === null) window.localStorage.removeItem(SIDEBAR_WIDTH_KEY)
      else window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(next))
    } catch {
      // Session-only when storage is unavailable.
    }
    set({ sidebarWidth: next })
  },
  replaceSelectedPr: (pr) =>
    set((state) =>
      state.selectedPr &&
      prKey(state.selectedPr.repo, state.selectedPr.number) === prKey(pr.repo, pr.number)
        ? { selectedPr: { ...state.selectedPr, ...pr } }
        : {},
    ),
  setSidebarView: (view) => set({ sidebarView: view }),
  bumpScmData: () => set((state) => ({ scmDataVersion: state.scmDataVersion + 1 })),
  setSearchQuery: (query) => set({ searchQuery: query }),
  setReviewView: (view) =>
    set((state) => ({
      reviewView: view,
      navigatorDrawerOpen: false,
      // A remounted diagram no longer marks the part: the Selected card would point at nothing.
      diagramSelection: view === state.reviewView ? state.diagramSelection : null,
    })),
  setNavMode: (mode) => set({ navMode: mode }),
  toggleNavigator: () =>
    set((state) =>
      reviewColumnsAreDrawers(widthTier(window.innerWidth))
        ? { navigatorDrawerOpen: !state.navigatorDrawerOpen }
        : { navigatorCollapsed: !state.navigatorCollapsed },
    ),
  closeNavigatorDrawer: () => set({ navigatorDrawerOpen: false }),
  setNavigatorWidth: (width) => set({ navigatorWidth: clampNavigatorWidth(width) }),
  closeSidebar: () => set({ sidebarOpen: false }),
  toggleContextPanel: () =>
    set((state) =>
      reviewColumnsAreDrawers(widthTier(window.innerWidth))
        ? { contextDrawerOpen: !state.contextDrawerOpen }
        : { contextPanelOpen: !state.contextPanelOpen },
    ),
  closeContextDrawer: () => set({ contextDrawerOpen: false }),
  setContextPanelWidth: (width) => {
    const viewport = window.innerWidth
    const clamped = clampContextWidth(width, viewport, reviewLeftFootprint(get(), viewport))
    // Best-effort: without storage the resize still works for the session.
    try {
      window.localStorage.setItem(CONTEXT_PANEL_WIDTH_KEY, String(clamped))
    } catch {
      // Session-only when storage is unavailable.
    }
    set({ contextPanelWidth: clamped })
  },
  setContextPanelMode: (mode) => set({ contextPanelMode: mode }),
  openAskPanel: (fromDiff = false) => {
    set({ contextPanelMode: 'ask' })
    if (reviewColumnsAreDrawers(widthTier(window.innerWidth))) {
      // On the narrow tiers the drawer covers the diff the context came from.
      if (!fromDiff) set({ contextDrawerOpen: true })
      return
    }
    set({ contextPanelOpen: true })
  },
  setSelectedFilePath: (path) => set({ selectedFilePath: path }),
  setDiffViewMode: (mode) => set({ diffViewMode: mode }),
  setFileTreeMode: (mode) => set({ fileTreeMode: mode }),
  toggleWordWrap: () => set((state) => ({ wordWrap: !state.wordWrap })),
  setLayerLinesOnly: (only) => set({ layerLinesOnly: only }),
  setActiveLayer: (ref, path) =>
    set((state) => ({
      activeLayer: ref,
      selectedFilePath: path ?? state.selectedFilePath,
    })),
  openLayer: (ref, path) =>
    set((state) => ({
      reviewView: 'layer',
      navMode: 'layers',
      navigatorDrawerOpen: false,
      activeLayer: ref,
      layerPickToken: state.layerPickToken + 1,
      selectedFilePath: path ?? state.selectedFilePath,
      // Jumping to a layer is a different intent than following a thread.
      expandedThreadId: null,
      pendingThreadFocus: null,
    })),
  openFile: (path, navMode = 'files') =>
    set({
      reviewView: 'file',
      navMode,
      navigatorDrawerOpen: false,
      selectedFilePath: path,
    }),
  selectDiagramNode: (selection) => {
    set({ diagramSelection: selection })
    if (!selection) return
    set({ contextPanelMode: 'context' })
    if (!reviewColumnsAreDrawers(widthTier(window.innerWidth))) set({ contextPanelOpen: true })
  },
  setExpandedThreadId: (threadId) => set({ expandedThreadId: threadId }),
  openLineThread: (path, line, threadId) =>
    set({
      reviewView: 'file',
      navMode: 'files',
      navigatorDrawerOpen: false,
      selectedFilePath: path,
      expandedThreadId: threadId,
      pendingThreadFocus: { path, line, threadId },
    }),
  clearPendingThreadFocus: () => set({ pendingThreadFocus: null }),
  jumpToLine: (path, side, line) =>
    set({
      reviewView: 'file',
      navMode: 'files',
      navigatorDrawerOpen: false,
      selectedFilePath: path,
      pendingLineFocus: { path, side, line },
      pendingThreadFocus: null,
    }),
  clearPendingLineFocus: () => set({ pendingLineFocus: null }),
  openLineComposer: (target, navigate = false) =>
    set({
      lineComposer: { ...target, token: nextToken() },
      ...(navigate
        ? {
            reviewView: 'file' as const,
            navMode: 'files' as const,
            navigatorDrawerOpen: false,
            selectedFilePath: target.path,
            pendingLineFocus: { path: target.path, side: target.side, line: target.line },
            pendingThreadFocus: null,
          }
        : {}),
    }),
  closeLineComposer: () => set({ lineComposer: null }),
  requestThreadReply: ({ threadId, path, line, text }) =>
    set({
      ...(path === undefined
        ? {
            reviewView: 'conversation' as const,
            pendingConversationFocus: threadId,
          }
        : {
            reviewView: 'file' as const,
            navMode: 'files' as const,
            selectedFilePath: path,
            pendingThreadFocus: { path, line: line ?? 0, threadId },
          }),
      navigatorDrawerOpen: false,
      expandedThreadId: threadId,
      pendingLineFocus: null,
      replyRequest: { threadId, text, token: nextToken() },
    }),
  consumeReplyRequest: (token) =>
    set((state) => (state.replyRequest?.token === token ? { replyRequest: null } : {})),
  openConversationThread: (threadId) =>
    set({
      reviewView: 'conversation',
      navigatorDrawerOpen: false,
      expandedThreadId: threadId,
      pendingConversationFocus: threadId,
    }),
  clearPendingConversationFocus: () => set({ pendingConversationFocus: null }),
  openPrAt: (pr, target) => {
    get().selectPr(pr)
    set((state) => ({ threadsRefreshToken: state.threadsRefreshToken + 1 }))
    if (target.kind === 'line') {
      get().openLineThread(target.path, target.line, target.threadId)
    } else if (target.kind === 'conversation') {
      get().openConversationThread(target.threadId)
    }
  },
  // The auth poll answers every 3 s while a provider waits for a session; an
  // unchanged answer must not hand subscribers (Home, Sidebar) a new object.
  setScmAuth: (statuses) =>
    set((state) =>
      state.scmAuth !== null && JSON.stringify(state.scmAuth) === JSON.stringify(statuses)
        ? state
        : { scmAuth: statuses },
    ),
  setScmSettings: (info) => set({ scmSettings: info }),
  openSettings: (page) =>
    set(
      isSettingsPageId(page)
        ? {
            settingsOpen: true,
            commandPaletteOpen: false,
            settingsPage: page,
            settingsEntry: 'page',
          }
        : { settingsOpen: true, commandPaletteOpen: false, settingsEntry: 'list' },
    ),
  setSettingsPage: (page) => set({ settingsPage: page }),
  openCommandPalette: () => set({ commandPaletteOpen: true }),
  closeCommandPalette: () => set({ commandPaletteOpen: false }),
  setLayerVerdict: (key, layer, verdict) =>
    set((state) => {
      const current = { ...(state.layerVerdicts[key] ?? {}) }
      if (verdict) current[layer] = verdict
      else delete current[layer]
      return { layerVerdicts: { ...state.layerVerdicts, [key]: current } }
    }),
  closeSettings: () => set({ settingsOpen: false }),
  setAiModelInfo: (info) => set({ aiModelInfo: info }),
}))

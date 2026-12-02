/**
 * Reglas de layout responsivo (F16) en UN solo lugar: cortes de tier, anchos
 * de la sidebar y clamp de las columnas del review. Vive en `lib/` (no en el hook ni
 * en el store) porque lo consumen los tres: `use-layout-tier.ts` para
 * clasificar, `app-store.ts` al arrastrar el panel y `DidacticPanel` al
 * pintarlo — si el clamp del arrastre y el del render no fueran la MISMA
 * función, el panel "saltaría" al soltar.
 *
 * Los cortes salen del mapa de tiling de `.agents/PLAN.md` § F16: una ventana
 * partida a la mitad de un monitor 1080p mide 960px (tier `md`), un cuarto
 * mide 960x540 (`md`/`xshort`), la mitad horizontal 1920x540 (`xl`/`xshort`).
 */

export type WidthTier = 'xl' | 'lg' | 'md' | 'sm'
export type HeightTier = 'tall' | 'short' | 'xshort'

/** Anchos de corte (px). `md` es "media pantalla de 1080p"; `sm`, una laptop partida. */
export const WIDTH_BREAKPOINTS = { xl: 1360, lg: 1040, md: 760 } as const
export const HEIGHT_BREAKPOINTS = { tall: 700, short: 560 } as const

/**
 * Ancho de la sidebar acoplada por tier; en `md`/`sm` no está acoplada: el
 * rail de 56px queda siempre y la lista se abre como drawer encima.
 */
export const SIDEBAR_WIDTH: Record<WidthTier, number> = { xl: 280, lg: 240, md: 0, sm: 0 }

/**
 * Docked sidebar drag limits (px). The rail it folds to is 56px
 * (`SidebarRail`, `w-14`), and the rail is all the drawer tiers dock.
 */
export const SIDEBAR_MIN_WIDTH = 220
const SIDEBAR_MAX_WIDTH = 480
/** Most of the viewport a dragged sidebar may take. */
const SIDEBAR_MAX_FRACTION = 0.32
export const SIDEBAR_RAIL_WIDTH = 56

/**
 * Ancho mínimo que se le respeta al panel CENTRAL al clampear el panel de contexto: por
 * debajo de esto el diff vuelve a ser la astilla de 40px que motivó F16.
 */
const MIN_CENTER_WIDTH = 420

/** Most of the viewport the docked context panel may take, per tier. */
const CONTEXT_MAX_FRACTION: Record<WidthTier, number> = { xl: 0.4, lg: 0.32, md: 0.45, sm: 0.6 }

/** Right-hand context panel of the review (Activity / This layer / Ask AI). */
export const CONTEXT_PANEL_DEFAULT_WIDTH = 300
export const CONTEXT_PANEL_MIN_WIDTH = 260

/** Left navigator of the review (Layers | Files): default and drag limits. */
export const NAVIGATOR_DEFAULT_WIDTH = 240
export const NAVIGATOR_MIN_WIDTH = 200
export const NAVIGATOR_MAX_WIDTH = 360

/** Por debajo de este ancho REAL de panel, el split diff deja de ser legible (2x280). */
export const SPLIT_DIFF_MIN_WIDTH = 560

export function widthTier(width: number): WidthTier {
  if (width >= WIDTH_BREAKPOINTS.xl) return 'xl'
  if (width >= WIDTH_BREAKPOINTS.lg) return 'lg'
  if (width >= WIDTH_BREAKPOINTS.md) return 'md'
  return 'sm'
}

export function heightTier(height: number): HeightTier {
  if (height >= HEIGHT_BREAKPOINTS.tall) return 'tall'
  if (height >= HEIGHT_BREAKPOINTS.short) return 'short'
  return 'xshort'
}

/** `true` cuando la sidebar se comporta como drawer overlay en vez de columna. */
export function sidebarIsDrawer(tier: WidthTier): boolean {
  return SIDEBAR_WIDTH[tier] === 0
}

/**
 * The review's side columns (navigator, context panel) dock on `xl`/`lg`
 * only; on `md`/`sm` each opens as a drawer over the center, which always
 * keeps the room.
 */
export function reviewColumnsAreDrawers(tier: WidthTier): boolean {
  return tier === 'md' || tier === 'sm'
}

/**
 * Painted width of the docked context panel: the user's preferred width,
 * clamped against the CURRENT viewport. The maximum is the smaller of the
 * tier's fraction and "what is left after giving the center
 * `MIN_CENTER_WIDTH`" next to everything docked on the left (`leftFootprint`:
 * the sidebar or its rail plus the navigator). The stored value stays the
 * preference: it comes back when the window widens.
 */
export function clampContextWidth(
  preferred: number,
  viewportWidth: number,
  leftFootprint: number = SIDEBAR_WIDTH[widthTier(viewportWidth)],
): number {
  const tier = widthTier(viewportWidth)
  const byFraction = viewportWidth * CONTEXT_MAX_FRACTION[tier]
  const byCenter = viewportWidth - leftFootprint - MIN_CENTER_WIDTH
  const max = Math.max(CONTEXT_PANEL_MIN_WIDTH, Math.round(Math.min(byFraction, byCenter)))
  return Math.min(Math.max(Math.round(preferred), CONTEXT_PANEL_MIN_WIDTH), max)
}

/** A dragged navigator width, within its limits. */
export function clampNavigatorWidth(preferred: number): number {
  return Math.min(Math.max(Math.round(preferred), NAVIGATOR_MIN_WIDTH), NAVIGATOR_MAX_WIDTH)
}

/** A dragged sidebar width, clamped against the viewport it is painted in. */
export function clampSidebarWidth(preferred: number, viewportWidth: number): number {
  const max = Math.max(
    SIDEBAR_MIN_WIDTH,
    Math.round(Math.min(SIDEBAR_MAX_WIDTH, viewportWidth * SIDEBAR_MAX_FRACTION)),
  )
  return Math.min(Math.max(Math.round(preferred), SIDEBAR_MIN_WIDTH), max)
}

/**
 * Width the docked sidebar is painted at: the tier's default until the user
 * drags it (`preferred === null`), then their width clamped against the
 * CURRENT viewport. Like the context panel, the stored value is the
 * preference: tiling the window shrinks the column, widening it brings the
 * preference back. 0 on drawer tiers (the sidebar is an overlay there).
 */
export function dockedSidebarWidth(preferred: number | null, viewportWidth: number): number {
  const tier = widthTier(viewportWidth)
  if (sidebarIsDrawer(tier)) return 0
  if (preferred === null) return SIDEBAR_WIDTH[tier]
  return clampSidebarWidth(preferred, viewportWidth)
}

/**
 * Room the left column takes from the center: the rail when folded, and
 * always the rail on the drawer tiers (the open drawer covers the page, it
 * takes no room of its own).
 */
export function sidebarFootprint(
  preferred: number | null,
  collapsed: boolean,
  viewportWidth: number,
): number {
  if (sidebarIsDrawer(widthTier(viewportWidth))) return SIDEBAR_RAIL_WIDTH
  return collapsed ? SIDEBAR_RAIL_WIDTH : dockedSidebarWidth(preferred, viewportWidth)
}

/** Preferred width (px) of each narrow-tier drawer, before `drawerWidth` clamps it. */
export const DRAWER_WIDTH = { sidebar: 300, navigator: 280, context: 360 } as const
/** Most of its container a drawer may cover: the scrim beside it stays a visible way out. */
const DRAWER_MAX_FRACTION = 0.85

/**
 * Width a drawer is painted at: its preferred width, never more than 85% of
 * the container it slides over (the window row for the PR list, the review
 * row for the navigator and the context panel). `null` = not measured yet.
 */
export function drawerWidth(preferred: number, containerWidth: number | null): number {
  if (containerWidth === null) return preferred
  return Math.max(0, Math.min(preferred, Math.round(containerWidth * DRAWER_MAX_FRACTION)))
}

import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { test as base, expect, chromium } from '@playwright/test'
import type { Browser, BrowserContext, CDPSession, Locator, Page, TestInfo } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { reportSwept, sweepOrphanedOpencodeServers } from './opencode-sweep'

declare global {
  interface Window {
    // Superficie IPC del preload (window.minerva). Tipada de verdad en
    // src/shared/ipc.ts; aquí opaca a propósito: los specs la ejercitan como
    // caja negra, igual que hacían las suites CDP legacy.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    minerva: any
  }
}

const require = createRequire(join(process.cwd(), 'package.json'))
const electronPath = require('electron') as unknown as string

export interface MinervaApp {
  proc: ChildProcess
  browser: Browser
  context: BrowserContext
}

export interface LaunchOptions {
  /**
   * Env extra mezclado SOBRE el default del fixture. Un valor `undefined`
   * BORRA la variable (p. ej. `{ MINERVA_MOCK_AI: undefined }` lanza con IA
   * real del proveedor activo — lo usa el paso condicional de settings).
   */
  env?: Record<string, string | undefined>
  /** Ejecutable alterno (p. ej. el binario empaquetado de dist/). Default: el Electron de node_modules. */
  executable?: string
  /**
   * Args ANTES de `--remote-debugging-port=0`. Default `['out/main/index.js']`;
   * el binario empaquetado no lleva script (pasar `[]`).
   */
  args?: string[]
}

/**
 * Lanza la app construida (`out/main/index.js`; el script `test:e2e` corre
 * `electron-vite build` antes) y conecta Playwright por CDP.
 *
 * DELIBERADAMENTE no se usa `_electron.launch`: con Electron 43 +
 * Playwright 1.62, `electronApp.close()` se queda colgado para siempre en
 * ciertos escenarios (p. ej. tras copiar al clipboard) aunque el proceso de
 * Electron salga limpio e inmediato — bug conocido y cerrado como "not
 * planned" (microsoft/playwright#39248); el cuelgue contamina el teardown
 * del worker (120s + exit 1) y ni SIGKILL lo destraba. Con
 * `connectOverCDP` el teardown es una desconexión de WebSocket (nunca
 * espera al app) y el ciclo de vida del proceso es nuestro.
 *
 * Env del lanzamiento:
 * - `MINERVA_MOCK=1` + `MINERVA_MOCK_AI=1`: universo shopwave + IA mock
 *   determinista (mismo contrato que las suites smoke legacy).
 * - `MINERVA_USER_DATA_DIR`: settings, cache de análisis y snapshots parten
 *   de CERO en cada test y no pisan el userData real — reemplaza toda la
 *   limpieza manual de estado que las suites CDP hacían al arrancar.
 */
export async function launchMinerva(
  userDataDir: string,
  opts: LaunchOptions = {},
): Promise<MinervaApp> {
  const env: Record<string, string | undefined> = {
    ...process.env,
    MINERVA_MOCK: '1',
    MINERVA_MOCK_AI: '1',
    // Kill switch explícito del updater (F17/T94): hoy ya queda `disabled` por
    // `!app.isPackaged` (`resolveUpdaterCapability`, `main/updater/capability.ts`),
    // pero blindarlo acá evita que el día que `packaged.spec.ts` u otro spec
    // corra el binario empaquetado de verdad, el updater real se active sin
    // que el spec lo pida. `MINERVA_MOCK_UPDATER` (que pasan los tests de
    // `updater.spec.ts` vía `opts.env`) se resuelve ANTES que este kill switch
    // en `initUpdater()` (`main/updater/updater.ts`), así que no se pisan.
    MINERVA_UPDATER: 'off',
    // No macOS menu bar item (`src/main/tray/tray-service.ts`): a test run must not
    // add an owl to the user's menu bar. The setting itself still saves.
    MINERVA_TRAY: 'off',
    // Open VSX theme search/install answers from main's in-memory registry
    // (`src/main/theme/open-vsx-fake.ts`): e2e never touches open-vsx.org.
    MINERVA_MOCK_OPEN_VSX: '1',
    MINERVA_USER_DATA_DIR: userDataDir,
    // Terminals hosted inside an Electron app (VS Code, T3 Code…) export this, and it
    // turns the spawned Electron into plain Node ("does not provide an export named
    // 'BrowserWindow'", exit 1). Always strip it.
    ELECTRON_RUN_AS_NODE: undefined,
    ...opts.env,
  }
  for (const key of Object.keys(env)) {
    if (env[key] === undefined) delete env[key]
  }
  const proc = spawn(
    opts.executable ?? electronPath,
    [...(opts.args ?? ['out/main/index.js']), '--remote-debugging-port=0'],
    {
      env: env as NodeJS.ProcessEnv,
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  )
  const wsEndpoint = await new Promise<string>((resolve, reject) => {
    let buf = ''
    const onData = (d: Buffer) => {
      buf += d.toString()
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/)
      if (m) {
        proc.stderr?.off('data', onData)
        resolve(m[1])
      }
    }
    proc.stderr?.on('data', onData)
    proc.once('exit', (code) =>
      reject(new Error('Electron murió antes de exponer CDP (código ' + code + ')')),
    )
    setTimeout(() => reject(new Error('timeout esperando el endpoint DevTools')), 15_000)
  })
  // Seguir drenando stderr: si el pipe se llena, Electron se bloquea al escribir.
  proc.stderr?.resume()
  const browser = await chromium.connectOverCDP(wsEndpoint)
  return { proc, browser, context: browser.contexts()[0] }
}

/**
 * Desconecta el CDP y termina el proceso. SIGTERM con escalada corta a
 * SIGKILL: un exit limpio tarda <1s; si tarda más es el cuelgue de shutdown
 * de Chromium bajo Xvfb (clipboard/X11) y esperar no lo arregla.
 *
 * Al final barre el server de `opencode` si quedó huérfano (F20): la limpieza
 * REAL es `stopOpencodeServer()` en el `before-quit` de main, pero si algún
 * camino se la saltea, cada launch deja ~300 MB colgados — con 39 tests eso
 * llenaba la RAM de la máquina. Se hace por test, no solo al final de la suite,
 * para que un leak no se arrastre por toda la corrida; y se loguea CUÁL test lo
 * dejó, porque el barrido silencioso taparía la regresión. Solo toca procesos
 * huérfanos de la suite — ver `./opencode-sweep.ts`.
 */
export async function closeMinerva(app: MinervaApp): Promise<void> {
  await app.browser.close().catch(() => {})
  app.proc.kill('SIGTERM')
  await new Promise<void>((resolve) => {
    if (app.proc.exitCode !== null) return resolve()
    const killer = setTimeout(() => {
      app.proc.kill('SIGKILL')
      resolve()
    }, 3_000)
    app.proc.once('exit', () => {
      clearTimeout(killer)
      resolve()
    })
  })
  reportSwept('close', sweepOrphanedOpencodeServers())
}

/** Espera la ventana principal lista (lista de PRs mock cargada). */
export async function mainWindow(app: MinervaApp): Promise<Page> {
  let page = app.context.pages().find((p) => !p.url().includes('#didactic'))
  if (!page) {
    page = await app.context.waitForEvent('page', { timeout: 15_000 })
  }
  await page.waitForLoadState('domcontentloaded')
  await expect(page.getByText('apply-coupon').first()).toBeVisible({ timeout: 20_000 })
  return page
}

/**
 * Cambia el tamaño del viewport de una ventana de Electron (F16/T88).
 *
 * `page.setViewportSize()` NO sirve acá: con `connectOverCDP` la página vive en
 * una ventana que Playwright no creó, y ese método exige un contexto propio. La
 * vía que sí funciona es `Emulation.setDeviceMetricsOverride` por CDP — es lo
 * que usó la sonda con la que se midió el diagnóstico de F16 (el diff de 40px a
 * 960x540). La sesión CDP se cachea por página: al detachear, Chromium revierte
 * los overrides de esa sesión.
 *
 * Espera a que `window.innerWidth/Height` reflejen el tamaño pedido, así el
 * llamador no tiene que dormir a ciegas esperando el relayout de React.
 */
const cdpSessions = new WeakMap<Page, CDPSession>()

export async function setViewport(page: Page, width: number, height: number): Promise<void> {
  let session = cdpSessions.get(page)
  if (!session) {
    session = await page.context().newCDPSession(page)
    cdpSessions.set(page, session)
  }
  await session.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await page.waitForFunction(
    ([w, h]) => window.innerWidth === w && window.innerHeight === h,
    [width, height] as const,
  )
}

/** The sidebar's pull request list (column or drawer). */
export function prList(page: Page): Locator {
  return page.getByTestId('pr-list')
}

/**
 * Opens a PR from the sidebar list. While a PR is under review the sidebar
 * sits as its rail: unfold it first (it stays unfolded for the session).
 */
export async function openPrFromList(page: Page, title: string): Promise<void> {
  if ((await prList(page).count()) === 0) await page.getByTestId('sidebar-toggle').click()
  await prList(page).getByText(title).first().click()
}

/** A center view the review navigator's Layers mode lists. */
export type ReviewViewId =
  | 'overview'
  | 'conversation'
  | 'architecture'
  | 'endpoints'
  | 'schema'
  | 'setup'
  | 'cloud'

/** The navigator entry of a center view (Overview, Conversation, an analysis section). */
export function navItem(page: Page, view: ReviewViewId): Locator {
  return page.locator('[data-testid="nav-item"][data-view="' + view + '"]')
}

/**
 * Brings the review navigator up (its drawer on the narrow tiers, its
 * column when folded) on `mode` (Layers by default).
 */
export async function showNavigator(page: Page, mode: 'Layers' | 'Files' = 'Layers'): Promise<void> {
  // The PR's detail first: until it lands there is no header, navigator or toggle.
  await expect(page.getByTestId('review-layout')).toBeVisible({ timeout: 20_000 })
  if ((await page.getByTestId('review-navigator').count()) === 0) {
    const drawerToggle = page.getByTestId('navigator-drawer-toggle')
    if ((await drawerToggle.count()) > 0) await drawerToggle.click()
    else await page.getByTestId('navigator-toggle').click()
  }
  // By id, not name: the helpers work in every UI language.
  const tab = page.locator('#review-nav-' + mode.toLowerCase())
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
}

/** Shows a view in the review's center from the navigator's Layers mode. */
export async function showReviewView(page: Page, view: ReviewViewId): Promise<void> {
  await showNavigator(page, 'Layers')
  await navItem(page, view).click()
  await expect(page.getByTestId('review-center')).toHaveAttribute('data-view', view)
}

/** The navigator's Files mode, and `path`'s full diff in the center (the first file without one). */
export async function showFiles(page: Page, path?: string): Promise<void> {
  if (path) {
    await showNavigator(page, 'Files')
    await page.getByTestId('file-tree').locator('[title="' + path + '"]').first().click()
  } else {
    // "Show Files" (palette): the file view on the picked file, else the PR's first file.
    await page.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+k')
    await page.keyboard.type('Show Files')
    await page.getByRole('option', { name: /Show Files/ }).first().click()
  }
  await expect(page.getByTestId('review-center')).toHaveAttribute('data-view', 'file')
}

/**
 * Opens the Overview's "Details" card (author, branches, commits, the
 * provider link, each reviewer's vote, checks, work items, labels). No-op
 * when it is already open.
 */
export async function openPrDetails(page: Page): Promise<void> {
  if ((await page.getByTestId('review-center').getAttribute('data-view')) !== 'overview') {
    await showReviewView(page, 'overview')
  }
  const toggle = page.getByTestId('overview-details').locator('button[aria-expanded]').first()
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await expect(page.getByTestId('pr-details')).toBeVisible()
}

/**
 * Opens the header's stack chip panel: the stack map, the branches and
 * "Change target branch…". No-op when it is already open.
 */
export async function openStackPanel(page: Page): Promise<void> {
  const chip = page.getByTestId('stack-chip')
  if ((await chip.getAttribute('aria-expanded')) !== 'true') await chip.click()
  await expect(page.getByTestId('stack-panel')).toBeVisible()
}

/**
 * Picks an option of the diff header's ONE "View" menu (Split view, Unified
 * view, Wrap lines) and checks it took: the menu, reopened, shows it ticked
 * (or, for Wrap lines, flipped).
 */
export async function pickDiffView(
  page: Page,
  option: 'Split view' | 'Unified view' | 'Wrap lines',
): Promise<void> {
  const menu = page.getByTestId('diff-view-menu').first()
  const item = page.getByRole('menuitemcheckbox', { name: option })
  await menu.click()
  const before = await item.getAttribute('aria-checked')
  await item.click()
  await menu.click()
  const expected = option === 'Wrap lines' ? String(before !== 'true') : 'true'
  await expect(item).toHaveAttribute('aria-checked', expected)
  await page.keyboard.press('Escape')
  await expect(item).toHaveCount(0)
}

/** Opens the header's "Submit review" popover (review form + merge options). No-op when open. */
export async function openSubmitReview(page: Page): Promise<void> {
  const trigger = page.getByTestId('submit-review')
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click()
  await expect(page.getByTestId('submit-review-popover')).toBeVisible()
}

/**
 * Opens the Home repo page of `fullName` (`owner/name`, or
 * `org/project/name` on Azure DevOps) from the overview's repo card. Goes
 * Home first when the review is on screen.
 */
export async function openRepoPage(page: Page, fullName: string): Promise<void> {
  if ((await page.getByTestId('home-overview').count()) === 0) {
    await page.getByTestId('home-button').click()
  }
  await page
    .getByTestId('repo-card')
    .filter({ has: page.locator('[title="' + fullName + '"]') })
    .click({ timeout: 20_000 })
  await expect(page.getByTestId('repo-page')).toBeVisible()
}

/**
 * Shows the analysis: the review's Overview (its state, summary, review
 * points; "Analyze PR" before there is one). No-op when it is on screen.
 */
export async function openAnalysisTab(page: Page): Promise<void> {
  if ((await page.getByTestId('review-center').getAttribute('data-view')) === 'overview') return
  await showReviewView(page, 'overview')
}

/** The context panel's switch (Activity or This layer | Ask AI). */
export function contextTab(page: Page, name: 'Activity' | 'This layer' | 'Ask AI'): Locator {
  return page
    .getByRole('tablist', { name: 'Context panel views' })
    .getByRole('tab', { name, exact: true })
}

/** Shows Ask AI (the chat) in the context panel, bringing the panel up first. */
export async function openAskTab(page: Page): Promise<void> {
  await expect(page.getByTestId('review-layout')).toBeVisible({ timeout: 20_000 })
  if ((await page.locator('#context-tab-ask').count()) === 0) {
    await page.getByTestId('context-panel-toggle').click()
  }
  await page.locator('#context-tab-ask').click()
}

/** The main window's center view for each of the detached window's topic tabs. */
const VIEW_OF_TOPIC: Record<string, ReviewViewId> = {
  Overview: 'overview',
  Architecture: 'architecture',
  Endpoints: 'endpoints',
  Data: 'schema',
}

/**
 * Picks a topic of the analysis: a tab of the detached window (Overview,
 * Architecture, Endpoints, Data), or, in the main window, the navigator's
 * matching view (Data = Schema).
 */
export async function openInsightTab(page: Page, name: string): Promise<void> {
  if (page.url().includes('#didactic')) {
    await page.getByTestId('insight-tabs').first().getByRole('tab', { name, exact: true }).click()
    return
  }
  await showReviewView(page, VIEW_OF_TOPIC[name])
}

/** The analysis' HTML diagrams: sandboxed srcdoc iframes (`HtmlDiagram.tsx`). */
export function htmlDiagrams(scope: Page | Locator): Locator {
  return scope.locator('[data-testid="html-diagram"]')
}

/** A theme property as the diagram's own document resolves it (its <style> carries the window's theme). */
export function diagramVar(diagram: Locator, name: string): Promise<string> {
  return diagram.evaluate(
    (el, n) => getComputedStyle((el as HTMLIFrameElement).contentDocument!.documentElement).getPropertyValue(n).trim(),
    name,
  )
}

/** Unfolds a diff thread (they start folded to their one-line header). No-op when open. */
export async function expandThread(thread: Locator): Promise<void> {
  const toggle = thread.locator('button[aria-expanded]').first()
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
}

/** Captura del viewport adjunta como artifact del test (verificación visual). */
export async function attachScreenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath(name + '.png')
  await page.screenshot({ path, fullPage: false })
  await testInfo.attach(name, { path, contentType: 'image/png' })
}

/**
 * `window` es la ventana principal, ya con la lista de PRs cargada; la
 * didáctica desacoplada se obtiene con `minerva.context.waitForEvent('page')`
 * desde el test que la necesite.
 */
export const test = base.extend<{ minerva: MinervaApp; window: Page }>({
  // eslint-disable-next-line no-empty-pattern
  minerva: async ({}, use, testInfo) => {
    const app = await launchMinerva(testInfo.outputPath('user-data'))
    await use(app)
    await closeMinerva(app)
  },
  window: async ({ minerva }, use) => {
    await use(await mainWindow(minerva))
  },
})

export { expect }
export type { Page }

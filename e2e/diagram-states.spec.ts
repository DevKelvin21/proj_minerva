import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  test,
  expect,
  attachScreenshot,
  htmlDiagrams,
  openInsightTab,
  setViewport,
  showReviewView,
} from './fixtures'
import type { Locator, Page } from './fixtures'

/**
 * Structured review points and the change states of HTML diagrams, on the
 * mock analysis of api#482 (`MINERVA_MOCK_AI=1`), in the review layout: the
 * Overview lists the `@@@POINT`s (Check / Note pill, layer, path:line) and
 * opens what they name; the Architecture stage marks every part's state,
 * its Changes / Before / After switch hides the right parts inside the
 * script-less frame, and a click (or Enter / Space) on a part fills the
 * context panel's Selected card (state pill, "Open layer n") while a drag
 * still pans. The detached window keeps the switch and its "Selected:" line.
 */

const PR_482 = 'Add POST /carts/:id/apply-coupon'

async function analyze482(window: Page, analyzeLabel = 'Analyze PR'): Promise<void> {
  await setViewport(window, 1600, 1000)
  await window.getByText(PR_482).first().click()
  await expect(window.getByTestId('review-center')).toHaveAttribute('data-view', 'overview', { timeout: 20_000 })
  await window.getByTestId('layers-placeholder').getByRole('button', { name: analyzeLabel }).click()
  await expect(window.getByTestId('layer-item')).toHaveCount(3, { timeout: 90_000 })
  await expect(window.getByTestId('overview-review-points').getByTestId('review-point')).toHaveCount(4, {
    timeout: 30_000,
  })
}

function viewButton(scope: Page | Locator, name: string): Locator {
  return scope.getByTestId('diagram-view-switch').first().getByRole('button', { name, exact: true })
}

/**
 * Attaches a window screenshot; with `MINERVA_SHOTS_DIR` set, also saves the
 * window and a close-up of `card` there (evidence for the PR).
 */
async function shot(
  window: Page,
  testInfo: Parameters<typeof attachScreenshot>[1],
  name: string,
  card?: Locator,
): Promise<void> {
  await attachScreenshot(window, testInfo, name)
  const dir = process.env.MINERVA_SHOTS_DIR
  if (dir) {
    mkdirSync(dir, { recursive: true })
    await window.screenshot({ path: join(dir, name + '.png') })
    if (card) await card.screenshot({ path: join(dir, name + '-card.png') })
  }
}

/**
 * A left-button drag from (x, y) by (dx, dy) as raw CDP input. Not
 * `page.mouse`: with a button held, Playwright probes every frame for a
 * native drag with a script, which the script-less diagram frame never runs,
 * so the move would wait forever.
 */
async function cdpDrag(window: Page, x: number, y: number, dx: number, dy: number): Promise<void> {
  const cdp = await window.context().newCDPSession(window)
  const send = (type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', px: number, py: number) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      x: px,
      y: py,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: type === 'mouseMoved' ? 0 : 1,
    })
  await send('mouseMoved', x, y)
  await send('mousePressed', x, y)
  const steps = 8
  for (let i = 1; i <= steps; i++) await send('mouseMoved', x + (dx * i) / steps, y + (dy * i) / steps)
  await send('mouseReleased', x + dx, y + dy)
  await cdp.detach()
}

async function setMode(window: Page, mode: 'light' | 'dark'): Promise<void> {
  await window.evaluate(async (m) => {
    const current = await window.minerva.settings.getAppearance()
    await window.minerva.settings.setAppearance({ ...current, mode: m })
  }, mode)
  await expect(window.locator('html')).toHaveAttribute('data-appearance', mode)
}

test('review points: the Overview lists the structured points with their pill and anchors', async ({
  window,
}, testInfo) => {
  await analyze482(window)
  const card = window.getByTestId('overview-review-points')
  const items = card.getByTestId('review-point')
  await expect(items.first()).toHaveAttribute('data-kind', 'check')
  await expect(items.first().getByTestId('review-point-kind')).toHaveText('Check')
  await expect(items.first()).toContainText('The discount clamp')
  await expect(items.first().getByTestId('review-point-layer')).toHaveText('Layer 1 · Coupon validation service')
  await expect(items.first()).toContainText('src/services/coupon-service.ts:18')
  await expect(items.nth(3)).toHaveAttribute('data-kind', 'note')
  await expect(items.nth(3).getByTestId('review-point-kind')).toHaveText('Note')
  // Inline Markdown: code spans render as code, not backticks.
  await expect(items.first().locator('code').first()).toHaveText('coupon.discountRate')
  await expect(window.getByTestId('stat-points')).toContainText(/3 to check · 1 note(?!s)/)
  // The summary card never repeats the list.
  await expect(window.getByTestId('overview-summary')).not.toContainText('What to review')
  await shot(window, testInfo, 'review-points', card)

  // A point opens the layer it names (its number, in walkthrough order).
  await items.nth(2).getByRole('button').click()
  await expect(window.getByTestId('review-center')).toHaveAttribute('data-view', 'layer')
  await expect(window.getByTestId('layer-item').nth(1)).toHaveAttribute('aria-current', 'step')
})

test('architecture stage: states, Before/After views, part selection in the context panel, drag pans', async ({
  window,
}, testInfo) => {
  await setMode(window, 'dark')
  await analyze482(window)
  await showReviewView(window, 'architecture')
  const stage = window.getByTestId('diagram-stage').first()
  const diagram = htmlDiagrams(stage).first()
  await expect(diagram).toBeVisible()
  // Still script-less: the switch and the clicks are the parent's.
  await expect(diagram).toHaveAttribute('sandbox', 'allow-same-origin')
  const frame = diagram.contentFrame()

  // Changes: every state, the kit's translated tags, the legend.
  const coupon = frame.locator('[data-part="CouponService"]')
  const routes = frame.locator('[data-part="Cart routes"]')
  const beforeNote = frame.locator('p.note[data-when="before"]')
  await expect(coupon).toBeVisible()
  await expect(coupon).toHaveClass(/is-new/)
  await expect(routes).toHaveClass(/is-changed/)
  await expect(frame.locator('.node.is-same', { hasText: 'Cart page' })).toBeVisible()
  await expect(frame.locator('.legend .tag.is-new')).toBeVisible()
  expect(await coupon.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"NEW"')
  await expect(beforeNote).toBeVisible()
  // The switch sits in the stage's header; no "Selected:" line under it here.
  await expect(viewButton(stage, 'Changes')).toHaveAttribute('aria-pressed', 'true')
  await expect(window.getByTestId('section-view').getByTestId('diagram-selection')).toHaveCount(0)

  // Clicking a part fills the context panel's Selected card.
  const selected = window.getByTestId('context-panel').getByTestId('diagram-selection')
  await expect(selected).toHaveCount(0)
  await coupon.click()
  await expect(coupon).toHaveAttribute('data-selected', '')
  await expect(selected.getByTestId('diagram-selection-label')).toHaveText('CouponService')
  await expect(selected.getByTestId('diagram-selection-state')).toHaveText('NEW')
  await expect(selected.getByRole('button', { name: 'Open layer 1 · Coupon validation service' })).toBeVisible()
  await shot(window, testInfo, 'diagram-changes-dark', stage)

  // Before: the PR's additions are gone, the before-only note stays.
  await viewButton(stage, 'Before').click()
  await expect(diagram).toHaveAttribute('data-view', 'before')
  await expect(frame.locator('html')).toHaveAttribute('data-view', 'before')
  await expect(coupon).toBeHidden()
  await expect(frame.locator('.edge[data-when="after"]').first()).toBeHidden()
  await expect(frame.locator('.legend .tag.is-new')).toBeHidden()
  await expect(routes).toBeVisible()
  await expect(beforeNote).toBeVisible()

  // Keyboard: parts are focusable buttons; Enter and Space activate.
  await expect(routes).toHaveAttribute('tabindex', '0')
  await expect(routes).toHaveAttribute('role', 'button')
  await routes.focus()
  await routes.press('Enter')
  await expect(selected.getByTestId('diagram-selection-label')).toHaveText('Cart routes')
  await expect(selected.getByTestId('diagram-selection-state')).toHaveText('CHANGED')
  await expect(coupon).not.toHaveAttribute('data-selected', '')
  await shot(window, testInfo, 'diagram-before-dark', stage)
  // A part without a layer says so.
  await frame.locator('[data-part="Cart page"]').press(' ')
  await expect(selected.getByTestId('diagram-selection-label')).toHaveText('Cart page')
  await expect(selected).toContainText('No layer of the walkthrough changes this part.')

  // After: the additions are back, the before-only note is gone.
  await viewButton(stage, 'After').click()
  await expect(frame.locator('html')).toHaveAttribute('data-view', 'after')
  await expect(coupon).toBeVisible()
  await expect(beforeNote).toBeHidden()

  // A drag that starts on a part pans the stage and selects nothing.
  const start = await routes.boundingBox()
  if (!start) throw new Error('Cart routes has no box')
  await cdpDrag(window, start.x + start.width / 2, start.y + start.height / 2, 80, 20)
  await expect.poll(async () => Math.round(((await routes.boundingBox())?.x ?? 0) - start.x)).toBeGreaterThan(40)
  await expect(selected.getByTestId('diagram-selection-label')).toHaveText('Cart page')
  await expect(routes).not.toHaveAttribute('data-selected', '')

  // Light mode rebuilds the frame: the view and the selection survive it.
  await setMode(window, 'light')
  await expect
    .poll(() =>
      diagram.evaluate(
        (el) => (el as HTMLIFrameElement).contentDocument?.documentElement.getAttribute('data-appearance'),
      ),
    )
    .toBe('light')
  await expect(frame.locator('html')).toHaveAttribute('data-view', 'after')
  await expect(frame.locator('[data-part="Cart page"]')).toHaveAttribute('data-selected', '')

  // The card opens the part's layer.
  await viewButton(stage, 'Changes').click()
  await coupon.click()
  await selected.getByRole('button', { name: /^Open layer 1/ }).click()
  await expect(window.getByTestId('review-center')).toHaveAttribute('data-view', 'layer')
  await expect(window.getByTestId('layer-item').first()).toHaveAttribute('aria-current', 'step')
  // The selection belonged to the diagram: it goes with it.
  await expect(window.getByTestId('diagram-selection')).toHaveCount(0)
})

test('detached window: the switch and the "Selected:" line under the diagram', async ({
  minerva,
  window,
}) => {
  await analyze482(window)
  const detachedPromise = minerva.context.waitForEvent('page')
  await window.getByTestId('open-didactic-window').click()
  const detached = await detachedPromise
  await detached.waitForLoadState('domcontentloaded')
  await openInsightTab(detached, 'Architecture')
  const diagram = htmlDiagrams(detached).first()
  await expect(diagram).toBeVisible({ timeout: 20_000 })
  const frame = diagram.contentFrame()
  const coupon = frame.locator('[data-part="CouponService"]')
  await expect(coupon).toBeVisible()
  const selection = detached.getByTestId('diagram-selection').first()
  await expect(selection).toHaveText('Click a part of the diagram to see which layer changes it.')
  await coupon.click()
  await expect(selection).toHaveText('Selected: CouponService · layer 1')
  await viewButton(detached, 'Before').click()
  await expect(coupon).toBeHidden()
  await frame.locator('[data-part="Cart routes"]').press('Enter')
  await expect(selection).toHaveText('Selected: Cart routes · layer 2')
})

test('Spanish UI: translated pills, state tags and switch', async ({ window }) => {
  await window.evaluate(() => window.minerva.settings.setLanguage({ language: 'es' }))
  await analyze482(window, 'Analizar PR')
  const items = window.getByTestId('overview-review-points').getByTestId('review-point')
  await expect(items.first().getByTestId('review-point-kind')).toHaveText('Verificar')
  await expect(items.nth(3).getByTestId('review-point-kind')).toHaveText('Nota')
  await showReviewView(window, 'architecture')
  const stage = window.getByTestId('diagram-stage').first()
  const frame = htmlDiagrams(stage).first().contentFrame()
  const coupon = frame.locator('[data-part="CouponService"]')
  await expect(coupon).toBeVisible()
  expect(await coupon.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"NUEVO"')
  await coupon.click()
  const selected = window.getByTestId('context-panel').getByTestId('diagram-selection')
  await expect(selected.getByTestId('diagram-selection-state')).toHaveText('NUEVO')
  await expect(selected.getByRole('button', { name: /^Abrir la capa 1/ })).toBeVisible()
  await viewButton(stage, 'Antes').click()
  await expect(coupon).toBeHidden()
})

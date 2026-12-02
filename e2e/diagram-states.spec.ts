import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect, attachScreenshot, openInsightTab, openAnalysisTab, htmlDiagrams } from './fixtures'
import type { Locator, Page } from './fixtures'

/**
 * Structured review points and the change states of HTML diagrams, on the
 * mock analysis of api#482 (`MINERVA_MOCK_AI=1`): the summary lists the
 * `@@@POINT`s, the architecture diagram marks every part's state, the
 * Changes / Before / After switch hides the right parts inside the
 * script-less frame, and clicking or activating a part reports it.
 */

async function analyze482(window: Page): Promise<void> {
  await window.getByText('Add POST /carts/:id/apply-coupon').first().click()
  await openAnalysisTab(window)
  await window.getByRole('button', { name: 'Analyze PR' }).click()
  await expect(window.getByRole('button', { name: /Re-?analyze/i })).toBeEnabled({ timeout: 90_000 })
}

function viewButton(window: Page, name: 'Changes' | 'Before' | 'After'): Locator {
  return window.getByTestId('diagram-view-switch').first().getByRole('button', { name, exact: true })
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

async function setMode(window: Page, mode: 'light' | 'dark'): Promise<void> {
  await window.evaluate(async (m) => {
    const current = await window.minerva.settings.getAppearance()
    await window.minerva.settings.setAppearance({ ...current, mode: m })
  }, mode)
  await expect(window.locator('html')).toHaveAttribute('data-appearance', mode)
}

test('review points: the summary lists the structured points with their anchors', async ({ window }, testInfo) => {
  await analyze482(window)
  const points = window.getByTestId('review-points').first()
  await expect(points).toBeVisible()
  await expect(points.getByRole('heading', { name: 'What to review' })).toBeVisible()
  const items = points.getByRole('listitem')
  await expect(items).toHaveCount(4)
  await expect(items.first()).toHaveAttribute('data-kind', 'check')
  await expect(items.first()).toContainText('The discount clamp')
  await expect(items.first()).toContainText('Layer 1')
  await expect(items.first()).toContainText('src/services/coupon-service.ts:18')
  await expect(items.nth(3)).toHaveAttribute('data-kind', 'note')
  // No duplicated "What to review" bullet list in the summary Markdown.
  await expect(window.getByText('What to review:')).toHaveCount(0)
  await shot(window, testInfo, 'review-points', window.locator('section').filter({ has: points }).last())
})

test('architecture diagram: states, Before/After views and clickable parts', async ({ window }, testInfo) => {
  await setMode(window, 'dark')
  await analyze482(window)
  await openInsightTab(window, 'Architecture')
  const diagram = htmlDiagrams(window).first()
  const card = window.locator('section').filter({ has: diagram }).last()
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
  const tag = await coupon.evaluate((el) => getComputedStyle(el, '::before').content)
  expect(tag).toBe('"NEW"')
  await expect(beforeNote).toBeVisible()
  await expect(viewButton(window, 'Changes')).toHaveAttribute('aria-pressed', 'true')
  await shot(window, testInfo, 'diagram-changes-dark', card)

  // Before: the PR's additions are gone, the before-only note stays.
  await viewButton(window, 'Before').click()
  await expect(diagram).toHaveAttribute('data-view', 'before')
  await expect(frame.locator('html')).toHaveAttribute('data-view', 'before')
  await expect(coupon).toBeHidden()
  await expect(frame.locator('.edge[data-when="after"]').first()).toBeHidden()
  await expect(frame.locator('.legend .tag.is-new')).toBeHidden()
  await expect(routes).toBeVisible()
  await expect(beforeNote).toBeVisible()
  await shot(window, testInfo, 'diagram-before-dark', card)

  // After: the additions are back, the before-only note is gone.
  await viewButton(window, 'After').click()
  await expect(frame.locator('html')).toHaveAttribute('data-view', 'after')
  await expect(coupon).toBeVisible()
  await expect(beforeNote).toBeHidden()
  await expect(routes).toBeVisible()
  await shot(window, testInfo, 'diagram-after-dark', card)

  // Clicking a part reports it, with its layer.
  const selection = window.getByTestId('diagram-selection').first()
  await expect(selection).toHaveText('Click a part of the diagram to see which layer changes it.')
  await coupon.click()
  await expect(selection).toHaveText('Selected: CouponService · layer 1')
  await expect(coupon).toHaveAttribute('data-selected', '')
  // Keyboard: parts are focusable buttons; Enter activates.
  await expect(routes).toHaveAttribute('tabindex', '0')
  await expect(routes).toHaveAttribute('role', 'button')
  await routes.focus()
  await routes.press('Enter')
  await expect(selection).toHaveText('Selected: Cart routes · layer 2')
  await expect(coupon).not.toHaveAttribute('data-selected', '')
  // A part without a layer.
  await frame.locator('[data-part="Cart page"]').press(' ')
  await expect(selection).toHaveText('Selected: Cart page')

  // Light mode rebuilds the frame: the view and the selection survive it.
  await setMode(window, 'light')
  await expect.poll(() => diagram.evaluate((el) => (el as HTMLIFrameElement).contentDocument?.documentElement.getAttribute('data-appearance'))).toBe('light')
  await expect(frame.locator('html')).toHaveAttribute('data-view', 'after')
  await expect(frame.locator('[data-part="Cart page"]')).toHaveAttribute('data-selected', '')
  await shot(window, testInfo, 'diagram-after-light', card)
  await viewButton(window, 'Before').click()
  await expect(coupon).toBeHidden()
  await shot(window, testInfo, 'diagram-before-light', card)
  await viewButton(window, 'Changes').click()
  await expect(coupon).toBeVisible()
  await expect(beforeNote).toBeVisible()
  await shot(window, testInfo, 'diagram-changes-light', card)
})

test('Spanish UI: translated state tags and switch', async ({ window }) => {
  await window.evaluate(() => window.minerva.settings.setLanguage({ language: 'es' }))
  await window.getByText('Add POST /carts/:id/apply-coupon').first().click()
  await window.getByRole('tablist', { name: 'Vistas del panel de IA' }).getByRole('tab', { name: 'Análisis' }).click()
  await window.getByRole('button', { name: 'Analizar PR' }).click()
  await expect(window.getByRole('button', { name: /Re-?analizar/i })).toBeEnabled({ timeout: 90_000 })
  await expect(window.getByTestId('review-points').first().getByRole('heading', { name: 'Qué revisar' })).toBeVisible()
  await window.getByTestId('insight-tabs').first().getByRole('tab', { name: 'Arquitectura', exact: true }).click()
  const frame = htmlDiagrams(window).first().contentFrame()
  const coupon = frame.locator('[data-part="CouponService"]')
  await expect(coupon).toBeVisible()
  expect(await coupon.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('"NUEVO"')
  await window.getByTestId('diagram-view-switch').first().getByRole('button', { name: 'Antes', exact: true }).click()
  await expect(coupon).toBeHidden()
})

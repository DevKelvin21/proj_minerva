import { test, expect, attachScreenshot, setViewport, showFiles } from './fixtures'

/**
 * Guided walkthrough (the review navigator's Layers mode and the layer
 * view): the mock analysis of PR #482 carries a `walkthrough` section with
 * one cohort of three layers anchored to line ranges
 * (`src/main/ai/fixtures.ts`). The suite checks the placeholder, the
 * navigator, the layer header, the line markers in the diff, J/K navigation,
 * two cohorts with deleted and renamed files (PR #201), and the drawer tier.
 */

test('the navigator offers the analysis, then lists cohorts and layers; a layer shows its context', async ({
  window,
}, testInfo) => {
  await setViewport(window, 1600, 1000)
  await window.getByText('Add POST /carts/:id/apply-coupon').first().click()

  // No analysis yet: placeholder with its own "Analyze PR" button.
  const placeholder = window.getByTestId('layers-placeholder')
  await expect(placeholder).toBeVisible()
  await placeholder.getByRole('button', { name: 'Analyze PR' }).click()

  // The walkthrough arrives (streaming).
  const navigator = window.getByTestId('layer-navigator')
  await expect(navigator).toBeVisible({ timeout: 30_000 })
  await expect(navigator.getByText('Apply-coupon endpoint')).toBeVisible()
  await expect(navigator.getByTestId('layer-item')).toHaveCount(3, { timeout: 30_000 })
  await expect(window.getByTestId('overview-status')).toHaveText('Ready', { timeout: 90_000 })

  await navigator.getByTestId('layer-item').nth(0).click()
  await expect(navigator.getByTestId('layer-item').nth(0)).toHaveAttribute('aria-current', 'step')

  // Layer header: position, title, summary and file chip with its ranges.
  const context = window.getByTestId('layer-context')
  await expect(context.getByText('Layer 1 of 3')).toBeVisible()
  await expect(context.getByTestId('layer-title')).toHaveText('Coupon validation service')
  await expect(context.getByText('is the core of the PR')).toBeVisible()
  const chip = context.getByTestId('layer-file-chip')
  await expect(chip).toHaveCount(1)
  await expect(chip.first()).toContainText('coupon-service.ts')
  await expect(chip.first()).toContainText('3-7, 9-21')

  // The diff shows that file and marks the layer's lines (and only them).
  await expect(window.locator('[title="src/services/coupon-service.ts"]').first()).toBeVisible()
  await expect(window.locator('[data-layer-line][data-new-line="9"]').first()).toBeVisible()
  await expect(window.locator('[data-layer-line][data-new-line="8"]')).toHaveCount(0)
  await expect(window.locator('[data-layer-line][data-new-line="1"]')).toHaveCount(0)

  // The second layer: new file, new title, diagram toggle present.
  await navigator.getByTestId('layer-item').nth(1).click()
  await expect(context.getByText('Layer 2 of 3')).toBeVisible()
  await expect(context.getByTestId('layer-title')).toHaveText('Route wiring and HTTP mapping')
  await expect(window.locator('[title="src/routes/carts.ts"]').first()).toBeVisible()
  await expect(window.locator('[data-layer-line][data-new-line="20"]').first()).toBeVisible()
  await expect(window.locator('[data-layer-line][data-new-line="13"]').first()).toBeVisible()
  await context.getByRole('button', { name: 'Show diagram' }).click()
  // The layer's call sequence, as an HTML diagram with the new steps marked.
  const sequence = context.locator('[data-testid="html-diagram"]').first()
  await expect(sequence).toBeVisible()
  await expect(sequence.contentFrame().locator('ol.steps li.new', { hasText: 'apply(cart, code)' })).toBeVisible()

  await attachScreenshot(window, testInfo, 'walkthrough-layer-2')

  // J / K move between layers; J at the last layer is a no-op.
  await window.locator('body').press('j')
  await expect(context.getByText('Layer 3 of 3')).toBeVisible()
  await expect(window.locator('[title="src/services/coupon-service.test.ts"]').first()).toBeVisible()
  await window.locator('body').press('j')
  await expect(context.getByText('Layer 3 of 3')).toBeVisible()
  await window.locator('body').press('k')
  await window.locator('body').press('k')
  await expect(context.getByText('Layer 1 of 3')).toBeVisible()
  await window.locator('body').press('k')
  await expect(context.getByText('Layer 1 of 3')).toBeVisible()

  // Prev/next buttons mirror the keys.
  await context.getByRole('button', { name: 'Next layer (J)' }).click()
  await expect(context.getByText('Layer 2 of 3')).toBeVisible()
  await expect(context.getByRole('button', { name: 'Previous layer (K)' })).toBeEnabled()

  // A file's full diff (Files mode): no layer header, no markers.
  await showFiles(window, 'src/routes/carts.ts')
  await expect(window.getByTestId('layer-context')).toHaveCount(0)
  await expect(window.locator('[data-layer-line]')).toHaveCount(0)
})

test('two cohorts for PR #201: a deleted file on the OLD side, a renamed file as a whole', async ({
  window,
}, testInfo) => {
  await setViewport(window, 1600, 1000)
  await window.getByText('Refactor checkout state machine').first().click()
  await window.getByTestId('layers-placeholder').getByRole('button', { name: 'Analyze PR' }).click()
  await expect(window.getByTestId('overview-status')).toHaveText('Ready', { timeout: 90_000 })

  const navigator = window.getByTestId('layer-navigator')
  await expect(navigator.getByText('State machine to reducer')).toBeVisible()
  await expect(navigator.getByText('Validation as pure functions')).toBeVisible()
  await expect(navigator.getByTestId('layer-item')).toHaveCount(4)

  // Layer 4 (second cohort).
  await navigator.getByTestId('layer-item').nth(3).click()
  const context = window.getByTestId('layer-context')
  await expect(context.getByText('Layer 4 of 4')).toBeVisible()
  await expect(context.getByText('Validation as pure functions')).toBeVisible()
  await expect(context.getByTestId('layer-title')).toHaveText('Validators return a result object')
  await expect(window.locator('[title="src/features/checkout/checkout-validation.ts"]').first()).toBeVisible()
  await expect(window.locator('[data-layer-line][data-new-line="4"]').first()).toBeVisible()

  // Layer 3 anchors a deleted file on the OLD side and a renamed file as a whole.
  await navigator.getByTestId('layer-item').nth(2).click()
  await expect(context.getByText('Layer 3 of 4')).toBeVisible()
  await expect(context.getByTestId('layer-file-chip')).toHaveCount(2)
  await expect(context.getByTestId('layer-file-chip').nth(1)).toContainText('whole file')
  await expect(window.locator('[data-layer-line][data-old-line="1"]').first()).toBeVisible()
  await context.getByTestId('layer-file-chip').nth(1).click()
  await expect(window.getByText(/No preview available/).first()).toBeVisible()

  await attachScreenshot(window, testInfo, 'walkthrough-pr-201')
})

test('the navigator is a drawer in the narrow tier: picking a layer closes it', async ({ window }, testInfo) => {
  await setViewport(window, 960, 540)
  // At this width the PR list is a drawer over the rail (`responsive.spec.ts`).
  await window.getByTestId('sidebar-toggle').click()
  await window.getByText('Fix race condition in payment webhook').first().click()

  // The navigator opens from the PR header; Esc closes it and gives focus back.
  const toggle = window.getByTestId('navigator-drawer-toggle')
  const drawer = window.getByRole('dialog', { name: 'Review navigator' })
  await toggle.click()
  await expect(drawer).toBeVisible()
  await window.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await expect(toggle).toBeFocused()
  await toggle.click()
  await drawer.getByTestId('layers-placeholder').getByRole('button', { name: 'Analyze PR' }).click()
  await expect(drawer.getByTestId('layer-item')).toHaveCount(2, { timeout: 30_000 })
  // Picking a layer closes the drawer and shows its context over the diff.
  await drawer.getByTestId('layer-item').nth(1).click()
  await expect(drawer).toHaveCount(0)
  await expect(window.getByTestId('layer-context').getByText('Layer 2 of 2')).toBeVisible()
  await expect(window.locator('[data-layer-line][data-new-line="41"]').first()).toBeVisible()
  await attachScreenshot(window, testInfo, 'walkthrough-narrow')
})

import {
  test,
  expect,
  attachScreenshot,
  contextTab,
  navItem,
  setViewport,
  showFiles,
  showNavigator,
} from './fixtures'
import type { Page } from './fixtures'

/**
 * The review layout (CodeRabbit-style): a one-line PR header, a left
 * navigator (Layers | Files), ONE view in the center, and a context panel
 * (Activity / This layer | Ask AI). The mock analysis of PR #482 carries a
 * summary with "What to review" bullets, architecture / endpoint / setup
 * sections and a walkthrough of three layers (`src/main/ai/fixtures.ts`).
 */

const PR_482 = 'Add POST /carts/:id/apply-coupon'
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

const center = (page: Page) => page.getByTestId('review-center')
const layerItems = (page: Page) => page.getByTestId('layer-item')

async function openAnalyzedPr(page: Page): Promise<void> {
  await page.getByText(PR_482).first().click()
  await expect(center(page)).toHaveAttribute('data-view', 'overview')
  await page.getByTestId('layers-placeholder').getByRole('button', { name: 'Analyze PR' }).click()
  await expect(layerItems(page)).toHaveCount(3, { timeout: 30_000 })
  await expect(page.getByTestId('overview-status')).toHaveText('Ready', { timeout: 30_000 })
}

/** Left edge and width of a test id's box. */
async function box(page: Page, testId: string): Promise<{ x: number; w: number }> {
  const rect = await page.getByTestId(testId).first().boundingBox()
  if (!rect) throw new Error(testId + ' has no box')
  return { x: Math.round(rect.x), w: Math.round(rect.width) }
}

test('a PR opens on the Overview: rail, navigator, center and context panel, one switch per column', async ({
  window,
}, testInfo) => {
  await setViewport(window, 1600, 1000)
  await window.getByText(PR_482).first().click()

  // The sidebar sits as its rail while reviewing.
  await expect(window.getByTestId('sidebar-rail')).toBeVisible()
  await expect(window.locator('aside[aria-label="Pull request list"]')).toHaveCount(0)

  // One-line header: state, title, meta with the stack chip, approvals and ONE action.
  const header = window.getByTestId('review-header')
  await expect(header.getByTestId('review-state')).toHaveText('Open')
  await expect(header.getByRole('heading', { name: /apply-coupon endpoint/ })).toBeVisible()
  await expect(header).toContainText('3 files')
  await expect(header.getByTestId('stack-chip')).toContainText('feature/coupon-endpoint → main')
  await expect(header.getByTestId('review-approvals')).toHaveText('0 of 1 approved')
  await expect(header.getByRole('button')).toHaveCount(2) // the stack chip and Submit review
  expect((await header.boundingBox())?.height).toBeLessThanOrEqual(44)

  // Three columns, left to right, the center the widest.
  await expect(center(window)).toHaveAttribute('data-view', 'overview')
  const nav = await box(window, 'review-navigator')
  const main = await box(window, 'review-center')
  const context = await box(window, 'context-panel')
  expect(nav.x).toBeLessThan(main.x)
  expect(main.x + main.w).toBeLessThanOrEqual(context.x + 1)
  expect(main.w).toBeGreaterThan(nav.w + context.w)

  // Exactly one row of tabs per column: the navigator's and the context panel's; none in the center.
  await expect(window.getByTestId('review-navigator').getByRole('tablist')).toHaveCount(1)
  await expect(window.getByTestId('context-panel').getByRole('tablist')).toHaveCount(1)
  await expect(center(window).getByRole('tablist')).toHaveCount(0)

  // Before an analysis: Overview + Conversation and the "Analyze PR" call to action.
  await expect(navItem(window, 'overview')).toContainText('Not analyzed')
  await expect(navItem(window, 'conversation')).toBeVisible()
  await expect(window.getByTestId('layers-placeholder')).toBeVisible()
  await expect(window.getByTestId('stat-files')).toContainText('3')
  await attachScreenshot(window, testInfo, 'overview-unanalyzed')

  await window.getByTestId('layers-placeholder').getByRole('button', { name: 'Analyze PR' }).click()
  await expect(layerItems(window)).toHaveCount(3, { timeout: 30_000 })
  await expect(window.getByTestId('overview-status')).toHaveText('Ready', { timeout: 30_000 })
  await expect(window.getByTestId('analysis-generated-at')).toContainText('Analyzed')
  await expect(window.getByTestId('stat-layers')).toContainText('3')
  await expect(window.getByTestId('stat-points')).toContainText('4')
  await expect(window.getByTestId('stat-points')).toContainText(/3 to check · 1 note(?!s)/)
  await expect(window.getByTestId('review-point')).toHaveCount(4)
  await expect(window.getByTestId('overview-summary')).toContainText('Why it matters')
  // The points live in the Review points card, not in the summary.
  await expect(window.getByTestId('overview-summary')).not.toContainText('The discount clamp')
  await expect(window.getByTestId('before-merge-ready')).toBeVisible()
  await expect(window.getByTestId('before-merge-threads')).toHaveText('2 open threads')
  await expect(window.getByTestId('layers-judged')).toHaveText('0 of 3 layers judged')
  await attachScreenshot(window, testInfo, 'overview')
})

test('Layers ↔ Files, and each navigator entry shows its own view', async ({ window }, testInfo) => {
  await setViewport(window, 1600, 1000)
  await openAnalyzedPr(window)

  await navItem(window, 'architecture').click()
  await expect(center(window)).toHaveAttribute('data-view', 'architecture')
  await expect(window.getByTestId('section-view')).toHaveAttribute('data-section', 'architecture')
  await expect(window.getByTestId('diagram-stage')).toHaveCount(1)
  await expect(window.getByRole('button', { name: 'Fit to container' })).toBeVisible()
  await attachScreenshot(window, testInfo, 'architecture')

  await navItem(window, 'endpoints').click()
  await expect(navItem(window, 'endpoints')).toContainText('1')
  await expect(window.getByTestId('section-view')).toHaveAttribute('data-section', 'endpoints')
  await expect(window.getByTestId('section-view').getByRole('heading', { name: 'Endpoints' })).toBeVisible()
  await expect(window.getByTestId('section-view')).toContainText('curl')

  await navItem(window, 'setup').click()
  await expect(window.getByTestId('section-view')).toHaveAttribute('data-section', 'setup')

  await navItem(window, 'conversation').click()
  await expect(center(window)).toHaveAttribute('data-view', 'conversation')
  await expect(window.getByTestId('pr-description')).toBeVisible()
  await expect(window.getByRole('group', { name: 'Filter threads' })).toBeVisible()

  // Files mode: the tree, and a file's full diff with ONE View menu.
  await showFiles(window, 'src/services/coupon-service.ts')
  await expect(window.getByTestId('file-tree')).toBeVisible()
  await expect(window.getByTestId('diff-view-menu')).toHaveCount(1)
  await window.getByTestId('diff-view-menu').click()
  await expect(window.getByRole('menuitemcheckbox', { name: 'Split view' })).toHaveAttribute('aria-checked', 'true')
  await window.getByRole('menuitemcheckbox', { name: 'Unified view' }).click()
  await window.getByTestId('diff-view-menu').click()
  await expect(window.getByRole('menuitemcheckbox', { name: 'Unified view' })).toHaveAttribute('aria-checked', 'true')
  await window.keyboard.press('Escape')
  await attachScreenshot(window, testInfo, 'files')

  // Back to Layers: the story and the layers again.
  await showNavigator(window, 'Layers')
  await expect(layerItems(window)).toHaveCount(3)
  await navItem(window, 'overview').click()
  await expect(center(window)).toHaveAttribute('data-view', 'overview')
})

test('a layer shows only its lines, the verdict bar, J / K and 1 / 2 / 3', async ({ window }, testInfo) => {
  await setViewport(window, 1600, 1000)
  await openAnalyzedPr(window)

  await layerItems(window).first().click()
  await expect(center(window)).toHaveAttribute('data-view', 'layer')
  const view = window.getByTestId('layer-view')
  await expect(view.getByTestId('layer-title')).toHaveText('Coupon validation service')
  await expect(view.getByText('Layer 1 of 3')).toBeVisible()
  await expect(view.getByTestId('layer-file-chip')).toContainText('3-7, 9-21')
  await expect(window.getByTestId('layer-verdict-bar')).toBeVisible()

  await expect(view.locator('[data-layer-line][data-new-line="9"]').first()).toBeVisible()

  // Layer 2 (carts.ts: line 13 and 20-27): only those lines plus two lines of
  // context around them, until "Show the whole file".
  await layerItems(window).nth(1).click()
  await expect(window.getByTestId('layer-lines-bar')).toHaveAttribute('data-lines-only', 'true')
  await expect(view.locator('[data-layer-line][data-new-line="13"]').first()).toBeVisible()
  await expect(view.locator('[data-new-line="11"]').first()).toBeVisible()
  await expect(view.locator('[data-new-line="10"]')).toHaveCount(0)
  await window.getByTestId('layer-lines-toggle').click()
  await expect(window.getByTestId('layer-lines-bar')).toHaveAttribute('data-lines-only', 'false')
  await expect(view.locator('[data-new-line="10"]').first()).toBeVisible()
  await window.getByTestId('layer-lines-toggle').click()
  await expect(view.locator('[data-new-line="10"]')).toHaveCount(0)
  await layerItems(window).nth(0).click()

  // The context panel explains the layer: its parts, its threads, an Ask box.
  await expect(contextTab(window, 'This layer')).toHaveAttribute('aria-selected', 'true')
  await expect(window.getByTestId('layer-context-panel')).toContainText('Coupon validation service')
  await expect(window.getByTestId('layer-context-panel').getByTestId('layer-part').first()).toBeVisible()
  await expect(window.getByTestId('ask-layer')).toBeVisible()
  await attachScreenshot(window, testInfo, 'layer')

  // Verdicts by key: 1 = looks good (again = clear), 3 = question.
  await center(window).click({ position: { x: 5, y: 5 } })
  await window.keyboard.press('1')
  await expect(layerItems(window).first()).toHaveAttribute('data-verdict', 'good')
  await expect(window.getByTestId('walkthrough-judged')).toHaveText('1 of 3 layers judged')
  await expect(window.getByTestId('layers-judged')).toHaveText('1 of 3 layers judged')
  await window.keyboard.press('1')
  await expect(layerItems(window).first()).not.toHaveAttribute('data-verdict', 'good')
  await window.getByTestId('layer-verdict-bar').getByRole('button', { name: /Question/ }).click()
  await expect(layerItems(window).first()).toHaveAttribute('data-verdict', 'question')

  // J / K move between layers; Next layer does too.
  await window.keyboard.press('j')
  await expect(layerItems(window).nth(1)).toHaveAttribute('aria-current', 'step')
  await expect(view.getByTestId('layer-title')).toHaveText('Route wiring and HTTP mapping')
  await window.keyboard.press('k')
  await expect(layerItems(window).nth(0)).toHaveAttribute('aria-current', 'step')
  await window.getByTestId('layer-verdict-bar').getByRole('button', { name: /Next layer/ }).click()
  await expect(layerItems(window).nth(1)).toHaveAttribute('aria-current', 'step')

  // From another view, J opens the first layer.
  await navItem(window, 'overview').click()
  await window.keyboard.press('j')
  await expect(layerItems(window).nth(0)).toHaveAttribute('aria-current', 'step')

  // Arrow keys move the focus in the navigator list; Enter opens the entry.
  await layerItems(window).nth(0).focus()
  await window.keyboard.press('ArrowDown')
  await expect(layerItems(window).nth(1)).toBeFocused()
  await window.keyboard.press('Enter')
  await expect(view.getByTestId('layer-title')).toHaveText('Route wiring and HTTP mapping')
})

test('Submit review ▾ holds the review form and the merge options', async ({ window }, testInfo) => {
  await setViewport(window, 1600, 1000)
  await window.getByText(PR_482).first().click()
  const trigger = window.getByTestId('submit-review')
  await expect(trigger).toHaveText(/Submit review/)
  await trigger.click()
  const popover = window.getByTestId('submit-review-popover')
  await expect(popover.getByTestId('review-popover')).toContainText('Review PR #482')
  await expect(popover.getByTestId('review-submit')).toBeVisible()
  await expect(popover.getByTestId('merge-popover')).toContainText('Merge PR #482')
  await expect(popover.getByTestId('merge-now')).toBeVisible()
  await expect(popover.getByTestId('auto-merge-on')).toBeVisible()
  await attachScreenshot(window, testInfo, 'submit-review')
  await window.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('the context panel hides and comes back, and switches between Activity and Ask AI', async ({
  window,
}, testInfo) => {
  await setViewport(window, 1600, 1000)
  await window.getByText(PR_482).first().click()

  await expect(contextTab(window, 'Activity')).toHaveAttribute('aria-selected', 'true')
  const activity = window.getByTestId('activity-panel')
  await expect(activity.getByTestId('activity-item').first()).toBeVisible()
  await expect(activity.locator('[data-testid="activity-item"][data-kind="comments"]')).toHaveCount(3)
  // None, then one chip, then Reset.
  await activity.getByRole('button', { name: 'None', exact: true }).click()
  await expect(activity.getByTestId('activity-item')).toHaveCount(0)
  await activity.locator('button[data-kind="reviews"]').click()
  await expect(activity.locator('[data-testid="activity-item"][data-kind="reviews"]').first()).toBeVisible()
  await expect(activity.locator('[data-testid="activity-item"][data-kind="comments"]')).toHaveCount(0)
  await activity.getByRole('button', { name: 'Reset', exact: true }).click()
  await expect(activity.locator('[data-testid="activity-item"][data-kind="comments"]')).toHaveCount(3)

  await contextTab(window, 'Ask AI').click()
  await expect(window.getByTestId('ask-tab')).toBeVisible()
  await attachScreenshot(window, testInfo, 'ask-ai')
  await contextTab(window, 'Activity').click()
  await expect(activity).toBeVisible()

  // Hidden, the center takes the room; the title bar's button brings it back.
  const before = await box(window, 'review-center')
  await window.getByTestId('context-panel-hide').click()
  await expect(window.getByTestId('context-panel')).toHaveCount(0)
  expect((await box(window, 'review-center')).w).toBeGreaterThan(before.w + 200)
  await window.getByTestId('context-panel-toggle').click()
  await expect(window.getByTestId('context-panel')).toBeVisible()

  // The navigator folds to a strip and unfolds.
  await window.getByTestId('navigator-toggle').click()
  await expect(window.getByTestId('review-navigator')).toHaveCount(0)
  await window.getByTestId('navigator-toggle').click()
  await expect(window.getByTestId('review-navigator')).toBeVisible()

  // The sidebar: Cmd/Ctrl+B unfolds it while reviewing, and it stays for the next PR.
  await window.keyboard.press(MOD + '+b')
  await expect(window.locator('aside[aria-label="Pull request list"]')).toBeVisible()
  await window.getByTestId('home-button').click()
  await window.getByText('Add rate limiting middleware to public endpoints').first().click()
  await expect(window.locator('aside[aria-label="Pull request list"]')).toBeVisible()
})

test('narrow windows: navigator and context panel become drawers and the center keeps the room', async ({
  window,
}, testInfo) => {
  await openAnalyzedPr(window)
  for (const width of [1400, 1024, 900, 560]) {
    await setViewport(window, width, 800)
    await expect(center(window)).toBeVisible()
    const overflow = await window.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, 'page overflow at ' + width).toBeLessThanOrEqual(0)
    const headerOverflow = await window
      .getByTestId('review-header')
      .evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(headerOverflow, 'header overflow at ' + width).toBeLessThanOrEqual(0)
    await expect(window.getByTestId('submit-review')).toBeVisible()
    const main = await box(window, 'review-center')
    if (width < 1040) {
      // Drawers: the center spans everything right of the 56px rail.
      expect(main.w).toBeGreaterThanOrEqual(width - 60)
      await window.getByTestId('navigator-drawer-toggle').click()
      const drawer = window.getByTestId('navigator-drawer')
      await expect(drawer).toBeVisible()
      await drawer.getByTestId('layer-item').nth(2).click()
      await expect(drawer).toHaveCount(0)
      await expect(window.getByTestId('layer-view').getByTestId('layer-title')).toHaveText(
        'Unit test for the expired case',
      )
      await window.getByTestId('context-panel-toggle').click()
      await expect(window.getByTestId('context-drawer')).toBeVisible()
      await attachScreenshot(window, testInfo, 'narrow-' + width)
      await window.keyboard.press('Escape')
      await expect(window.getByTestId('context-drawer')).toHaveCount(0)
    } else {
      expect(main.w).toBeGreaterThanOrEqual(420)
      await expect(window.getByTestId('review-navigator')).toBeVisible()
      await expect(window.getByTestId('context-panel')).toBeVisible()
      await attachScreenshot(window, testInfo, 'wide-' + width)
    }
  }
})

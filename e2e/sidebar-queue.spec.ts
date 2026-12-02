import { test, expect, attachScreenshot, setViewport } from './fixtures'
import type { Page } from './fixtures'

/**
 * The sidebar's Queue view (default) and the folded rail: open PRs sorted by
 * what they need from you, sections that fold and stay folded, the local
 * filter, and the 56px rail with its two view buttons and recent PRs.
 */

const aside = (page: Page) => page.locator('aside[aria-label="Pull request list"]')
const queue = (page: Page) => page.getByTestId('review-queue')
const section = (page: Page, name: string) =>
  page.locator('[data-testid="queue-section"][data-section="' + name + '"]')
const rail = (page: Page) => page.getByTestId('sidebar-rail')

test('Queue: sections by what PRs need, a status per row, local filter, folds remembered', async ({
  window,
}, testInfo) => {
  await setViewport(window, 1600, 1000)
  await expect(queue(window)).toBeVisible({ timeout: 20_000 })
  await expect(
    window.getByRole('group', { name: 'Left column view' }).getByRole('button', { name: /^Queue/ }),
  ).toHaveAttribute('aria-pressed', 'true')

  // Your own PRs carry the one status that matters.
  const mine = section(window, 'mine')
  await expect(mine).toBeVisible()
  await expect(mine.locator('[data-queue-status]').first()).toBeVisible()
  // Rows outside repo groups name their provider (and repo).
  await expect(queue(window).locator('[data-provider]').first()).toBeVisible()
  await attachScreenshot(window, testInfo, 'sidebar-queue')

  // The search field filters the queue locally.
  const search = window.getByLabel('Search pull requests')
  await search.fill('refund ledger')
  await expect(queue(window).getByRole('button', { name: /Refund ledger/ })).toHaveCount(1)
  await expect(queue(window).getByRole('button', { name: /Fix cart rounding/ })).toHaveCount(0)
  await search.fill('')

  // Fold "Your pull requests": its rows go, and stay folded after a reload.
  const header = mine.getByRole('button', { name: /Your pull requests/ })
  await header.click()
  await expect(header).toHaveAttribute('aria-expanded', 'false')
  await expect(mine.locator('li')).toHaveCount(0)
  await window.reload()
  await expect(
    section(window, 'mine').getByRole('button', { name: /Your pull requests/ }),
  ).toHaveAttribute('aria-expanded', 'false', { timeout: 20_000 })
  await section(window, 'mine')
    .getByRole('button', { name: /Your pull requests/ })
    .click()
  await expect(section(window, 'mine').locator('li').first()).toBeVisible()

  // Opening a PR from the queue opens the review.
  await queue(window)
    .getByRole('button', { name: /Fix cart rounding/ })
    .first()
    .click()
  await expect(window.getByTestId('review-breadcrumb')).toContainText('#108')
})

test('Rail: Cmd/Ctrl+B folds the sidebar to view buttons and recent PRs', async ({
  window,
}, testInfo) => {
  await setViewport(window, 1600, 1000)
  await expect(queue(window)).toBeVisible({ timeout: 20_000 })
  await aside(window)
    .getByRole('button', { name: /Fix cart rounding/ })
    .first()
    .click()
  await expect(window.getByTestId('review-breadcrumb')).toContainText('#108')

  // The review sits the sidebar on its rail; the toggle unfolds it and folds it back.
  await expect(aside(window)).toHaveCount(0)
  await window.getByTestId('sidebar-toggle').click()
  await expect(aside(window)).toBeVisible()
  await window.getByTestId('sidebar-toggle').click()
  await expect(aside(window)).toHaveCount(0)
  await expect(rail(window)).toBeVisible()
  const recent = rail(window).getByRole('list', { name: 'Recently opened' })
  await expect(recent.getByRole('button', { name: /^Open #108/ })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await attachScreenshot(window, testInfo, 'sidebar-rail')

  // A view button expands the sidebar on that view.
  await rail(window)
    .getByRole('button', { name: /^Inbox/ })
    .click()
  await expect(rail(window)).toHaveCount(0)
  await expect(
    aside(window)
      .getByRole('group', { name: 'Left column view' })
      .getByRole('button', { name: /^Inbox/ }),
  ).toHaveAttribute('aria-pressed', 'true')
  // Two views only: Queue and Inbox.
  await expect(
    aside(window).getByRole('group', { name: 'Left column view' }).getByRole('button'),
  ).toHaveCount(2)
})

test('Resize: drag the sidebar edge, the width is remembered, double-click restores it', async ({
  window,
}, testInfo) => {
  await setViewport(window, 1600, 1000)
  await expect(queue(window)).toBeVisible({ timeout: 20_000 })
  const handle = window.getByRole('separator', { name: 'Resize sidebar' })
  const widthOf = async (): Promise<number> =>
    Math.round((await aside(window).boundingBox())?.width ?? 0)
  // Default xl width until the user drags.
  expect(await widthOf()).toBe(280)
  await expect(handle).toHaveAttribute('aria-valuenow', '280')

  const box = await handle.boundingBox()
  if (!box) throw new Error('resize handle has no box')
  const y = box.y + box.height / 2
  await window.mouse.move(box.x + box.width / 2, y)
  await window.mouse.down()
  await window.mouse.move(box.x + 120, y, { steps: 6 })
  await window.mouse.up()
  const dragged = await widthOf()
  expect(dragged).toBeGreaterThan(380)
  await expect(handle).toHaveAttribute('aria-valuenow', String(dragged))
  // Wider rows still show the queue (and the review keeps its room).
  await expect(section(window, 'mine')).toBeVisible()
  await attachScreenshot(window, testInfo, 'sidebar-resized')

  // Clamped: it never grows past 32% of the window (480px max).
  await handle.focus()
  for (let i = 0; i < 12; i++) await window.keyboard.press('ArrowRight')
  expect(await widthOf()).toBe(480)

  await window.reload()
  await expect(queue(window)).toBeVisible({ timeout: 20_000 })
  expect(await widthOf()).toBe(480)

  await handle.dblclick()
  expect(await widthOf()).toBe(280)
})

test('context panel resize: arrows, Home/End and double-click on its left edge', async ({
  window,
}, testInfo) => {
  await setViewport(window, 1600, 1000)
  await queue(window)
    .getByRole('button', { name: /Fix cart rounding/ })
    .first()
    .click()
  await expect(window.getByTestId('review-breadcrumb')).toContainText('#108')
  const handle = window.getByRole('separator', { name: 'Resize the context panel' })
  const panel = handle.locator('xpath=..')
  const widthOf = async (): Promise<number> => Math.round((await panel.boundingBox())?.width ?? 0)
  await expect(handle).toHaveAttribute('aria-valuenow', '300')
  expect(await widthOf()).toBe(300)

  // The edge is on the left: ArrowLeft widens the panel, ArrowRight narrows it.
  await handle.focus()
  await window.keyboard.press('ArrowLeft')
  await expect(handle).toHaveAttribute('aria-valuenow', '316')
  expect(await widthOf()).toBe(316)
  await window.keyboard.press('ArrowRight')
  await window.keyboard.press('ArrowRight')
  await expect(handle).toHaveAttribute('aria-valuenow', '284')

  await window.keyboard.press('Home')
  await expect(handle).toHaveAttribute('aria-valuenow', '260')
  expect(await widthOf()).toBe(260)
  await window.keyboard.press('End')
  const max = await handle.getAttribute('aria-valuemax')
  await expect(handle).toHaveAttribute('aria-valuenow', max ?? '')
  expect(await widthOf()).toBe(Number(max))
  await attachScreenshot(window, testInfo, 'ai-panel-resized')

  await handle.dblclick()
  await expect(handle).toHaveAttribute('aria-valuenow', '300')
})

test('context panel hidden takes no room: no folded strip on the right', async ({
  window,
}, testInfo) => {
  await setViewport(window, 1600, 1000)
  await queue(window)
    .getByRole('button', { name: /Fix cart rounding/ })
    .first()
    .click()
  await expect(window.getByTestId('review-breadcrumb')).toContainText('#108')
  const toggle = window.locator('header button[aria-label="Context panel"]')
  await expect(window.getByRole('button', { name: 'Hide the context panel' })).toBeVisible()
  await window.getByRole('button', { name: 'Hide the context panel' }).click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  // The review fills the window up to its right edge.
  const review = window.getByTestId('review-view').locator('> *').first()
  await expect(review).toBeVisible()
  const viewport = window.viewportSize()?.width ?? (await window.evaluate(() => innerWidth))
  const box = await review.boundingBox()
  expect(Math.round((box?.x ?? 0) + (box?.width ?? 0))).toBe(viewport)
  await attachScreenshot(window, testInfo, 'didactic-panel-closed')
  await toggle.click()
  await expect(window.getByRole('button', { name: 'Hide the context panel' })).toBeVisible()
})

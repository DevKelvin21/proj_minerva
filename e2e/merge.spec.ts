import {
  test,
  expect,
  launchMinerva,
  closeMinerva,
  mainWindow,
  setViewport,
  attachScreenshot,
  openSubmitReview,
} from './fixtures'
import type { Page } from './fixtures'

/**
 * Merge + auto-merge / auto-complete (mock only: writes land in the in-memory
 * GitHub universe "shopwave" and the Azure fake server "contoso").
 *
 * - shopwave/api: every method, auto-merge allowed. #482 can merge now, #479
 *   waits for checks (auto-merge offered).
 * - shopwave/web: no rebase, auto-merge off; #190 has conflicts.
 * - contoso storefront-web #108: ready, a merge-strategy policy forbids
 *   rebase, one linked work item. orders-api #101: auto-complete already on.
 *
 * Main asks with a native dialog before every write; `MINERVA_TEST_CONFIRM`
 * answers it (mock mode only).
 */

const aside = (page: Page) => page.getByRole('complementary', { name: 'Pull request list' })
const popover = (page: Page) => page.getByTestId('merge-popover')

const GH_READY = 'Add POST /carts/:id/apply-coupon endpoint'
const GH_PENDING = 'Add refunds table and migration for partial refunds'
const GH_CONFLICTS = 'Add dark mode toggle to account settings'
const AZ_READY = 'Fix cart rounding'
const AZ_AUTO = 'Checkout v2: order status and currency'

async function openPr(page: Page, title: string): Promise<void> {
  await aside(page).getByText(title).first().click()
  await expect(page.getByRole('heading', { name: title }).first()).toBeAttached()
  await expect(page.getByTestId('submit-review')).toBeVisible({ timeout: 20_000 })
}

/** The merge options live under the review form in the header's "Submit review" popover. */
async function openMergePopover(page: Page): Promise<void> {
  await openSubmitReview(page)
  await expect(popover(page)).toBeVisible()
  // The options arrive: either "ready" or a blocker.
  await expect(
    popover(page).locator('[data-testid="merge-ready"], [data-testid="merge-blocker"]'),
  ).toBeVisible()
}

async function withConfirm(
  answer: 'accept' | 'decline',
  outputDir: string,
  body: (page: Page) => Promise<void>,
): Promise<void> {
  const app = await launchMinerva(outputDir, { env: { MINERVA_TEST_CONFIRM: answer } })
  try {
    await body(await mainWindow(app))
  } finally {
    await closeMinerva(app)
  }
}

// eslint-disable-next-line no-empty-pattern
test('GitHub: merge #482 with the repository methods; the PR becomes merged', async ({}, testInfo) => {
  await withConfirm('accept', testInfo.outputPath('user-data'), async (window) => {
    await setViewport(window, 1600, 1000)
    await openPr(window, GH_READY)
    await openMergePopover(window)
    const panel = popover(window)
    await expect(panel).toContainText('Merge PR #482')
    await expect(panel.getByTestId('merge-ready')).toContainText('Ready')
    await expect(panel.getByRole('radio', { name: 'Merge commit' })).toBeChecked()
    await expect(panel.getByRole('radio', { name: 'Rebase' })).toBeEnabled()
    // Clean PR: GitHub has nothing to wait for, so auto-merge is off with a reason.
    await expect(panel.getByTestId('auto-merge-on')).toBeDisabled()
    await expect(panel.getByTestId('auto-merge-unavailable')).toContainText('Nothing is pending')
    await panel.getByRole('radio', { name: 'Squash' }).check()
    await panel.getByTestId('merge-delete-branch').check()
    await attachScreenshot(window, testInfo, 'github-merge-popover')

    await panel.getByTestId('merge-now').click()
    await expect(window.getByTestId('merge-notice')).toContainText('Merged')
    await expect(popover(window)).toHaveCount(0)
    await expect(window.getByTestId('submit-review')).toHaveCount(0)
    await expect(window.getByTestId('review-state')).toHaveText('Merged')
    await attachScreenshot(window, testInfo, 'github-merged')

    const state = await window.evaluate(async () => {
      const list = await window.minerva.scm.listPullRequests({ state: 'all' })
      return list.items.find((pr: { number: number }) => pr.number === 482)?.state
    })
    expect(state).toBe('merged')
  })
})

// eslint-disable-next-line no-empty-pattern
test('GitHub: auto-merge on #479 while checks run, shown with who and how, then off', async ({}, testInfo) => {
  await withConfirm('accept', testInfo.outputPath('user-data'), async (window) => {
    await setViewport(window, 1600, 1000)
    await openPr(window, GH_PENDING)
    await openMergePopover(window)
    const panel = popover(window)
    await expect(panel.getByTestId('merge-blocker')).toHaveAttribute(
      'data-blocker',
      'checks_pending',
    )
    await expect(panel.getByTestId('merge-now')).toBeDisabled()
    await panel.getByRole('radio', { name: 'Squash' }).check()
    await panel.getByTestId('auto-merge-on').click()

    const badge = window.getByTestId('auto-merge-badge')
    await expect(badge).toContainText('Auto-merge · Squash')
    await openMergePopover(window)
    const state = popover(window).getByTestId('auto-merge-state')
    await expect(state).toContainText('Auto-merge is on')
    await expect(state).toContainText('mgarcia')
    await expect(state).toContainText('Squash')
    await attachScreenshot(window, testInfo, 'github-auto-merge-on')

    await state.getByTestId('auto-merge-off').click()
    await expect(popover(window)).toHaveCount(0)
    await expect(window.getByTestId('auto-merge-badge')).toHaveCount(0)
    await expect(window.getByTestId('submit-review')).toBeVisible()
  })
})

test('GitHub: conflicts, a forbidden method and auto-merge turned off in the repository', async ({
  window,
}, testInfo) => {
  await setViewport(window, 1600, 1000)
  await openPr(window, GH_CONFLICTS)
  await openMergePopover(window)
  const panel = popover(window)
  await expect(panel.getByTestId('merge-blocker')).toHaveAttribute('data-blocker', 'conflicts')
  await expect(panel.getByTestId('merge-blocker')).toContainText('merge conflicts')
  await expect(panel.getByTestId('merge-now')).toBeDisabled()
  await expect(panel.getByRole('radio', { name: /Rebase/ })).toBeDisabled()
  await expect(panel).toContainText('Off in this repository')
  await expect(panel.getByTestId('auto-merge-unavailable')).toContainText(
    "Auto-merge is off in this repository's settings",
  )
  await attachScreenshot(window, testInfo, 'github-blocked')

  // Esc closes the popover; the Overview's "Before merge" card names the same blocker.
  await window.keyboard.press('Escape')
  await expect(popover(window)).toHaveCount(0)
  await expect(window.getByTestId('before-merge-blocker')).toHaveAttribute('data-blocker', 'conflicts')
})

test('main refuses stale or blocked merges with typed codes, before any dialog', async ({
  window,
}) => {
  const results = await window.evaluate(async () => {
    const list = await window.minerva.scm.listPullRequests({ state: 'open' })
    type Item = { number: number; repo: unknown; headSha: string }
    const byNumber = (n: number) => list.items.find((pr: Item) => pr.number === n) as Item
    const attempt = async (n: number, sha?: string) => {
      const pr = byNumber(n)
      try {
        await window.minerva.scm.merge({
          repo: pr.repo,
          number: n,
          expectedHeadSha: sha ?? pr.headSha,
          strategy: 'merge',
          deleteSourceBranch: false,
          transitionWorkItems: false,
        })
        return 'merged'
      } catch (error) {
        return /\[SCM:([A-Z_]+)\]/.exec(String(error))?.[1] ?? String(error)
      }
    }
    return {
      moved: await attempt(482, '0'.repeat(40)),
      conflicts: await attempt(190),
      checks: await attempt(77),
      pending: await attempt(479),
    }
  })
  expect(results).toEqual({
    moved: 'CONFLICT',
    conflicts: 'MERGE_CONFLICT',
    checks: 'CHECKS_FAILING',
    pending: 'CHECKS_FAILING',
  })
})

// eslint-disable-next-line no-empty-pattern
test('GitHub (declined): nothing is merged, quietly', async ({}, testInfo) => {
  await withConfirm('decline', testInfo.outputPath('user-data'), async (window) => {
    await openPr(window, GH_READY)
    await openMergePopover(window)
    await popover(window).getByTestId('merge-now').click()
    await expect(popover(window).getByTestId('merge-now')).toBeEnabled()
    await expect(popover(window).getByRole('alert')).toHaveCount(0)
    await expect(window.getByTestId('merge-notice')).toHaveCount(0)
  })
})

// eslint-disable-next-line no-empty-pattern
test('Azure DevOps: complete #108 semi-linear, deleting the branch and completing work items', async ({}, testInfo) => {
  await withConfirm('accept', testInfo.outputPath('user-data'), async (window) => {
    await setViewport(window, 1600, 1000)
    await openPr(window, AZ_READY)
    await openMergePopover(window)
    const panel = popover(window)
    await expect(panel).toContainText('Complete PR #108')
    await expect(panel.getByTestId('merge-now')).toContainText('Complete')
    await expect(panel.getByTestId('merge-ready')).toContainText('every required policy passed')
    await expect(panel.getByRole('radio', { name: /Rebase/ }).first()).toBeDisabled()
    await expect(panel).toContainText('Not allowed by branch policy')
    await panel.getByRole('radio', { name: 'Semi-linear merge' }).check()
    await panel.getByTestId('merge-delete-branch').check()
    await expect(panel.getByTestId('merge-work-items')).toBeChecked()
    await expect(panel.getByTestId('auto-merge-on')).toContainText('Set auto-complete')
    await attachScreenshot(window, testInfo, 'azure-complete-popover')

    await panel.getByTestId('merge-now').click()
    await expect(window.getByTestId('merge-notice')).toContainText('Merged')
    await attachScreenshot(window, testInfo, 'azure-completed')
  })
})

// eslint-disable-next-line no-empty-pattern
test('Azure DevOps: the auto-complete already on #101 (who, strategy, options), then cancelled', async ({}, testInfo) => {
  await withConfirm('accept', testInfo.outputPath('user-data'), async (window) => {
    await setViewport(window, 1600, 1000)
    await openPr(window, AZ_AUTO)
    await expect(window.getByTestId('auto-merge-badge')).toContainText('Auto-complete · Squash')
    await openMergePopover(window)
    const state = popover(window).getByTestId('auto-merge-state')
    await expect(state).toContainText('Auto-complete is on')
    await expect(state).toContainText('Ada Lovelace')
    await expect(state).toContainText('Deleted after merge')
    await expect(state).toContainText('Completed')
    await expect(popover(window).getByTestId('merge-blocker')).toContainText(
      'Required reviewers or branch policies',
    )
    await attachScreenshot(window, testInfo, 'azure-auto-complete-on')

    await state.getByTestId('auto-merge-off').click()
    await expect(window.getByTestId('auto-merge-badge')).toHaveCount(0)
    await openMergePopover(window)
    await expect(popover(window).getByTestId('auto-merge-state')).toHaveCount(0)
  })
})

test('tiled sizes: the control stays reachable and its popover fits the window', async ({
  window,
}, testInfo) => {
  await openPr(window, GH_PENDING)
  for (const viewport of [
    { name: 'vertical-half', w: 960, h: 1080 },
    { name: 'quarter', w: 960, h: 540 },
    { name: 'narrow', w: 700, h: 700 },
  ]) {
    await setViewport(window, viewport.w, viewport.h)
    await window.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await expect(window.getByTestId('submit-review')).toBeVisible()
    await openMergePopover(window)
    const box = await window.getByTestId('submit-review-popover').boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.w + 1)
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.h + 1)
    await attachScreenshot(window, testInfo, 'merge-' + viewport.name)
    await window.keyboard.press('Escape')
    await expect(popover(window)).toHaveCount(0)
  }
})

/** Left/right edges of the one-line PR header's parts, in order: state, title, approvals, Submit review. */
async function headerEdges(page: Page) {
  return page.evaluate(() => {
    const header = document.querySelector('[data-testid="review-header"]')
    const box = (el: Element | null | undefined) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { left: Math.round(r.left), right: Math.round(r.right) }
    }
    return {
      overflow: header ? header.scrollWidth - header.clientWidth : 1,
      header: box(header),
      parts: [
        box(header?.querySelector('[data-testid="review-state"]')),
        box(header?.querySelector('h1')),
        box(header?.querySelector('[data-testid="review-approvals"]')),
        box(header?.querySelector('[data-testid="submit-review"]')),
      ],
    }
  })
}

// The header gives way in order (`ReviewHeader`): the meta line under 700 px
// of header, the approvals text under 760 px, the action's label under 520 px.
const HEADER_WIDTHS = {
  en: [1600, 1400, 1360, 1200, 1040, 1024, 960, 900, 860, 760, 700, 600, 560],
  es: [1600, 1400, 1200, 1024, 900, 760, 600, 560],
}

for (const language of ['en', 'es'] as const) {
  test(`narrow windows (${language}): the PR header's state, title, approvals and Submit review never overlap`, async ({
    window,
  }, testInfo) => {
    await openPr(window, 'Checkout v2: submit validation')
    if (language === 'es') {
      await window.evaluate(() => window.minerva.settings.setLanguage({ language: 'es' }))
      await expect.poll(() => window.evaluate(() => document.documentElement.lang)).toBe('es')
    }
    for (const width of HEADER_WIDTHS[language]) {
      await setViewport(window, width, 800)
      await window.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      await expect(window.getByTestId('submit-review')).toBeVisible()
      const edges = await headerEdges(window)
      expect(edges.overflow, `width ${width}: nothing overflows the header`).toBeLessThanOrEqual(0)
      for (const part of edges.parts) expect(part, `width ${width}`).not.toBeNull()
      for (let i = 1; i < edges.parts.length; i++) {
        expect(
          edges.parts[i]!.left,
          `width ${width}: part ${i} starts after part ${i - 1}`,
        ).toBeGreaterThanOrEqual(edges.parts[i - 1]!.right)
      }
      expect(edges.parts[3]!.right, `width ${width}: Submit review inside the header`).toBeLessThanOrEqual(
        edges.header!.right,
      )
      // The action keeps its name: its label, or (narrow) its aria-label.
      await expect(window.getByTestId('submit-review')).toHaveAccessibleName(
        language === 'es' ? /Enviar revisión/ : /Submit review/,
      )
      await attachScreenshot(window, testInfo, `header-${language}-${width}`)
    }
  })
}

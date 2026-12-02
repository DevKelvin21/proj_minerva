import {
  test,
  expect,
  attachScreenshot,
  openAnalysisTab,
  htmlDiagrams,
  navItem,
  showReviewView,
} from './fixtures'
import type { Page } from './fixtures'

/**
 * Port de scripts/smoke-cloud-section.mjs (F15/T78): la sección condicional
 * "Infraestructura cloud" con DOS diagramas HTML (fixture:
 * shopwave/checkout-service#77), y el caso negativo (#482 sin IaC ⇒ sin vista).
 * In the review it is the navigator's "Cloud" view: its explanation and one
 * wide diagram stage per diagram.
 */

async function analyze(window: Page, prTitle: string): Promise<void> {
  await window.getByText(prTitle).first().click()
  await openAnalysisTab(window)
  await window.getByTestId('didactic-placeholder').getByRole('button', { name: 'Analyze PR' }).click()
  await expect(window.getByRole('button', { name: /Re-?analyze/i })).toBeEnabled({
    timeout: 90_000,
  })
}

test('PR #77 con IaC: vista cloud con dos diagramas HTML', async ({ window }, testInfo) => {
  await analyze(window, 'Fix race condition in payment webhook')

  await showReviewView(window, 'cloud')
  const view = window.getByTestId('section-view')
  await expect(view).toHaveAttribute('data-section', 'cloud')

  // Subtítulos big picture + zoom, one stage each.
  const stages = view.getByTestId('diagram-stage')
  await expect(stages).toHaveCount(2)
  await expect(stages.nth(0)).toContainText('Full system')
  await expect(stages.nth(1)).toContainText('Where this PR lands')

  // Two HTML diagrams, visible and sized to their content (not the 48 px
  // floor of an unmeasured frame).
  const diagrams = htmlDiagrams(view)
  await expect(diagrams).toHaveCount(2)
  for (const diagram of await diagrams.all()) {
    await expect(diagram).toBeVisible()
    await expect
      .poll(() => diagram.evaluate((el) => el.getBoundingClientRect().height))
      .toBeGreaterThan(150)
  }
  // Big picture: the whole AWS system, the handler under discussion focused.
  const bigPicture = diagrams.nth(0).contentFrame()
  await expect(bigPicture.locator('.group', { hasText: 'AWS' })).toBeVisible()
  await expect(bigPicture.locator('.node.focus', { hasText: 'Webhook handler' })).toBeVisible()
  await expect(bigPicture.locator('.node')).toHaveCount(7)
  // Zoom: the services the PR touches are marked.
  const zoom = diagrams.nth(1).contentFrame()
  await expect(zoom.locator('.node.changed', { hasText: 'Orders table' })).toBeVisible()
  // Markdown didáctico.
  await expect(view.getByText('Lambda').first()).toBeVisible()

  await attachScreenshot(window, testInfo, 'cloud-section-77')
})

test('PR #482 sin IaC: NO aparece la vista cloud (caso negativo)', async ({ window }) => {
  await analyze(window, 'Add POST /carts/:id/apply-coupon')
  // El análisis completo ya está pintado (Re-analizar habilitado): la
  // ausencia de la entrada es concluyente, no una carrera.
  await expect(navItem(window, 'architecture')).toBeVisible()
  await expect(navItem(window, 'cloud')).toHaveCount(0)
})

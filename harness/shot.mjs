const h = await import('./perf-harness-lib.mjs')
const { page, done } = await h.open()
try {
  await page.getByText('Migrate every widget to design tokens').first().click()
  await page.getByText('Large generated PR for performance').first().waitFor({ state: 'visible', timeout: 30000 })
  await page.getByText('Files').first().click()
  await page.waitForFunction(() => document.querySelector('[data-testid="diff-scroll"] .shiki-token'), null, { timeout: 60000 })
  await new Promise((r) => setTimeout(r, 800))
  await page.screenshot({ path: process.argv[2] })
} finally { await done() }

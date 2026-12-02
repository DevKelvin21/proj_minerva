// Measures main-thread blocking while a (mock) analysis streams with the Files tab showing the
// 4,000-line file. Also records how many analysis-progress pushes arrived.
const h = await import('./perf-harness-lib.mjs')
const { page, done } = await h.open()
try {
  await page.getByText('Migrate every widget to design tokens').first().click()
  await page.getByText('Large generated PR for performance').first().waitFor({ state: 'visible', timeout: 30000 })
  await page.getByText('Files').first().click()
  await page.waitForFunction(() => document.querySelector('[data-testid="diff-scroll"] .shiki-token'), null, { timeout: 60000 })
  await new Promise((r) => setTimeout(r, 1500))
  await page.evaluate(() => {
    window.__long = []
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration) }).observe({ type: 'longtask' })
  })
  const t0 = Date.now()
  await page.getByRole('button', { name: 'Analyze PR' }).first().click()
  // Wait until the analysis finishes (the Analyze button goes away and a summary shows) or 60 s.
  const chip = []
  for (let i = 0; i < 24; i++) {
    await new Promise((r) => setTimeout(r, 500))
    chip.push(await page.getByTestId('ai-status-chip').innerText().catch(() => '?'))
  }
  console.log([...new Set(chip)].join(' | '))
  const long = await page.evaluate(() => window.__long)
  console.log(JSON.stringify({ streamWallMs: Date.now() - t0, longTasks: long.length, longTaskMs: Math.round(long.reduce((a, b) => a + b, 0)), maxLongTask: Math.round(Math.max(0, ...long)) }))
} finally { await done() }

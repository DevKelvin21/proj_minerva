// CPU-profiles the Files tab click on the large mock PR; prints self time by function.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
const WT = process.env.WT
const require = createRequire(join(WT, 'package.json'))
const { chromium } = require('@playwright/test')
const h = await import('./perf-harness-lib.mjs')
const { app, browser, page, done } = await h.open()
await page.getByText('Migrate every widget to design tokens').first().click()
await page.getByText('Large generated PR for performance').first().waitFor({ state: 'visible', timeout: 30000 })
await new Promise(r=>setTimeout(r,1000))
const cdp = await page.context().newCDPSession(page)
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval',{interval:200}); await cdp.send('Profiler.start')
await page.getByText('Files').first().click()
await page.waitForFunction(() => document.querySelector('[data-testid="diff-scroll"] .shiki-token'), null, { timeout: 60000 })
await new Promise(r=>setTimeout(r,300))
const { profile } = await cdp.send('Profiler.stop')
writeFileSync('files.cpuprofile', JSON.stringify(profile))
const byId = new Map(profile.nodes.map(n=>[n.id,n])); const self = new Map()
const dt = profile.timeDeltas; profile.samples.forEach((id,i)=>{ self.set(id,(self.get(id)||0)+(dt[i]||0)) })
const agg = {}
for (const [id,us] of self) { const n=byId.get(id); const cf=n.callFrame; const file=(cf.url.split('/').pop()||'(native)'); const k=cf.functionName+' @'+file+':'+cf.lineNumber; agg[k]=(agg[k]||0)+us }
Object.entries(agg).sort((a,b)=>b[1]-a[1]).slice(0,30).forEach(([k,v])=>console.log((v/1000).toFixed(0).padStart(6),'ms',k))
await done()

import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const WT = process.env.WT
const require = createRequire(join(WT, 'package.json'))
const { chromium } = require('@playwright/test')
const dir = mkdtempSync(join(tmpdir(), 'minerva-perf-'))
const env = { ...process.env, MINERVA_MOCK: '1', MINERVA_MOCK_AI: '1', MINERVA_UPDATER: 'off', MINERVA_TRAY: 'off', MINERVA_MOCK_GH_AUTH: 'signed_in', MINERVA_USER_DATA_DIR: dir }
delete env.ELECTRON_RUN_AS_NODE
const proc = spawn(require('electron'), ['out/main/index.js', '--remote-debugging-port=0'], { cwd: WT, env, stdio: ['ignore', 'ignore', 'pipe'] })
const ws = await new Promise((res) => { let b = ''; proc.stderr.on('data', (d) => { b += d; const m = b.match(/DevTools listening on (ws:\/\/\S+)/); if (m) res(m[1]) }) })
proc.stderr.resume()
const browser = await chromium.connectOverCDP(ws)
const ctx = browser.contexts()[0]
const page = ctx.pages()[0] ?? (await ctx.waitForEvent('page'))
const cdp = await ctx.newCDPSession(page)
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start')
await page.getByText('apply-coupon').first().waitFor({ state: 'visible', timeout: 30000 })
const at = await page.evaluate(() => Math.round(performance.now()))
const { profile } = await cdp.send('Profiler.stop')
writeFileSync(process.argv[2], JSON.stringify(profile))
console.log('home at', at)
await browser.close(); proc.kill('SIGTERM'); await new Promise((r) => proc.once('exit', r)); rmSync(dir, { recursive: true, force: true })

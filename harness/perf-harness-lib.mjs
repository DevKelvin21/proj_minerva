import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const WT = process.env.WT
const require = createRequire(join(WT, 'package.json'))
const { chromium } = require('@playwright/test')
const electronPath = require('electron')
export async function open(extraEnv = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'minerva-perf-'))
  const env = { ...process.env, MINERVA_MOCK: '1', MINERVA_MOCK_AI: '1', MINERVA_MOCK_LARGE_PR: '1', MINERVA_UPDATER: 'off', MINERVA_TRAY: 'off', MINERVA_MOCK_OPEN_VSX: '1', MINERVA_MOCK_GH_AUTH: 'signed_in', MINERVA_USER_DATA_DIR: dir, ...extraEnv }
  delete env.ELECTRON_RUN_AS_NODE
  const exe = process.env.MINERVA_EXE
  const proc = spawn(exe ?? electronPath, [...(exe ? [] : ['out/main/index.js']), '--remote-debugging-port=0'], { cwd: WT, env, stdio: ['ignore', 'ignore', 'pipe'] })
  const ws = await new Promise((res, rej) => { let b = ''; const on = (d) => { b += d; const m = b.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { proc.stderr.off('data', on); proc.stderr.resume(); res(m[1]) } }; proc.stderr.on('data', on); setTimeout(() => rej(new Error('no cdp')), 20000) })
  const browser = await chromium.connectOverCDP(ws)
  const ctx = browser.contexts()[0]
  let page = ctx.pages().find((p) => !p.url().startsWith('devtools')) ?? (await ctx.waitForEvent('page'))
  await page.getByText('apply-coupon').first().waitFor({ state: 'visible', timeout: 30000 })
  const done = async () => { await browser.close().catch(() => {}); proc.kill('SIGTERM'); await new Promise((r) => { const k = setTimeout(() => { proc.kill('SIGKILL'); r() }, 4000); proc.once('exit', () => { clearTimeout(k); r() }) }); rmSync(dir, { recursive: true, force: true }) }
  return { proc, browser, page, done }
}

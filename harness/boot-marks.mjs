import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const WT = process.env.WT
const require = createRequire(join(WT, 'package.json'))
const WebSocket = require('ws')
const dir = process.env.REUSE_DIR ?? mkdtempSync(join(tmpdir(), 'minerva-perf-'))
const env = { ...process.env, MINERVA_MOCK: '1', MINERVA_MOCK_AI: '1', MINERVA_UPDATER: 'off', MINERVA_TRAY: 'off', MINERVA_MOCK_GH_AUTH: 'signed_in', MINERVA_USER_DATA_DIR: dir }
delete env.ELECTRON_RUN_AS_NODE
const t0 = Date.now()
const exe = process.env.MINERVA_EXE
const reuse = process.env.REUSE_DIR
const proc = spawn(exe ?? require('electron'), [...(exe ? [] : ['out/main/index.js']), '--remote-debugging-port=0'], { cwd: WT, env, stdio: ['ignore', 'ignore', 'pipe'] })
const ws0 = await new Promise((res) => { let b = ''; proc.stderr.on('data', (d) => { b += d; const m = b.match(/DevTools listening on (ws:\/\/\S+)/); if (m) res(m[1]) }) })
proc.stderr.resume()
const port = new URL(ws0).port
// Poll /json/list for the page target as early as possible, attach raw CDP (no Playwright, no throttling override).
let target
while (!target) { try { const l = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json(); target = l.find((t) => t.type === 'page') } catch {} ; if (!target) await new Promise((r) => setTimeout(r, 20)) }
const attachAt = Date.now() - t0
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => ws.on('open', r))
let id = 0; const call = (method, params) => new Promise((res) => { const my = ++id; ws.on('message', function h(m) { const d = JSON.parse(m); if (d.id === my) { ws.off('message', h); res(d.result) } }); ws.send(JSON.stringify({ id: my, method, params })) })
const ev = (expr) => call('Runtime.evaluate', { expression: expr, returnByValue: true }).then((r) => r.result.value)
let found = null
for (let i = 0; i < 400 && !found; i++) {
  found = await ev("(() => { const el = [...document.querySelectorAll('*')].find(e => e.childElementCount === 0 && /apply-coupon/.test(e.textContent)); return el ? { at: Math.round(performance.now()), vis: document.visibilityState, hidden: document.hidden } : null })()").catch(() => null)
  if (!found) await new Promise((r) => setTimeout(r, 10))
}
const nav = await ev("(() => { const n = performance.getEntriesByType('navigation')[0]; const f = performance.getEntriesByName('first-contentful-paint')[0]; return { dcl: Math.round(n.domContentLoadedEventEnd), fcp: f && Math.round(f.startTime), now: Math.round(performance.now()), vis: document.visibilityState } })()")
console.log(JSON.stringify({ attachAt, found, nav, wallMs: Date.now() - t0 }))
ws.close(); proc.kill('SIGTERM'); await new Promise((r) => proc.once('exit', r)); if (!process.env.REUSE_DIR) rmSync(dir, { recursive: true, force: true })

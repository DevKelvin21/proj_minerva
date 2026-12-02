// Reads main-process memory and loaded-module count via the Node inspector (--inspect=0).
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const WT = process.env.WT
const require = createRequire(join(WT, 'package.json'))
const WebSocket = require('ws')
const electronPath = require('electron')
const dir = mkdtempSync(join(tmpdir(), 'minerva-perf-'))
const env = { ...process.env, MINERVA_MOCK: '1', MINERVA_MOCK_AI: '1', MINERVA_UPDATER: 'off', MINERVA_TRAY: 'off', MINERVA_MOCK_GH_AUTH: 'signed_in', MINERVA_USER_DATA_DIR: dir }
delete env.ELECTRON_RUN_AS_NODE
const exe = process.env.MINERVA_EXE
const proc = spawn(exe ?? electronPath, [...(exe ? [] : ['out/main/index.js']), '--inspect=0', '--remote-debugging-port=0'], { cwd: WT, env, stdio: ['ignore', 'ignore', 'pipe'] })
const wsUrl = await new Promise((res) => { let b = ''; proc.stderr.on('data', (d) => { b += d; const m = b.match(/Debugger listening on (ws:\/\/\S+)/); if (m) res(m[1]) }) })
await new Promise((r) => setTimeout(r, Number(process.env.WAIT_MS ?? 8000)))
const ws = new WebSocket(wsUrl)
await new Promise((r) => ws.on('open', r))
let id = 0
const call = (method, params) => new Promise((res) => { const my = ++id; ws.on('message', function h(m) { const d = JSON.parse(m); if (d.id === my) { ws.off('message', h); res(d.result) } }); ws.send(JSON.stringify({ id: my, method, params })) })
await call('Runtime.enable')
await call('HeapProfiler.collectGarbage')
const r = await call('Runtime.evaluate', { expression: 'JSON.stringify({mem: process.memoryUsage(), uptime: process.uptime()})', returnByValue: true })
const m = JSON.parse(r.result.value)
const mb = (x) => +(x / 1048576).toFixed(1)
console.log(JSON.stringify({ rssMB: mb(m.mem.rss), heapUsedMB: mb(m.mem.heapUsed), heapTotalMB: mb(m.mem.heapTotal), externalMB: mb(m.mem.external), uptime: m.uptime }))
ws.close(); proc.kill('SIGTERM'); await new Promise((r) => proc.once('exit', r)); rmSync(dir, { recursive: true, force: true })

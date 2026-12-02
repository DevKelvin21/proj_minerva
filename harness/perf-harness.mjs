// Minerva perf harness: launches the BUILT app (or a packaged binary) on the mock with an
// isolated userData and a CDP port, and measures startup, PR open, Files, file switch,
// palette typing, diff scroll, sidebar switch, idle CPU/memory and IPC traffic.
// Usage: node perf-harness.mjs <label> [--exe <binary>] [--runs N] [--idle-sec S] [--skip-flows]
import { spawn, execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const WT = process.env.WT
const require = createRequire(join(WT, 'package.json'))
const { chromium } = require('@playwright/test')
const electronPath = require('electron')

const args = process.argv.slice(2)
const label = args[0] ?? 'run'
const opt = (name, def) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : def
}
const exe = opt('--exe', null)
const runs = Number(opt('--runs', '3'))
const idleSec = Number(opt('--idle-sec', '70'))
const coldOnly = args.includes('--cold-only')
const skipFlows = args.includes('--skip-flows')
const OUT = opt('--out', join(process.cwd(), 'perf-' + label + '.json'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function launch(userDataDir, extraEnv = {}) {
  const env = {
    ...process.env,
    MINERVA_MOCK: '1',
    MINERVA_MOCK_AI: '1',
    MINERVA_MOCK_LARGE_PR: '1',
    MINERVA_UPDATER: 'off',
    MINERVA_TRAY: 'off',
    MINERVA_MOCK_OPEN_VSX: '1',
    MINERVA_MOCK_GH_AUTH: 'signed_in',
    MINERVA_PERF_IPC: '1',
    MINERVA_USER_DATA_DIR: userDataDir,
    ...extraEnv,
  }
  delete env.ELECTRON_RUN_AS_NODE
  const t0 = performance.now()
  const proc = spawn(exe ?? electronPath, [...(exe ? [] : ['out/main/index.js']), '--remote-debugging-port=0'], {
    cwd: WT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const ipc = [] // { t, channel, ms }
  let outBuf = ''
  proc.stdout.on('data', (d) => {
    outBuf += d.toString()
    let nl
    while ((nl = outBuf.indexOf('\n')) >= 0) {
      const line = outBuf.slice(0, nl)
      outBuf = outBuf.slice(nl + 1)
      const m = line.match(/\[perf-ipc\] (\S+) ([\d.]+)ms/)
      if (m) ipc.push({ t: performance.now() - t0, channel: m[1], ms: Number(m[2]) })
    }
  })
  const ws = new Promise((resolve, reject) => {
    let buf = ''
    const onData = (d) => {
      buf += d.toString()
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/)
      if (m) {
        proc.stderr.off('data', onData)
        proc.stderr.resume()
        resolve(m[1])
      }
    }
    proc.stderr.on('data', onData)
    setTimeout(() => reject(new Error('no CDP')), 20000)
  })
  return { proc, t0, ipc, ws }
}

async function stop(app, browser) {
  await browser?.close().catch(() => {})
  app.proc.kill('SIGTERM')
  await new Promise((r) => {
    if (app.proc.exitCode !== null) return r()
    const k = setTimeout(() => {
      app.proc.kill('SIGKILL')
      r()
    }, 4000)
    app.proc.once('exit', () => {
      clearTimeout(k)
      r()
    })
  })
}

async function mainPage(browser) {
  const ctx = browser.contexts()[0]
  let page = ctx.pages().find((p) => !p.url().includes('#didactic') && !p.url().startsWith('devtools'))
  if (!page) page = await ctx.waitForEvent('page', { timeout: 20000 })
  return page
}

/** Process tree of the app: pid, ppid, rss (KB), cputime seconds, command. */
function processTree(rootPid) {
  const out = execSync('ps -axo pid=,ppid=,pgid=,rss=,time=,command=').toString().trim().split('\n')
  const rows = out.map((l) => {
    const m = l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)
    const [mm, ss] = m[5].split(':').length === 3 ? [0, 0] : m[5].split(':')
    const parts = m[5].split(':').map(Number)
    let secs = 0
    for (const p of parts) secs = secs * 60 + p
    return { pid: +m[1], ppid: +m[2], pgid: +m[3], rss: +m[4], cpu: secs, cmd: m[6] }
  })
  const keep = new Set([rootPid])
  let grew = true
  while (grew) {
    grew = false
    for (const r of rows) if (!keep.has(r.pid) && keep.has(r.ppid)) (keep.add(r.pid), (grew = true))
  }
  return rows
    .filter((r) => keep.has(r.pid))
    .map((r) => ({
      ...r,
      kind: /opencode/.test(r.cmd)
        ? 'opencode'
        : /--type=renderer/.test(r.cmd)
          ? 'renderer'
          : /--type=gpu/.test(r.cmd)
            ? 'gpu'
            : /--type=utility/.test(r.cmd)
              ? 'utility'
              : r.pid === rootPid
                ? 'main'
                : 'other',
    }))
}

function summarizeTree(rows) {
  const by = {}
  for (const r of rows) {
    by[r.kind] ??= { rssMB: 0, cpuSec: 0, n: 0 }
    by[r.kind].rssMB += r.rss / 1024
    by[r.kind].cpuSec += r.cpu
    by[r.kind].n++
  }
  for (const k of Object.keys(by)) by[k].rssMB = +by[k].rssMB.toFixed(1)
  return by
}

function ipcSummary(list) {
  const by = {}
  for (const e of list) {
    by[e.channel] ??= { n: 0, totalMs: 0, maxMs: 0 }
    by[e.channel].n++
    by[e.channel].totalMs = +(by[e.channel].totalMs + e.ms).toFixed(1)
    by[e.channel].maxMs = Math.max(by[e.channel].maxMs, e.ms)
  }
  return Object.fromEntries(Object.entries(by).sort((a, b) => b[1].n - a[1].n))
}

const INSTRUMENT = () => {
  if (window.__perf) return
  const p = { long: [], events: [] }
  window.__perf = p
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) p.long.push({ start: e.startTime, dur: e.duration })
  }).observe({ type: 'longtask', buffered: true })
  new PerformanceObserver((l) => {
    for (const e of l.getEntries())
      p.events.push({ name: e.name, start: e.startTime, dur: e.duration, proc: e.processingEnd - e.processingStart })
  }).observe({ type: 'event', durationThreshold: 16, buffered: true })
}

async function window_(page, fromMs) {
  return page.evaluate((from) => {
    const p = window.__perf
    const long = p.long.filter((e) => e.start >= from)
    const events = p.events.filter((e) => e.start >= from)
    return {
      longTasks: long.length,
      longTaskMs: Math.round(long.reduce((a, e) => a + e.dur, 0)),
      maxLongTask: Math.round(Math.max(0, ...long.map((e) => e.dur))),
      maxEvent: Math.round(Math.max(0, ...events.map((e) => e.dur))),
      events: events.length,
    }
  }, fromMs)
}

const now = (page) => page.evaluate(() => performance.now())
const heap = async (page) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {})
  const { usedSize } = await cdp.send('Runtime.getHeapUsage')
  await cdp.detach().catch(() => {})
  return {
    usedMB: +(usedSize / 1048576).toFixed(1),
    dom: await page.evaluate(() => document.getElementsByTagName('*').length),
  }
}

async function timed(page, fn) {
  const from = await now(page)
  const t = performance.now()
  await fn()
  const ms = Math.round(performance.now() - t)
  return { ms, ...(await window_(page, from)) }
}

async function coldStart(i, reuseDir = null) {
  const dir = reuseDir ?? mkdtempSync(join(tmpdir(), 'minerva-perf-'))
  const app = launch(dir)
  let browser
  try {
    const wsUrl = await app.ws
    const tCdp = performance.now() - app.t0
    browser = await chromium.connectOverCDP(wsUrl)
    const page = await mainPage(browser)
    await page.getByText('apply-coupon').first().waitFor({ state: 'visible', timeout: 30000 })
    const tHome = performance.now() - app.t0
    const nav = await page.evaluate(() => {
      const n = performance.getEntriesByType('navigation')[0]
      const fcp = performance.getEntriesByName('first-contentful-paint')[0]
      return {
        dcl: Math.round(n.domContentLoadedEventEnd),
        load: Math.round(n.loadEventEnd),
        fcp: fcp ? Math.round(fcp.startTime) : null,
        homeAt: Math.round(performance.now()),
        scriptBytes: performance
          .getEntriesByType('resource')
          .filter((r) => r.name.endsWith('.js'))
          .reduce((a, r) => a + (r.decodedBodySize || 0), 0),
      }
    })
    await sleep(1500)
    const startupIpc = ipcSummary(app.ipc)
    return { i, cdpMs: Math.round(tCdp), homeMs: Math.round(tHome), nav, startupIpc, ipcCalls: app.ipc.length, timeline: app.ipc.map((e) => Math.round(e.t) + ' ' + e.channel + ' ' + e.ms) }
  } finally {
    await stop(app, browser)
    if (!reuseDir) rmSync(dir, { recursive: true, force: true })
  }
}

async function flows(withIdle) {
  const dir = mkdtempSync(join(tmpdir(), 'minerva-perf-'))
  const app = launch(dir)
  let browser
  const r = {}
  try {
    browser = await chromium.connectOverCDP(await app.ws)
    const page = await mainPage(browser)
    await page.evaluate(INSTRUMENT)
    await page.getByText('apply-coupon').first().waitFor({ state: 'visible', timeout: 30000 })
    await sleep(3000)
    r.homeHeap = await heap(page)
    const mark = () => app.ipc.length

    // Idle with the watcher running (default 60 s interval): CPU seconds and RSS per process kind.
    if (withIdle) {
      const before = summarizeTree(processTree(app.proc.pid))
      const ipcIdleFrom = mark()
      await sleep(idleSec * 1000)
      const after = summarizeTree(processTree(app.proc.pid))
      r.idle = { seconds: idleSec, before, after, ipc: ipcSummary(app.ipc.slice(ipcIdleFrom)) }
    }

    // Sidebar Queue -> Inbox -> Queue.
    let from = mark()
    r.sidebarInbox = await timed(page, async () => {
      await page.getByRole('button', { name: /^Inbox/ }).first().click()
      await page.getByTestId('activity-inbox').waitFor({ state: 'visible' })
    })
    r.sidebarQueue = await timed(page, async () => {
      await page.getByRole('button', { name: /^Queue/ }).first().click()
      await page.getByTestId('review-queue').waitFor({ state: 'visible' })
    })
    r.sidebarIpc = ipcSummary(app.ipc.slice(from))

    // Sidebar search typing.
    const search = page.getByRole('searchbox', { name: 'Search pull requests' })
    from = await now(page)
    await search.click()
    await search.pressSequentially('migrate widget tokens', { delay: 40 })
    r.sidebarSearchTyping = await window_(page, from)
    await search.fill('')

    // Open the large PR (Conversation).
    from = mark()
    r.openPr = await timed(page, async () => {
      await page.getByText('Migrate every widget to design tokens').first().click()
      await page.getByText('Large generated PR for performance').first().waitFor({ state: 'visible', timeout: 30000 })
    })
    r.openPrIpc = ipcSummary(app.ipc.slice(from))
    await sleep(1000)
    r.conversationHeap = await heap(page)

    // Files tab: first paint of the diff, then highlighting done.
    from = mark()
    const t0 = await now(page)
    r.filesTab = await timed(page, async () => {
      await page.getByText('Files').first().click()
      await page.getByTestId('diff-scroll').first().waitFor({ state: 'visible', timeout: 30000 })
      await page.getByTestId('diff-scroll').getByText('@@').first().waitFor({ state: 'visible', timeout: 30000 })
    })
    await page.waitForFunction(() => document.querySelector('[data-testid="diff-scroll"] .shiki-token'), null, {
      timeout: 60000,
    })
    r.filesTabHighlighted = { ms: Math.round((await now(page)) - t0), ...(await window_(page, t0)) }
    r.filesIpc = ipcSummary(app.ipc.slice(from))
    await sleep(500)
    r.filesHeap = await heap(page)
    r.firstFile = await page.evaluate(() => document.querySelector('[data-testid="diff-scroll"]')?.textContent?.slice(0, 80))

    // Scroll the long diff.
    const scrollBox = page.getByTestId('diff-scroll').first()
    const box = await scrollBox.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + Math.min(300, box.height / 2))
    from = await now(page)
    await page.evaluate(() => {
      window.__frames = []
      const loop = (t) => {
        window.__frames.push(t)
        if (window.__frames.length < 100000 && !window.__stopFrames) requestAnimationFrame(loop)
      }
      window.__stopFrames = false
      requestAnimationFrame(loop)
    })
    for (let i = 0; i < 40; i++) {
      await page.mouse.wheel(0, 600)
      await sleep(25)
    }
    await sleep(300)
    const frames = await page.evaluate(() => {
      window.__stopFrames = true
      const f = window.__frames
      const gaps = f.slice(1).map((t, i) => t - f[i])
      return {
        frames: f.length,
        spanMs: Math.round(f[f.length - 1] - f[0]),
        maxGapMs: Math.round(Math.max(...gaps)),
        over50: gaps.filter((g) => g > 50).length,
      }
    })
    r.scroll = { ...frames, ...(await window_(page, from)) }

    // Switch to a small file, then back to the big one.
    r.switchSmall = await timed(page, async () => {
      await page.getByText('Widget41.tsx').first().click()
      await page.getByTestId('diff-scroll').getByText('Widget41Legacy0', { exact: false }).first().waitFor({ state: 'visible' })
    })
    r.switchBig = await timed(page, async () => {
      await page.getByText('generated-tokens.ts').first().click()
      await page.getByTestId('diff-scroll').getByText('GENERATED_TOKENS', { exact: false }).first().waitFor({ state: 'visible' })
    })
    // Five quick switches between small files.
    r.switchFive = await timed(page, async () => {
      for (const n of [42, 43, 45, 46, 47]) {
        await page.getByText('Widget' + n + '.tsx').first().click()
        await page.getByTestId('diff-scroll').getByText('Widget' + n + 'Legacy0', { exact: false }).first().waitFor({ state: 'visible' })
      }
    })

    // Drag the sidebar edge (resizes the diff panel) with the big file open.
    await page.getByText('generated-tokens.ts').first().click()
    await page.getByTestId('diff-scroll').getByText('GENERATED_TOKENS', { exact: false }).first().waitFor({ state: 'visible' })
    await sleep(800)
    const handle = page.getByTestId('sidebar-resize').first()
    const hb = await handle.boundingBox().catch(() => null)
    if (hb) {
      from = await now(page)
      const t = performance.now()
      await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2)
      await page.mouse.down()
      for (let i = 1; i <= 30; i++) {
        await page.mouse.move(hb.x + hb.width / 2 + i * 4, hb.y + hb.height / 2)
      }
      await page.mouse.up()
      await sleep(300)
      r.sidebarDrag = { ms: Math.round(performance.now() - t), ...(await window_(page, from)) }
    }

    // Analysis streaming while the big file is on screen (mock AI, ~10 s).
    from = await now(page)
    await page.getByRole('button', { name: 'Analyze PR' }).first().click()
    for (let i = 0; i < 40; i++) {
      await sleep(500)
      const chip = await page.getByTestId('ai-status-chip').innerText().catch(() => '')
      if (/Ready/.test(chip)) break
    }
    r.streaming = await window_(page, from)

    // Cmd+K palette typing.
    from = await now(page)
    await page.keyboard.press('Meta+K')
    await page.getByRole('dialog').first().waitFor({ state: 'visible' })
    await page.keyboard.type('widget tokens 4', { delay: 40 })
    r.paletteTyping = await window_(page, from)
    await page.keyboard.press('Escape')
    r.endHeap = await heap(page)
    r.totalIpc = app.ipc.length
  } catch (e) {
    const page = await mainPage(browser).catch(() => null)
    await page?.screenshot({ path: 'perf-fail.png' }).catch(() => {})
    console.log('partial', JSON.stringify(r, null, 1))
    throw e
  } finally {
    await stop(app, browser)
    rmSync(dir, { recursive: true, force: true })
  }
  return r
}

const result = { label, exe, date: new Date().toISOString(), cold: [] }
for (let i = 0; i < runs; i++) {
  const c = await coldStart(i)
  console.log('cold', i, c.homeMs, 'ms home', c.nav)
  result.cold.push(c)
}
const homes = result.cold.map((c) => c.homeMs).sort((a, b) => a - b)
result.coldMedianHomeMs = homes[Math.floor(homes.length / 2)]
const warmRuns = Number(opt('--warm', '0'))
if (warmRuns > 0) {
  const dir = mkdtempSync(join(tmpdir(), 'minerva-perf-warm-'))
  await coldStart(-1, dir) // primes the code cache and settings
  result.warm = []
  for (let i = 0; i < warmRuns; i++) {
    const c = await coldStart(i, dir)
    console.log('warm', i, c.homeMs, 'ms home')
    result.warm.push(c)
  }
  rmSync(dir, { recursive: true, force: true })
  const w = result.warm.map((c) => c.homeMs).sort((a, b) => a - b)
  result.warmMedianHomeMs = w[Math.floor(w.length / 2)]
}
const flowRuns = Number(opt('--flow-runs', '1'))
if (!skipFlows) {
  result.flowRuns = []
  for (let i = 0; i < flowRuns; i++) {
    const f = await flows(i === 0)
    console.log('flow run', i, 'files', f.filesTab?.ms, 'switchBig', f.switchBig?.ms)
    result.flowRuns.push(f)
  }
  // Median of every numeric leaf across runs.
  const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]
  const merge = (objs) => {
    const out = {}
    for (const k of Object.keys(objs[0] ?? {})) {
      const vals = objs.map((o) => o?.[k]).filter((v) => v !== undefined)
      if (vals.every((v) => typeof v === 'number')) out[k] = median(vals)
      else if (vals.every((v) => v && typeof v === 'object')) out[k] = merge(vals)
      else out[k] = vals[0]
    }
    return out
  }
  result.flows = merge(result.flowRuns)
  result.flows.idle = result.flowRuns[0].idle
  console.log(JSON.stringify(result.flows, null, 1))
}
writeFileSync(OUT, JSON.stringify(result, null, 2))
console.log('median home', result.coldMedianHomeMs, 'written', OUT)

// node report.mjs before.json after.json -> markdown table of the main metrics
import { readFileSync } from 'node:fs'
const [b, a] = process.argv.slice(2).map((p) => JSON.parse(readFileSync(p, 'utf8')))
const get = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o)
const rows = [
  ['Cold start to usable Home (median, fresh userData)', 'coldMedianHomeMs', 'ms'],
  ['Warm start to usable Home (median, reused userData)', 'warmMedianHomeMs', 'ms'],
  ['Open large PR (Conversation shown)', 'flows.openPr.ms', 'ms'],
  ['Files tab, 4,000-line file: diff on screen', 'flows.filesTab.ms', 'ms'],
  ['Files tab: syntax colors applied', 'flows.filesTabHighlighted.ms', 'ms'],
  ['Files tab: longest main-thread block', 'flows.filesTabHighlighted.maxLongTask', 'ms'],
  ['Files tab: total long-task time', 'flows.filesTabHighlighted.longTaskMs', 'ms'],
  ['Switch to a small file (108 lines) from the big one', 'flows.switchSmall.ms', 'ms'],
  ['Switch back to the 4,000-line file', 'flows.switchBig.ms', 'ms'],
  ['Switch back: longest block', 'flows.switchBig.maxLongTask', 'ms'],
  ['5 switches between small files', 'flows.switchFive.ms', 'ms'],
  ['Scroll 4,000-line diff: frames over 50 ms', 'flows.scroll.over50', ''],
  ['Scroll: longest frame gap', 'flows.scroll.maxGapMs', 'ms'],
  ['Drag sidebar edge 120 px over big diff: blocked time', 'flows.sidebarDrag.longTaskMs', 'ms'],
  ['Drag: longest block', 'flows.sidebarDrag.maxLongTask', 'ms'],
  ['Analysis streaming over big diff: long tasks', 'flows.streaming.longTasks', ''],
  ['Analysis streaming: blocked time', 'flows.streaming.longTaskMs', 'ms'],
  ['Cmd+K typing: slowest keystroke (event duration)', 'flows.paletteTyping.maxEvent', 'ms'],
  ['Sidebar search typing: slowest keystroke', 'flows.sidebarSearchTyping.maxEvent', 'ms'],
  ['Sidebar Queue to Inbox', 'flows.sidebarInbox.ms', 'ms'],
  ['Renderer JS heap on Home', 'flows.homeHeap.usedMB', 'MB'],
  ['Renderer JS heap with big diff open', 'flows.filesHeap.usedMB', 'MB'],
  ['DOM nodes with big diff open', 'flows.filesHeap.dom', ''],
]
console.log('| Measure | Before | After | Change |')
console.log('|---|---:|---:|---:|')
for (const [label, path, unit] of rows) {
  const x = get(b, path)
  const y = get(a, path)
  if (x == null && y == null) continue
  const fmt = (v) => (v == null ? 'n/a' : v + (unit ? ' ' + unit : ''))
  const change = x && y != null ? Math.round(((y - x) / x) * 100) + '%' : ''
  console.log('| ' + label + ' | ' + fmt(x) + ' | ' + fmt(y) + ' | ' + change + ' |')
}
const idle = (r) => r.flows?.idle
for (const [name, r] of [['before', b], ['after', a]]) {
  const i = idle(r)
  if (!i) continue
  const cpu = Object.fromEntries(Object.keys(i.after).map((k) => [k, +(i.after[k].cpuSec - (i.before[k]?.cpuSec ?? 0)).toFixed(2)]))
  console.log('\nIdle ' + name + ' (' + i.seconds + ' s): CPU seconds ' + JSON.stringify(cpu) + '; RSS MB ' + JSON.stringify(Object.fromEntries(Object.entries(i.after).map(([k, v]) => [k, v.rssMB]))) + '; IPC calls ' + Object.values(i.ipc).reduce((n, e) => n + e.n, 0))
}

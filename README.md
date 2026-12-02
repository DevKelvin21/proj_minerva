# Evidence: performance pass (docs/perf-2026-12.md)

Measurements behind the performance pass PR. Mock data only (`MINERVA_MOCK=1 MINERVA_MOCK_AI=1`
plus `MINERVA_MOCK_LARGE_PR=1`), a fresh temp `MINERVA_USER_DATA_DIR` per launch, tray and updater
off. Apple Silicon Mac, macOS 27, Electron 43.

- **Before:** commit `62ae108` (main at 37eb250 plus the measurement switches only).
- **After:** the PR branch head. Built app = `out/` from `npm run build`; packaged = `npm run dist:mac:dir`.

![Results](results.png)

The packaged build after the change, Files tab on the 4,000-line file, colors loaded from the
on-demand grammar chunk inside the asar:

![Packaged app, big diff](packaged-after-big-diff.png)

## Files

- `results/perf-final-before.json`, `perf-final-after2.json`: built app, 3 flow runs each
  (`perf-final-after.json` = the same before the drawer-layout memo fix, plus 75 s idle numbers).
- `results/perf-pkg-before2.json`, `perf-pkg-after2.json`: packaged app, 3 flow runs each
  (`perf-pkg-before.json` / `perf-pkg-after.json` hold the 60 s idle numbers).
- `results/boot-marks.log`: startup with raw CDP, 5 launches per app.
- `profiles/*.cpuprofile`: open in Chrome DevTools > Performance (or `chrome://inspect`).
  `files-tab-before` is the Files tab click on the big file before the change;
  `sidebar-drag-after` shows the remaining cost is layout; `startup-before` shows the old
  startup gap was idle time.
- `harness/`: the scripts. Local paths in the JSON and profiles are replaced with `<local>`.

## Commands

Built app (from the repo root, after `npm run build`), the flow harness:

```bash
WT="$PWD" node harness/perf-harness.mjs after --runs 0 --flow-runs 3 --idle-sec 75
```

Packaged app:

```bash
WT="$PWD" node harness/perf-harness.mjs pkg --exe dist/mac-arm64/Minerva.app/Contents/MacOS/Minerva --runs 0 --flow-runs 3
```

Startup with raw CDP (one launch per run):

```bash
WT="$PWD" node harness/boot-marks.mjs
```

Tables: `node harness/report.mjs before.json after.json`.

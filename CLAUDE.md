# CLAUDE.md — proj_minerva

## What it is

Electron app for reviewing Pull Requests **didactically**: a GitKraken-style diff plus an
AI agent that explains the _impact_ (C4 diagrams, new-endpoint docs with local try-it
snippets, schema changes + ER diagram, cloud infra). English UI with a Spanish translation (i18n, see "UI text / i18n"). Multi-provider source control:
**GitHub** via the `gh` CLI, **Azure DevOps** via the `az` CLI (stack view and comment-review UI in progress, see
`docs/plan-azure-devops.md`). Every feature must help the reviewer **understand** the
PR, not just see changed lines.

## Architecture

Three separate processes (`electron-vite` 5): `src/main/` (Node: windows, SCM calls,
AI CLIs, secrets, caches), `src/preload/` (`contextBridge`, small typed API, no
`nodeIntegration`, built as **CJS**), `src/renderer/` (React 19, strict TS, Tailwind v4
CSS-first, Zustand).

**Source control.** Contract in `src/shared/scm.ts` (`RepoRef` union, `repoKey`/`prKey`/
`sameRepo`, `ScmErrorCode`). Providers implement `ScmProvider` (`main/scm/provider.ts`),
found via `main/scm/registry.ts` (`forRepo`, `enabled`, `allSettled` fan-out); IPC channels
are `scm:*`. Errors cross IPC as a `[SCM:CODE]` message prefix (`shared/scm-errors.ts`):
branch on the code, never on message text. Rule for every provider: the renderer gets
unified patches built in main.
- GitHub (`main/scm/github/`): Octokit. Auth is the `gh` CLI only: `gh auth token
  --hostname …` feeds Octokit, validated against `GET /user`, one retry on 401. The
  token lives only in main's memory, never persisted or logged. `githubAccount` in
  settings (`null` = follow gh) is passed as `--user`. Never run `gh auth switch/logout`
  (the CLI session is the user's). The gh spawn uses the raw env, NOT
  `buildSanitizedSpawnEnv` (that strips `GH_TOKEN`; it is for AI CLIs).
- Azure DevOps (`main/scm/azure/`): `az` only supplies the credential (the PAT of
  `az devops login`, read via az's own Python keyring); data goes by REST from Node.
  Scope = `scm.azure` orgs/projects in settings.json (default: `az devops configure`);
  every per-repo call refuses orgs that are not configured. Patches are built from blobs
  under an aggregate budget (`diff-files.ts`). `updatedAt` is derived (see the header of
  `azure-provider.ts`).
- Provider-neutral in `main/scm/`: `snapshot-store`, `seen-store`, `pr-watcher`,
  `scm-settings` (enabled flags), `retarget`, `merge` and `review` (the PR writes: validate,
  native confirm, re-check, write; merge and review pin the head commit the user reviewed),
  `stacks-service` (orphans via exact merged-by-source lookups), `dashboard-service`
  (`scm:getDashboard`: scope open PRs + the user's own, with `labels`/`reviewers`/`viewer`),
  `scope-cache` (ONE single-flight 60 s scope fetch shared by stacks and dashboard; the
  watcher's changes, retargets and settings drop it via `invalidateListCaches`), `activity-service`
  (inbox fed by every watcher listing: threads fetched only when GitHub's `updatedAt` moved,
  Azure round-robin; ids diffed in `activity.json`; own comments skipped via `PrComment.isViewer`;
  `docs/plan-notifications.md`). Composition root: `default-scm.ts`. `viewer` (author / required / optional reviewer + own vote) is
  matched by identity in main, never by display login in the renderer.
- **Title bar** (`components/layout/TitleBar.tsx`): OS-controls band, Home, then where you are
  (`TitleBarLocation`: owl, or in review repo/feature › #n only, "#n" opening the palette; the
  review header carries title + state), the Cmd/Ctrl+K `CommandPalette` (PRs
  from the dashboard cache, files of the PR under review, commands; filter in
  `lib/command-palette.ts`), `AiStatusChip` (model + that PR's analysis state), `AccountsMenu`
  (signed-in providers; ones needing the user stay inline as chips) and Settings. No sidebar
  toggle: the sidebar owns it. The PR search field lives in the Sidebar.
- **Sidebar** (`layout/Sidebar.tsx`): two views, Queue | Inbox (`SidebarView`). ONE show/hide
  toggle (`SidebarToggle`, `data-testid="sidebar-toggle"`, `aria-expanded`) at its bottom-left,
  same spot in both states: the expanded footer's Collapse, the 56 px rail's Expand.
  `xl`/`lg` dock the column (draggable) and fold it to the rail (`sidebarCollapsed`, persisted);
  `md`/`sm` always show the rail (`sidebarFootprint` = 56) and open the list as a drawer over
  it (`sidebarOpen`; Esc/scrim close; the covered rail is `inert` and drops the test id).
  Cmd/Ctrl+B, the palette's `cmd:prList` and the toggle all call `toggleSidebarPanel`. While a
  PR is under review the docked column sits as its rail (`sidebarFolded`); unfolding it there
  lasts the session (`reviewSidebarExpanded`), so e2e opening a 2nd PR uses `openPrFromList`.
- **Review layout** (`components/review/`, CodeRabbit-style): `ReviewPane` = a one-line
  `ReviewHeader` (state, title, "N files · stack chip" → stack map + "Change target
  branch…" panel, approvals, ONE `SubmitReviewMenu`), then `ReviewNavigator` (Layers | Files;
  Layers = Overview, analysis section views, Conversation, the walkthrough layers + verdicts),
  `ReviewCenter` (ONE `reviewView`: overview | conversation | layer | file | a section) and
  `ContextPanel` (Activity / This layer | Ask AI; hideable, resizable; on the diagram views
  its Selected card shows the picked part, its state pill and "Open layer n"). The Overview's
  review points card and "N to check · N notes" stat read `reviewPointsOf`; a point's layer
  number is `flatLayers[n - 1]`. On `md`/`sm` the
  navigator and the context panel are drawers (`reviewColumnsAreDrawers`). The PR's threads,
  files (`useReviewData`) and ONE analysis (`useReviewAnalysis`) are fetched once per PR and
  shared by context. J/K (layers) and 1/2/3 (verdicts) live in `use-review-keys.ts`.
- **Home dashboard** (`renderer/src/components/home/`): the app opens on `mainView: 'home'`
  (overview → repo page with viewer filters, Open / Closed / All and the full-width
  `StackBoard` → feature page); Open is the dashboard (open PRs only), Closed / All list that
  repo through `usePullRequests` / `scm:listPullRequests` (GitHub `repo:` qualifier);
  selecting a PR switches to `'review'`. The review subtree stays MOUNTED but `hidden` +
  `inert` on home (drafts survive), so global key listeners in it must check
  `mainView === 'review'`. Feature groups = a label/tag shared by open PRs in ≥ 2 repos of
  the same provider + owner/org (key `provider:owner:tag`); custom names and hidden groups
  live in localStorage (prototype-less maps).
- **Merge options** (`pr-detail/MergePanel.tsx` + `hooks/use-merge-control.ts`, under the
  review form in the header's "Submit review" popover) fed by `scm:getMergeOptions` (allowed
  strategies, blocker, auto-merge offer/state; the Overview's "Before merge" card reads the
  same options). Writes go
  through `scm:merge` / `scm:setAutoMerge`; refusals are `MERGE_CONFLICT`, `CHECKS_FAILING`,
  `MERGE_BLOCKED`, `FORBIDDEN`, or `CONFLICT` when the PR moved. GitHub auto-merge needs
  "Allow auto-merge" AND something pending (GitHub refuses it on a clean PR).
- **Review form** (`pr-detail/ReviewPanel.tsx`, top of the "Submit review" popover): T3 Code-style verdict
  + summary + Submit review, through `scm:submitReview` (`main/scm/review.ts`). Verdicts per
  provider in `REVIEW_VERDICTS` (GitHub: comment / approve / request changes; Azure adds approve
  with suggestions and reject; -5 reads "Wait for author"). A vote gets the native confirm, a
  plain comment does not. GitHub refuses votes on your own PR (`viewer.isAuthor`, so PR detail
  carries `viewer` too) and needs a body for comment / request changes. Azure: vote = `PUT
  …/reviewers/{me}`, summary = a PR thread (`summaryFailed` if only the vote landed). The
  trigger shows your own vote (`data-vote`). The header gives way by its own width: the meta
  line < 700, the approvals text < 760, the action's label < 520 (merge.spec.ts sweeps en + es).
- **Notification sound + menu bar** (`notifications` in settings.json: `level`, `badge`, `sound`,
  `menuBar`; a file without the last two keeps its level/badge, missing = on): the sound rides the
  OS notification (`silent`, macOS `sound: 'Glass'`, `notificationSound` in `activity-notifier.ts`),
  never in-app. macOS-only `Tray` in `main/tray/` (pure `tray-menu.ts` + `tray-service.ts`): unread
  count, newest 5 unread, Mark all read, sound checkbox; rebuilt on every inbox/settings/language
  change, `notificationsChanged` push keeps Settings in sync. Every click into the app goes through
  `windows/main-window-opener.ts` (creates the window when none is open; preload holds the
  `openActivity` until React subscribes). `MINERVA_TRAY=off` (set by `e2e/fixtures.ts`) = no tray.
  Template icon: `trayIconSvg` → `node scripts/build-app-icons.mjs --tray` writes `build/tray.svg`
  (staleness test) + `resources/tray/minervaTemplate*.png` (shipped by mac `extraResources`).
- `MINERVA_MOCK=1` = mock SCM: GitHub universe "shopwave" + Azure org "contoso" (the real
  `AzureScmProvider` over the in-memory `azure/fixtures/fake-server.ts`; writes stay in
  memory). It does not affect AI. NEVER test write paths against a real org.

**AI** runs through the user's own CLI sessions, no Minerva API keys: OpenCode (default;
`opencode serve` + `@opencode-ai/sdk`, exact-pinned to the CLI), Claude Code (Agent SDK),
Codex (`codex app-server`). Each analysis downloads a **snapshot of the repo at the PR
commit** and the model explores it with **read-only tools**. Jails: OpenCode
`OPENCODE_CONFIG_CONTENT` deny-by-default; Claude `tools: [Read,Grep,Glob]` +
`permissionMode: 'dontAsk'` + `settingSources: []`; Codex `sandbox: 'read-only'`.
- Provider/model precedence: settings.json > env `MINERVA_AI_PROVIDER`/`MINERVA_AI_MODEL`
  > default `opencode/big-pickle`. Model catalogs are dynamic (asked from each CLI,
  `main/ai/providers/*-model-catalog.ts`); `src/shared/ai-providers.ts` is only a fallback.
- Streaming: SSE in main + tagged section protocol (`@@@SECTION kind=…`,
  `@@@HTML…@@@END_HTML`, `@@@SNIPPET…`) parsed by `StreamSectionParser`, pushed
  via `onAnalysisProgress`. Do not return to monolithic JSON. 20-entry LRU analysis
  cache in main; prompts in `src/main/ai/prompts/`.
- **Diagrams are AI-written HTML + inline SVG** (`DidacticDiagram { format, source }`), drawn by
  `HtmlDiagram.tsx` in a srcdoc iframe: `sandbox="allow-same-origin"` WITHOUT `allow-scripts`
  (never add it: the source is model output after reading a hostile PR), its own no-network CSP
  and `sanitizeDiagramHtml` (`lib/diagram-document.ts`). The model writes with the diagram kit
  (`shared/diagram-kit.ts`: classes + theme variables, injected into every frame; the prompt
  test fails if it names a class the kit lacks). Never hard-code colors in the kit or the
  fixtures (`main/ai/fixtures-diagrams.ts`). Mermaid stays ONLY for analyses persisted before
  the switch (`main/ai/legacy-diagrams.ts` upgrades them on load; `MermaidDiagram`, lazy,
  `securityLevel: 'strict'`); the prompt never asks for it.
- **Change states / views / parts**: diagram parts carry `is-new|is-changed|is-same|is-removed`
  (the kit draws translated tags), `data-when="before|after"` and `data-part` / `data-layer`.
  `HtmlDiagram`'s `view` flips `data-view` on the frame root and `onSelectNode` listens on the
  same-origin `contentDocument` (validated in `lib/diagram-interaction.ts`): both without
  `allow-scripts`. The review's section views (`review/SectionView.tsx` `DiagramStage`) put
  `DiagramViewSwitch` in the stage header and send picks to `selectDiagramNode` (store,
  `data-layer` → `LayerRef`; cleared when the center changes view); the detached window uses
  `DiagramChangeViews` (switch + "Selected:" line). With parts the zoom/pan frame keeps its
  pointer events: `DiagramZoomPan` pans from the frame's document past 4 px and swallows that
  click (e2e drags: gotcha 15).
- **Review points**: `@@@POINT kind=check|note layer=<n> at="path:line"` + one sentence →
  `summary.points` (validated in `shared/review-points.ts`); read them with `reviewPointsOf`,
  which falls back to an older summary's "What to review" bullets.
- **Guided walkthrough** (CodeRabbit "Change Stack" style): the mandatory `walkthrough`
  section (2nd, after `summary`) groups the PR into cohorts of ordered layers via
  `@@@LAYER cohort="…" title="…" files="path:12-40,55;other.ts"` markers; the markdown and an
  optional `@@@HTML` after a marker belong to that layer. Ranges are NEW-file lines
  (OLD-file for deleted files); `section-mapper.ts` drops layers without title/files. The
  review navigator's Layers mode lists them (`LayerList`) and a layer is a center view
  (`LayerView`: `LayerContextBar`, the diff cut to the layer's lines by `layerHunks` unless
  "Show the whole file", the verdict bar), from the review's one analysis (no extra LLM call);
  unknown paths are listed as a warning, uncovered files under "Not covered by any layer".
- Detached didactic window: `#didactic/…` hash carrying the full `RepoRef` as validated
  base64url JSON (`shared/didactic-route.ts`); `main.tsx` reacts to `hashchange`.

### Security boundary (critical)

- Every secret (SCM tokens) lives only in `main`; AI CLI sessions stay in their own
  stores (`~/.claude`, `~/.codex`, `~/.local/share/opencode`).
- The **PR snapshot is hostile code**: never execute it. Only the jailed provider tools
  read it (no write/bash/network; symlinks filtered on extract).
- The preload exposes concrete functions (`window.minerva.*`), never raw `ipcRenderer`;
  one concrete method per push event.
- Main validates each channel's payload (`src/main/ipc/validators.ts`).
- Explicit CSP in `src/renderer/index.html`; `data:` is needed for (legacy) Mermaid C4 sprites,
  `https:` for avatars/comment images.
- PR content (titles, diffs, comments) is **untrusted**: prompt injection when building
  prompts, no raw HTML when rendering (react-markdown).

## Layout

```
src/main/    index.ts, scm/ (provider.ts, registry.ts, github/, azure/,
             snapshot-store, seen-store, pr-watcher; github/ = Octokit + gh bridge), ai/ (prompts/,
             providers/, stream-parser, analysis-cache), ipc/ (handlers, validators),
             settings/, updater/, windows/
src/preload/ index.ts → window.minerva.*
src/shared/  ipc.ts (single contract), types.ts, scm.ts (+ scm-guards, scm-errors),
             ai-providers.ts, didactic-route.ts
src/renderer/src/  components/ hooks/ stores/ lib/
e2e/ Playwright suite · scripts/ screenshot + debug helpers · docs/ (archive/ = original
author's Spanish logs, not maintained)
```

## Conventions

- Strict TypeScript, no `any` without justification; IPC types in `src/shared/`.
- Components `PascalCase.tsx`; main/shared modules `kebab-case.ts`; small UI components,
  data logic in hooks/main.
- Reset per-entity state by **remounting with `key`** (lint forbids setState-in-effect).
- **Responsive**: the app is used tiled. Rules in `renderer/src/lib/layout.ts`;
  `useLayoutTier()` (window) for structure, `useElementWidth()` for intra-panel layout.
  New panels: `min-w-0` on flex containers, no fixed `shrink-0` widths without a clamp.
- **Icons**: one meaning → one Lucide glyph in `renderer/src/components/ui/icons.ts`, rendered
  by `<Icon icon={icons.retry} size="xs|sm|md|lg" />` (12/14/16/20 px, `sm` default; one
  1.25 px absolute stroke; `currentColor`). Importing `lucide-react` elsewhere is a lint
  error; loading always goes through `Spinner`. Provider logos: `ScmProviderIcon` /
  `AiProviderIcon` over path data copied into `ui/provider-marks.ts` (never import
  `@iconify-json/logos` statically, gotcha 7). Color: muted next to text, accent only for
  on/selected and unread/new marks, status colors only for status (red = a problem, never "unread").
- Network/AI errors: visible loading and error state, never a silent throw. Show IPC errors
  with `errorText()` (`renderer/src/lib/error-text.ts`: drops Electron's wrapper and `[SCM:CODE]`).

### Themes (Settings → Appearance)

- Ported from T3 Code (MIT, `THIRD_PARTY_NOTICES.md`): T3 Code's color roles and built-in
  palettes plus a Minerva palette (the default). Pure engine in `src/shared/theme/`
  (strict color parser `color.ts`, `themes.ts`, `appearance.ts` = settings shape/validation/
  resolution, `library.ts`, VS Code import). Saved in settings.json `appearance` via
  `settings:getAppearance`/`setAppearance` + `appearanceChanged` push (like language); main
  syncs `nativeTheme.themeSource` and window backgrounds (`main/theme/appearance-service.ts`).
- **Never hard-code a color in the renderer.** Use the Tailwind tokens (`bg-bg`, `bg-panel`,
  `text-text`, `text-muted`, `border-border`, `bg-code-bg`, `text-accent`, `text-accent-fg`
  on accent fills, `text-success|danger|warning|merged|info`, `bg-diff-add|del`); they point
  at `--theme-*` vars set on `<html>` (`styles.css`). Light/dark-only CSS keys off
  `:root[data-appearance]`. Shiki tokens carry both colors (`tokenClass`/`tokenStyle`).
  HTML diagrams rebuild their frame with `themeCssVariables` (the kit maps them to `--text`,
  `--accent`, …); legacy Mermaid re-renders with `theme/mermaid-theme.ts`.
- **Brand mark** (the merge owl): one definition in `src/shared/brand-mark.ts` feeds
  `ui/BrandMark.tsx` (title bar, `currentColor`) and the app icons. After changing it run
  `node scripts/build-app-icons.mjs` (macOS: writes `build/icon.svg|icns|ico|png`, wired in
  `electron-builder.yml`); `main/brand-mark.test.ts` fails while `build/icon.svg` is stale.
- Every theme color is untrusted: it must pass `toCanonicalThemeColor` (renderer) /
  `isCanonicalThemeColor` (main validator) before it becomes a CSS value.
- No flash on boot: `public/theme-boot.js` (classic same-origin script, no CSP change)
  re-applies the localStorage boot cache; settings.json stays the source of truth.
  `styles.css` defaults must equal the Minerva theme (unit test).
- Open VSX: network + .vsix parsing in main only (`main/theme/open-vsx.ts`: open-vsx.org and
  its CDN, byte caps, sha256, in-memory zip checks). `MINERVA_MOCK_OPEN_VSX=1` (set by the
  e2e fixture) serves an in-memory registry; e2e never hits the network.

### UI text / i18n

- English is the default; Spanish is the translation. The language lives in settings.json
  (`language`, absent = `en`), set via `settings:setLanguage`; main pushes `languageChanged`
  to every window (main + detached didactic) and each window boots with `settings:getLanguage`.
- **Renderer**: every user-visible string goes through `t()` (`react-i18next`), including
  `title`/`aria-label`/`placeholder` and error/empty states. Add the key to
  `renderer/src/i18n/locales/en.ts` (source of truth, nested by area) AND `es.ts` (typed
  `MessageShape<typeof en>`: a missing key is a typecheck error; `locales.test.ts` checks it
  at runtime too). Plurals `key_one`/`key_other` + `{ count }`, `{{name}}` interpolation,
  `<Trans>` for inline markup; never concatenate translated fragments. Dates/lists via `Intl`
  with `useLocale().locale`. Lint `i18next/no-literal-string` flags literal JSX text.
  Spanish is neutral Latin American "tú" (no voseo).
- **Main**: text the user sees (native dialogs, error messages, window titles, activity
  labels) goes through `mt(key, vars)` from `main/i18n` (`locales/en.ts` + `es.ts`, same
  typing). Error codes (`[SCM:CODE]`) never change; dev log lines stay untranslated.
- **AI**: `buildAnalyzeSystemPrompt(language)` (English instructions) asks for output in the
  UI language captured at analysis start; `DidacticAnalysis.language` records it and the
  Overview (and the detached window) offers to regenerate when it differs. Mock AI: `fixtures.ts` (en) and
  `fixtures.es.ts` (es).

## Hard gotchas

1. Preload must stay **CJS** (`sandbox: true` rejects ESM); set in `electron.vite.config.ts`.
2. In main use `import.meta.dirname`, never `__dirname` (`vite:esm-shim` corrupts the bundle).
3. No **backticks** as delimiters in long main strings (same plugin regex); concatenate quotes.
4. Electron binary missing after install: `node node_modules/electron/install.js`.
5. Kill the app with `pkill -f "[e]lectron"` alone in its own command (in a compound command it can kill your shell, exit 144).
6. HTML diagram frames are measured from the parent (`contentDocument`, same origin): a hidden
   tab measures 0, so `HtmlDiagram` re-measures on width changes. In e2e, reach inside with
   `htmlDiagrams(scope).first().contentFrame()` (`e2e/fixtures.ts`).
7. (Legacy Mermaid) icon packs load via dynamic `import()` in `MermaidDiagram.tsx` (static import of `@iconify-json/logos` adds ~7 MB); packs are local because CSP is `connect-src 'self'`.
8. The mock snapshot is cached on disk by `headSha`: after editing `fixtures-snapshot.ts`, delete the `userData/snapshots/` entry and restart the app.
9. **E2E: never `_electron.launch`** (`close()` hangs, playwright#39248). `e2e/fixtures.ts` spawns Electron with `--remote-debugging-port=0` and uses `connectOverCDP`.
10. Measure nodes with the callback ref of `useElementWidth`, not `useRef` + `useEffect([])` (early returns leave the ref null).
11. A `detached: true` child outlives its parent: register its pid in the same tick as `spawn` and make async work before it cancelable (`opencode-runtime.ts`), or quitting during startup leaks a ~300 MB `opencode serve`. Every launch starts one, even with `MINERVA_MOCK_AI=1`; `e2e/opencode-sweep.ts` reaps test orphans only (never the user's opencode) and logs if it finds any. After fixing main, rebuild `dist/` (`npm run build` does not).
12. Electron-hosted terminals (VS Code, T3 Code) export `ELECTRON_RUN_AS_NODE=1`, which makes Electron run as plain Node and die on `import … from 'electron'`: `unset` it before `npm run dev` (the e2e fixture strips it).
13. Resize windows in tests with `setViewport` in `e2e/fixtures.ts` (CDP `Emulation.setDeviceMetricsOverride`), not `page.setViewportSize()`.
14. The main window is frameless (`main/windows/title-bar.ts`): `TitleBar.tsx` is `app-drag`, and the OS controls' band comes from `env(titlebar-area-*)` (macOS traffic lights, Windows/Linux overlay recolored with the theme). Anything clickable or a popover opened from the bar needs `no-drag` (`button`/`a`/`input` get it from `styles.css`; containers take `data-no-drag`), or clicks move the window instead.
15. E2E: `page.mouse.move` with a button held over a diagram frame hangs until the test times out (Playwright looks for a native drag by running a script in every frame; the script-less frame never answers). Drag with raw CDP `Input.dispatchMouseEvent` (`cdpDrag` in `diagram-states.spec.ts`); plain clicks and `press` are fine.

## Commands

- `npm run dev` (hot reload; main changes restart) · add `-- -- --remote-debugging-port=9222` for CDP.
- `npm run build | typecheck | lint | test`; `npm run verify` = typecheck + lint + test (the CI `checks` gate).
- `npm run test:e2e` — build + Playwright (built app, mocks, isolated userData per test).
- `MINERVA_MOCK=1` mock PRs + real AI · `MINERVA_MOCK=1 MINERVA_MOCK_AI=1` fully deterministic.
- `MINERVA_MOCK_OPEN_VSX=1` in-memory Open VSX registry for theme search/install.
- `MINERVA_MOCK_GH_AUTH` / `MINERVA_MOCK_AZURE_AUTH` = `signed_in|unauthenticated|cli_unavailable`
  (mock only): force a provider's auth state. The `gh` probe is real even in mock mode, so e2e
  that assert GitHub's header/sign-in state must set `MINERVA_MOCK_GH_AUTH` (`provider-aware.spec.ts`).
- `MINERVA_MOCK_INCOMING_COMMENT_MS=<ms>` / `MINERVA_MOCK_INCOMING_REVIEW_MS=<ms>` (mock only): a
  reviewer opens a line thread on / requests changes on api#482 that long after startup, to exercise
  the activity inbox. Pair with a short `MINERVA_WATCH_INTERVAL_MS`.
- `MINERVA_MOCK_LARGE_PR=1` (mock only): adds shopwave/web#250, 81 files with one 4,000-line file, for
  performance work; off by default so the e2e universe stays the same. `MINERVA_PERF_IPC=1` logs each
  IPC call's channel and duration from main. Method and numbers: `docs/perf-2026-12.md` (measure startup
  with raw CDP: Playwright's attach is slower on big pages and skews "time to Home").
- `MINERVA_MOCK_UPDATER=1|notify|error` scripted updater UI · `MINERVA_UPDATER=off` kill switch (e2e default).
- Packaging: `npm run dist:mac:dir` / `dist:mac`, `dist:dir` / `dist` (Linux).

**Updater:** two engines by capability (`src/main/updater/capability.ts`). `auto` (Windows,
writable AppImage) = `electron-updater` on the fork's GitHub releases (`RELEASE_OWNER` in
`src/main/updater/config.ts` must match `publish` in `electron-builder.yml`). `notify` (macOS,
unsigned; Linux without a writable AppImage) never loads `electron-updater`: it compares
`app.getVersion()` against the GitHub releases REST API (`release-feed.ts`, via `net.fetch`)
because electron-updater demands `latest-<platform>.yml` even to compare versions, and on a
repo with **zero releases** GitHub's `releases.atom` silently lists tags instead (the fork's
inherited `v0.2.1` ⇒ a raw 404 dump in Settings, v0.8.1). Every error crosses IPC through
`updaterErrorMessage` (`error-message.ts`): one translated/first line, never headers or a
stack. Unpackaged ⇒ disabled; release notes are never rendered; the release URL is built in
main from a semver-validated version. The fork needs at least one published release (push a
`v<package.json version>` tag; `release.yml` refuses to publish a draft missing any of the
three manifests).

## Verification (before calling anything done)

1. `npm run verify` green.
2. `npm run test:e2e` green. Wait for unambiguous signals, assert **content** (not just
   URLs/rects; `toBeVisible` needs a real box), and for layout changes exercise tiled sizes
   with `setViewport` (`responsive.spec.ts`). `packaged.spec.ts` auto-skips without a
   packaged binary: run `dist:mac:dir` (or `dist:dir`) first, never trust a stale one.
3. **Look at a screenshot.** Playwright PNGs land in `test-results/` (wiped each run). For
   the dev app: `scripts/screenshot-app.sh /tmp/shot.png [title-or-url-regex]`, then read it.
4. PR screenshots are embedded, not described: orphan `evidence-<slug>` branch with PNGs
   and a README (command + commit), linked via raw.githubusercontent.com, deleted on close.

### Dev app on macOS

```bash
MINERVA_MOCK=1 MINERVA_MOCK_AI=1 \
  npm run dev -- -- --remote-debugging-port=9222 > /tmp/minerva-dev.log 2>&1 &
curl -s http://127.0.0.1:9222/json/list   # wait ~10–15 s for a "page" target
scripts/screenshot-app.sh /tmp/shot.png   # "didactic" as 2nd arg = detached window
pkill -f "[e]lectron"                     # own command (gotcha 5)
```

`screenshot-app.sh` captures over CDP (`scripts/screenshot-cdp.mjs`, `MINERVA_CDP_PORT`);
on Linux + Hyprland it uses native capture unless `MINERVA_SCREENSHOT=cdp`.
**Linux/CI:** without a display run `npm run build && xvfb-run -a -s "-screen 0
1600x1000x24" npx playwright test`. `opencode-sweep.ts` supports Linux (`/proc`) and macOS (`ps`).

## Working with agents

Verify every delegated change yourself: typecheck, lint, unit tests, e2e, and look at the
screenshots. An agent saying "done" is not verification. Record new hard gotchas here.

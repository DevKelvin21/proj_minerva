/**
 * Modelos de dominio compartidos entre `main` y `renderer`.
 * Solo tipos (interfaces / type aliases) — sin clases, sin lógica.
 */
import type { AnalysisActivityItem, DraftDidacticSection } from './events'
import type { AiProviderCatalogEntry, AiProviderId } from './ai-providers'
import type { AppLocale } from './locale'
import type { ReviewPoint } from './review-points'
import type {
  FileContentSide,
  PrStack,
  RepoRef,
  ReviewerVote,
  ReviewVerdict,
  ScmErrorCode,
  ScmProviderId,
  ScmProviderSettings,
  ThreadStatus,
} from './scm'

export type { RepoRef } from './scm'

export interface UserRef {
  login: string
  displayName?: string
  avatarUrl?: string
}

export type PullRequestState = 'open' | 'closed' | 'merged'

/**
 * Overall review state of a PR. `rejected` is Azure DevOps only (a -10 vote);
 * on Azure `changes_requested` means "waiting for author" (a -5 vote).
 */
export type ReviewDecision =
  'approved' | 'changes_requested' | 'rejected' | 'review_required' | null

export type CiStatus = 'success' | 'failure' | 'pending' | null

/** A PR label (GitHub) or tag (Azure DevOps). `color` is 6-hex without `#`, when known. */
export interface PrLabel {
  name: string
  color?: string
}

/**
 * How the signed-in user relates to a PR as a reviewer:
 * - `required`: Azure DevOps required reviewer; GitHub: review requested from
 *   the user directly, or the user has a standing review (GitHub has no
 *   optional reviewers).
 * - `optional`: Azure DevOps optional reviewer.
 * - `null`: not a reviewer.
 */
export type ViewerReviewRole = 'required' | 'optional' | null

/** The signed-in user's relation to a PR, computed in main by the provider that knows the identity. */
export interface PrViewerRelation {
  isAuthor: boolean
  reviewer: ViewerReviewRole
  /**
   * The user's own standing vote when `reviewer` is set (`none` = not voted
   * yet, or GitHub re-requested the review). Matched by identity in main, so
   * the renderer never has to guess it from a display login.
   */
  vote?: ReviewerVote
}

/**
 * State filter for `scm:listPullRequests`. `'open'` is the default; `'closed'`
 * includes both closed and merged PRs (the UI tells them apart with a badge);
 * `'all'` does not filter by state.
 */
export type PrStateFilter = 'open' | 'closed' | 'all'

/**
 * "Seen" state of a PR for the sidebar, computed by `main/scm/seen-store.ts`
 * against the snapshot sealed the last time the user opened the PR:
 * `isNew` (never sealed), `hasUpdates` (`updatedAt` moved forward) and
 * `hasNewComments` (`commentCount` went up).
 */
export interface PrUnread {
  isNew: boolean
  hasUpdates: boolean
  hasNewComments: boolean
}

export interface PullRequestSummary {
  /** Provider-opaque PR id. Use `prKey(repo, number)` for cross-provider identity. */
  id: string
  number: number
  title: string
  author: UserRef
  repo: RepoRef
  state: PullRequestState
  isDraft: boolean
  createdAt: string
  updatedAt: string
  headRef: string
  baseRef: string
  /**
   * SHA of the head commit. Used to detect a stale analysis
   * (`DidacticAnalysis.headSha` vs. this current value). `''` if the provider
   * did not report it.
   */
  headSha: string
  /** Link to the PR on the provider's website. */
  webUrl: string
  /** `null` = the provider didn't report it (the UI hides it). */
  commentCount: number | null
  reviewDecision: ReviewDecision
  ciStatus: CiStatus
  additions: number | null
  deletions: number | null
  changedFiles: number | null
  /** Labels (GitHub) / tags (Azure DevOps). Absent = the list call did not report them. */
  labels?: PrLabel[]
  /** Reviewers with vote and required flag. Absent = the list call did not report them. */
  reviewers?: PrReviewer[]
  /** The signed-in user's relation to the PR. Absent = unknown (identity not resolved). */
  viewer?: PrViewerRelation
  /**
   * Optional on purpose: only the IPC handler (`scm:listPullRequests`)
   * decorates it against `seen-store.ts`; providers stay unaware of read state.
   */
  unread?: PrUnread
}

export interface PrReviewer {
  user: UserRef
  vote: ReviewerVote
  isRequired: boolean
}

export interface PrWorkItem {
  id: string
  title: string
  url: string
  type?: string
  state?: string
}

/**
 * Whether the PR can merge cleanly, as the provider reports it. Only set by
 * providers that compute it (Azure DevOps `mergeStatus`); absent = unknown.
 */
export type PrMergeStatus = 'clean' | 'conflicts' | 'checking' | 'blocked' | 'failed'

/** One merge requirement (Azure DevOps branch policy or PR status), provider-neutral. */
export interface PrCheck {
  /** Display name (`Build`, `Minimum number of reviewers`, `ci/build`). */
  name: string
  status: 'success' | 'failure' | 'pending' | 'not_applicable'
  /** Blocking = required to complete the PR; otherwise optional. */
  isBlocking: boolean
  /** `policy`: a branch policy evaluation; `status`: a status posted on the PR. */
  kind: 'policy' | 'status'
}

/**
 * How a PR's commits land on its target branch, provider-neutral.
 * - GitHub: `merge` (merge commit), `squash`, `rebase` (rebase and merge).
 * - Azure DevOps: `merge` (`noFastForward`), `squash`, `rebase` (rebase and
 *   fast-forward), `rebase_merge` (semi-linear, `rebaseMerge`).
 */
export type MergeStrategy = 'merge' | 'squash' | 'rebase' | 'rebase_merge'

/** Auto-complete (Azure DevOps) / auto-merge (GitHub) currently set on an open PR. */
export interface AutoMergeState {
  setBy: UserRef
  /** `null` when the provider did not say. */
  strategy: MergeStrategy | null
  /** Azure DevOps completion options; absent on GitHub (the repository decides). */
  deleteSourceBranch?: boolean
  transitionWorkItems?: boolean
}

/**
 * What stops "merge now", worst first:
 * - `not_open`, `draft`: nothing to merge yet;
 * - `no_permission`: the user can't write to the target branch;
 * - `conflicts`: the branches conflict;
 * - `checks_failing` / `checks_pending`: a REQUIRED check or build policy;
 * - `approvals_missing`: required reviewers or other branch policies;
 * - `behind`: GitHub's "branch must be up to date";
 * - `checking`: the provider is still computing mergeability;
 * - `blocked`: blocked for a reason the provider did not detail.
 */
export type MergeBlocker =
  | 'not_open'
  | 'draft'
  | 'no_permission'
  | 'conflicts'
  | 'checks_failing'
  | 'checks_pending'
  | 'approvals_missing'
  | 'behind'
  | 'checking'
  | 'blocked'

/** Why auto-complete / auto-merge can't be turned on for this PR. */
export type AutoMergeUnavailableReason =
  /** GitHub: "Allow auto-merge" is off in the repository settings. */
  | 'repo_disabled'
  /** GitHub: nothing is pending, so GitHub refuses it (merge now instead). */
  | 'nothing_to_wait_for'
  | 'no_permission'
  | 'not_open'

/**
 * Response of `scm:getMergeOptions`: what the Merge control may offer for
 * one PR, read fresh from the provider.
 */
export interface MergeOptions {
  /** The head commit these options describe; sent back as `expectedHeadSha`. */
  headSha: string
  /** Every strategy the provider knows, in its usual order; `allowed: false` = repository settings or a branch policy forbid it. */
  strategies: { strategy: MergeStrategy; allowed: boolean }[]
  /** What stops a merge now; `null` = it can merge. */
  blocker: MergeBlocker | null
  /** Optional checks still running or failing (they don't block). */
  checksWarning: 'pending' | 'failing' | null
  /**
   * Deleting the source branch after the merge:
   * - `option`: the user chooses;
   * - `repo`: the repository deletes merged branches by itself (GitHub setting);
   * - `none`: not possible here (a fork's branch).
   */
  deleteSourceBranch: 'option' | 'repo' | 'none'
  /** Whether the delete option also applies to auto-complete (Azure: yes; GitHub: no). */
  deleteBranchWithAutoMerge: boolean
  /** Linked work items "complete work items" would close; `null` = the provider has no such option (GitHub). */
  workItems: number | null
  autoMerge: { available: true } | { available: false; reason: AutoMergeUnavailableReason }
  /** Auto-complete / auto-merge set right now. */
  current: AutoMergeState | null
}

export interface PullRequestDetail extends PullRequestSummary {
  bodyMarkdown: string
  labels: PrLabel[]
  reviewers: PrReviewer[]
  commits: number
  workItems?: PrWorkItem[]
  /** See `PrMergeStatus`. */
  mergeStatus?: PrMergeStatus
  /**
   * Auto-complete (Azure DevOps) / auto-merge (GitHub) turned on for this open
   * PR: it merges on its own once what it waits for passes.
   */
  autoComplete?: AutoMergeState
  /** Branch policies / statuses (Azure DevOps). Absent = the provider does not list them. */
  checks?: PrCheck[]
  /**
   * True when the provider capped the file list (e.g. 300 files): the Files tab
   * and the AI prompt must say that some files are not shown. `changedFiles`
   * stays the TRUE total when the provider knows it.
   */
  filesTruncated?: boolean
}

export type RetargetResult =
  { outcome: 'retargeted'; pr: PullRequestSummary } | { outcome: 'cancelled' }

export type DiffFileStatus = 'added' | 'modified' | 'removed' | 'renamed'

export interface DiffFile {
  path: string
  previousPath?: string
  status: DiffFileStatus
  additions: number
  deletions: number
  /** Unified diff hunks for this file; absent for binaries. Always built in main. */
  patch?: string
  isBinary: boolean
  /**
   * Why a text file has no `patch` even though it changed:
   * - `too_large`: one side is over the per-file cap, or its line diff timed out.
   * - `diff_budget`: the PR as a whole went over the per-PR diff budget
   *   (files, bytes or diff time), so later files were listed without a patch.
   * - `unavailable`: building this one file's patch failed (a blob the server
   *   would not serve, an odd entry); the rest of the PR still shows.
   * Absent when there is a patch, for binaries, and for providers that send
   * their own patch (GitHub).
   */
  patchOmitted?: 'too_large' | 'diff_budget' | 'unavailable'
}

export interface PrComment {
  id: string
  author: UserRef
  bodyMarkdown: string
  createdAt: string
  isMinimized: boolean
  /**
   * Permanent URL of the comment on the provider's website, so it can be
   * copied and referenced outside the app. Optional: without it the UI just
   * doesn't offer the copy button.
   */
  htmlUrl?: string
  /**
   * Written by the signed-in user, matched by identity in main (GitHub
   * `viewerDidAuthor`, Azure identity id). Absent = someone else, or unknown.
   */
  isViewer?: boolean
}

export interface CommentThread {
  id: string
  status: ThreadStatus
  /** Derived: `!isThreadOpen(status)`. Kept for the many call sites that only care about open/closed. */
  isResolved: boolean
  isLineThread: boolean
  path?: string
  line?: number
  /** Last line of a multi-line thread, when the provider reports a range. */
  lineEnd?: number
  side?: 'LEFT' | 'RIGHT'
  /** The thread's anchor no longer matches the latest iteration of the PR. */
  isOutdated?: boolean
  /** Where a RIGHT-side line thread was written (absent when the provider doesn't say). */
  origin?: ThreadOrigin
  comments: PrComment[]
}

/**
 * The code a line thread was written on: the PR head commit at that time and
 * the line(s) on it. `line`/`lineEnd` on the thread are where it sits now.
 */
export interface ThreadOrigin {
  /** Full commit SHA (40 hex): readable through `FileContentRequest.commit`. */
  commit: string
  /** Path at `commit` when it differs from the thread's `path` (renamed since). */
  path?: string
  line: number
  lineEnd?: number
  /** Azure DevOps: the iteration (push) it was written on and the latest one. GitHub has none. */
  push?: { index: number; total: number }
}

/** Request of `scm:postComment`. */
export interface PostCommentRequest {
  repo: RepoRef
  number: number
  bodyMarkdown: string
  threadId?: string
  path?: string
  line?: number
  /** Diff side of `line`; only applies to new line threads. */
  side?: 'LEFT' | 'RIGHT'
}

/** Request of `scm:setThreadStatus`. `status` must be in `SETTABLE_THREAD_STATUSES[repo.provider]`. */
export interface SetThreadStatusRequest {
  repo: RepoRef
  number: number
  threadId: string
  status: ThreadStatus
}

/**
 * Request of `scm:getFileContent`: `path` at the PR's merge base (`base`, what
 * LEFT-side line numbers refer to) or at its head commit (`head`, RIGHT side).
 */
export interface FileContentRequest {
  repo: RepoRef
  number: number
  path: string
  side: FileContentSide
  /**
   * With `side: 'head'`: read at this commit of the PR instead of its head (a
   * `ThreadOrigin.commit`). Full 40-hex SHA; main refuses one that is not the
   * PR's (`NOT_FOUND`).
   */
  commit?: string
}

/**
 * Request of `scm:retarget`. Branch names are short (`feature/x`). Main
 * re-checks before writing: the PR is open, its base is still
 * `expectedCurrentBase` (else `CONFLICT`), `newBase` exists and is not the
 * PR's own head branch.
 */
export interface RetargetRequest {
  repo: RepoRef
  number: number
  expectedCurrentBase: string
  newBase: string
}

/**
 * `scm:merge`: merge (GitHub) / complete (Azure DevOps) a PR. Main re-checks
 * everything (see `main/scm/merge.ts`) and asks with a native dialog first.
 */
export interface MergeRequest {
  repo: RepoRef
  number: number
  /** The head commit the user reviewed: `CONFLICT` if the PR moved since. */
  expectedHeadSha: string
  strategy: MergeStrategy
  deleteSourceBranch: boolean
  /** Azure DevOps only (completes linked work items); always `false` on GitHub. */
  transitionWorkItems: boolean
}

export type MergeResult =
  /** Merged. `branchDeleteFailed`: the merge landed but the source branch could not be deleted. */
  | { outcome: 'merged'; pr: PullRequestDetail; branchDeleteFailed?: boolean }
  /** Azure DevOps accepted the completion and is still merging. */
  | { outcome: 'completing'; pr: PullRequestDetail }
  | { outcome: 'cancelled' }

/** `scm:setAutoMerge`: turn auto-complete / auto-merge on (with its options) or off. */
export type SetAutoMergeRequest =
  | {
      repo: RepoRef
      number: number
      enable: true
      expectedHeadSha: string
      strategy: MergeStrategy
      deleteSourceBranch: boolean
      transitionWorkItems: boolean
    }
  | { repo: RepoRef; number: number; enable: false }

export type SetAutoMergeResult =
  { outcome: 'enabled' | 'disabled'; pr: PullRequestDetail } | { outcome: 'cancelled' }

/**
 * `scm:submitReview`: approve / request changes / comment on a PR as the
 * signed-in user. Main re-checks the PR (open, head still `expectedHeadSha`,
 * the verdict allowed for this provider and user; see `main/scm/review.ts`)
 * and asks with a native dialog before leaving a vote.
 */
export interface SubmitReviewRequest {
  repo: RepoRef
  number: number
  /** The head commit the user reviewed: `CONFLICT` if the PR moved since. GitHub pins the review to it. */
  expectedHeadSha: string
  verdict: ReviewVerdict
  /** The review summary (Markdown); may be empty unless `reviewVerdictNeedsBody`. */
  body: string
}

export type SubmitReviewResult =
  /**
   * The review landed. `pr`: the PR read right after (absent when that read
   * failed; refetch it). `summaryFailed` (Azure DevOps): the vote was
   * recorded but the summary comment could not be posted.
   */
  | { outcome: 'submitted'; pr?: PullRequestDetail; summaryFailed?: boolean }
  | { outcome: 'cancelled' }

/** One provider that failed while listing PRs (the others still return items). */
export interface ScmListError {
  provider: ScmProviderId
  code: ScmErrorCode
  message: string
}

/** Response of `scm:listPullRequests`: fan-out over every enabled provider. */
export interface ListPullRequestsResult {
  items: PullRequestSummary[]
  errors: ScmListError[]
}

/**
 * Response of `scm:getDashboard`: every OPEN PR of every enabled provider's
 * scope (Azure: configured projects; GitHub: repos the user has open PRs in),
 * merged with the open PRs that involve the user, deduplicated by `prKey`,
 * each with `labels`, `reviewers`, `viewer` and `unread` when known. Feeds the
 * home dashboard (repo cards, per-repo filters, cross-repo feature groups).
 * Sorted by `updatedAt`, newest first. Azure PRs that do not involve the user
 * carry an approximate `updatedAt` (creation date, or when main last saw them
 * change): looking up each one's last push would cost a call per PR.
 */
export interface DashboardResult {
  pullRequests: PullRequestSummary[]
  errors: ScmListError[]
  /** ISO time main built this answer (it may come from a short cache). */
  fetchedAt: string
}

/** Response of `scm:getStacks`: stacks of every enabled provider; failures land in `errors`. */
export interface GetStacksResult {
  stacks: PrStack[]
  errors: ScmListError[]
  /**
   * Set when orphan detection hit its lookup cap: only `checked` of `total`
   * candidate base branches were looked up, so some orphans may be missing.
   */
  orphanLookupsCapped?: { checked: number; total: number }
}

/**
 * One account the `gh` CLI knows on the GitHub host. `gh` supports several at
 * once and, without `--user`, resolves the one it marks active. Minerva lets
 * the user pick one (persisted as `githubAccount`) without touching the CLI's
 * global choice — see `main/scm/github/gh-accounts.ts`.
 */
export interface GhAccount {
  login: string
  /** `true` for `gh`'s own active account (the one used without `--user`). */
  active: boolean
  /** `false` when `gh` reports that account's token as invalid/expired. */
  valid: boolean
}

/**
 * Source-control settings, returned by `scm:getSettings`,
 * `scm:setGithubAccount` and `scm:setProviderSettings`.
 *
 * - `mockScm`: `true` with `MINERVA_MOCK=1` (mock SCM data: the "shopwave"
 *   GitHub universe and the "contoso" Azure DevOps one). The renderer needs it
 *   to hide the "you need an AI CLI" card: with mock data the demo works
 *   without any AI CLI (via `MockAiService`).
 * - `githubAccount`: the `gh` login picked by hand, or `null` to follow
 *   `gh`'s active account.
 * - `providers`: effective per-provider settings (enabled flags, Azure orgs
 *   and projects). In mock mode Azure always lists the "contoso" universe.
 * - `azureSettingsSource`: `saved` when the user saved Azure settings;
 *   `az-cli-defaults` when they come from `az devops configure --defaults`
 *   (nothing saved yet); `none` when neither exists.
 */
export interface ScmSettingsInfo {
  mockScm: boolean
  githubAccount: string | null
  providers: ScmProviderSettings
  azureSettingsSource: 'saved' | 'az-cli-defaults' | 'none'
}

/** Request of `scm:setProviderSettings`: each present provider block replaces the saved one. */
export interface SetProviderSettingsRequest {
  github?: ScmProviderSettings['github']
  azure?: ScmProviderSettings['azure']
}

/** Panel didáctico: cada sección se autodescribe con un `kind` discriminante. */

interface DidacticSectionCommon {
  markdown: string
}

export interface DidacticSnippet {
  label: string
  language: 'curl' | 'http' | 'bash' | 'env'
  code: string
}

/** Inclusive line range of a layer inside one file (see `WalkthroughFileRef`). */
export interface WalkthroughLineRange {
  start: number
  end: number
}

/**
 * One file a walkthrough layer anchors to. `ranges` are line numbers on the
 * side the reviewer reads: the NEW file (RIGHT side of the diff) for added,
 * modified and renamed files, the OLD file (LEFT side) for removed files.
 * An empty `ranges` means "the whole file" (the model referenced it without
 * lines, or the file is binary/renamed).
 */
export interface WalkthroughFileRef {
  path: string
  ranges: WalkthroughLineRange[]
}

/**
 * How a diagram's `source` is written. New analyses are always `html` (an
 * HTML + inline SVG fragment drawn in a script-less sandboxed iframe, see
 * `renderer/src/components/didactic/HtmlDiagram.tsx`); `mermaid` remains only
 * for analyses persisted before the switch (`main/ai/legacy-diagrams.ts`).
 */
export type DiagramFormat = 'html' | 'mermaid'

/** One AI-written diagram. The `source` is untrusted model output in either format. */
export interface DidacticDiagram {
  format: DiagramFormat
  source: string
}

/**
 * One step of the guided walkthrough: a title, the files (and line ranges)
 * it covers, a short AI summary and, only when the structure warrants it, a
 * diagram (call sequence, state transitions, data model, branching flow).
 * Always has at least one file after validation (`main/ai/section-mapper.ts`).
 */
export interface WalkthroughLayer {
  title: string
  markdown: string
  files: WalkthroughFileRef[]
  diagram?: DidacticDiagram
}

/** An independent group of related layers, in reading order. */
export interface WalkthroughCohort {
  title: string
  layers: WalkthroughLayer[]
}

export type DidacticSection =
  /**
   * `points`: the structured review points (`@@@POINT` markers, validated in
   * `shared/review-points.ts`). Absent on analyses written before them and
   * when the model wrote none; read them through `reviewPointsOf`, which
   * falls back to the "What to review" bullets of the Markdown.
   */
  | ({ kind: 'summary'; points?: ReviewPoint[] } & DidacticSectionCommon)
  /**
   * Guided walkthrough (Change Stack): the PR reorganized from a flat file
   * list into cohorts of ordered layers, each anchored to line ranges of the
   * diff. `markdown` is an optional intro (may be empty, unlike the other
   * kinds). The Files tab renders it as the "Layers" navigator.
   */
  | ({ kind: 'walkthrough'; cohorts: WalkthroughCohort[] } & DidacticSectionCommon)
  | ({ kind: 'setup'; snippets: DidacticSnippet[] } & DidacticSectionCommon)
  | ({ kind: 'architecture'; diagram: DidacticDiagram } & DidacticSectionCommon)
  | ({ kind: 'endpoint'; snippets: DidacticSnippet[] } & DidacticSectionCommon)
  | ({ kind: 'schema'; diagram: DidacticDiagram } & DidacticSectionCommon)
  /**
   * Unlike `architecture`/`schema` (one `diagram`), `cloud` carries up to TWO
   * diagrams in order: the 1st is the big picture of the infra
   * (AWS/Cloudflare/...), the 2nd a zoom on what the PR touches. With 0
   * diagrams the section is still valid (markdown only).
   */
  | ({ kind: 'cloud'; diagrams: DidacticDiagram[] } & DidacticSectionCommon)

/**
 * Lo que produce un `AiService.analyzePullRequest` (T39): el contenido puro
 * del análisis, sin metadata de generación. Forma idéntica a la vieja
 * `DidacticAnalysis` (pre-T39) — el split existe para que los servicios
 * (`providers/opencode-service.ts`, `providers/claude-code-service.ts`,
 * `providers/codex-service.ts`, `mock-service.ts`) no necesiten conocer
 * `headSha`/`generatedWith`, que solo el handler (`ipc/handlers.ts`) sella
 * (T40) antes de cachear/persistir/devolver al renderer.
 */
export interface GeneratedAnalysis {
  prId: string
  sections: DidacticSection[]
  generatedAt: string
}

/**
 * Metadata de CON QUÉ se generó un análisis (T39): proveedor+modelo+opciones
 * (p. ej. `effort`) EFECTIVOS en el momento de generar, capturados por el
 * handler vía `getEffectiveAiSelection()` — NUNCA la config vigente en el
 * momento de mostrar el análisis (eso es precisamente el Issue 1 que motiva
 * F9, ver `.agents/PLAN.md`).
 */
export interface AnalysisGenerationInfo {
  provider: AiProviderId
  model: string
  options: Record<string, string>
}

/**
 * Análisis didáctico completo, CACHEADO/PERSISTIDO y devuelto al renderer
 * (T39): extiende `GeneratedAnalysis` con `headSha` (SHA del head del PR al
 * momento de generar, para detectar staleness — T41/T42) y `generatedWith`
 * (con qué proveedor/modelo/opciones se generó, para que el banner del panel
 * didáctico no mienta si el usuario cambia la config después — Issue 1 de
 * F9). SOLO el handler (`ipc/handlers.ts`) construye este objeto enriquecido
 * a partir del `GeneratedAnalysis` que produce el `AiService`; los servicios
 * NUNCA tocan `headSha`/`generatedWith` directamente.
 */
export interface DidacticAnalysis extends GeneratedAnalysis {
  headSha: string
  generatedWith: AnalysisGenerationInfo
  /**
   * Language the analysis was written in: the UI language when it was
   * requested (captured at start, like `generatedWith`). The renderer offers
   * to regenerate when it differs from the current UI language. Analyses
   * persisted before i18n carry no field on disk: they were Spanish, and
   * `analysis-store.ts` loads them as `es`.
   */
  language: AppLocale
}

/**
 * Estado de un análisis didáctico para un PR concreto (T22, canal
 * `ai:getAnalysisState`), sin dispararlo ni esperar a que termine: lo usa el
 * hook `use-didactic-analysis.ts` al MONTAR (panel acoplado o ventana
 * desacoplada) para decidir si debe quedarse en el placeholder (`idle`),
 * engancharse a un streaming ya en curso mostrando el último snapshot
 * conocido (`streaming`) o pintar directo un resultado ya pagado
 * (`cached`) — los tres casos que antes dejaban a una ventana recién
 * montada mirando el placeholder aunque el análisis ya estuviera corriendo
 * o completo. `sections` usa `DraftDidacticSection` (importado de
 * `./events.ts`, tipo-only para no crear un ciclo de imports en runtime: ese
 * archivo a su vez importa tipos de este) porque un análisis en curso puede
 * tener secciones a medio cerrar, igual que en `AnalysisProgressEvent`.
 * `activity` (F13, aditivo/opcional) es el buffer rodante del mini-log de
 * actividad del harness en ese instante — mismo tipo y semántica que
 * `AnalysisProgressEvent.activity` — para que una ventana que se engancha
 * tarde pinte "qué está pasando" de inmediato en vez de esperar al próximo
 * evento de progreso.
 */
export type AnalysisState =
  | { status: 'idle' }
  | { status: 'streaming'; sections: DraftDidacticSection[]; activity?: AnalysisActivityItem[] }
  | { status: 'cached'; analysis: DidacticAnalysis }

/**
 * Fuente de un valor de modelo resuelto (T12; generalizado a multi-proveedor
 * en T26, ver `AiSettingsInfo` más abajo): `settings` (guardado desde la UI,
 * gana siempre) > `env` (`MINERVA_AI_MODEL` del proceso o del `.env` de raíz
 * en dev) > `default` (`DEFAULT_MODEL_BY_PROVIDER` en `shared/ai-providers.ts`).
 */
export type AiModelSource = 'settings' | 'env' | 'default'

/**
 * Respuesta de `settings:get`/`settings:setAiProvider`/`settings:setProviderModel`
 * (T26, multi-proveedor). `provider`/`model` es la selección EFECTIVA (con la
 * misma precedencia settings > env > default, ver `getEffectiveAiSelection`
 * en `main/ai/env.ts`); `modelSource` indica de dónde vino `model` (mismo
 * significado que `AiModelSource`, evaluado para el `provider` resuelto);
 * `perProviderModel` es el mapa persistido completo (para que la UI, aunque
 * cambie de proveedor sin guardar, pueda recordar el último modelo elegido de
 * cada uno); `catalog` es el catálogo completo de proveedores+modelos
 * (`shared/ai-providers.ts`, con los `options` por modelo desde T34) para que
 * el renderer pinte las opciones sin un segundo roundtrip.
 *
 * `selectedOptions` (T34, F8): las opciones de modelo (p. ej. `effort`) YA
 * RESUELTAS (`main/ai/env.ts`, `getEffectiveAiSelection().options`) para el
 * proveedor+modelo ACTIVO — indexado por proveedor (mínimo: la entrada del
 * `provider` de arriba) para que T37 pinte el selector de opciones sin tener
 * que resolver nada del lado del renderer.
 */
export interface AiSettingsInfo {
  provider: AiProviderId
  model: string
  modelSource: AiModelSource
  perProviderModel: Partial<Record<AiProviderId, string>>
  catalog: Record<AiProviderId, AiProviderCatalogEntry>
  selectedOptions?: Partial<Record<AiProviderId, Record<string, string>>>
}

/**
 * Estado de login por proveedor de IA (T27, canal `ai:getProviderStatus`;
 * los tres proveedores son `cli` desde T59 — hasta entonces OpenRouter
 * resolvía `unavailable`/`authenticated` de forma síncrona según hubiera o
 * no `OPENROUTER_API_KEY` configurada):
 * - `unavailable`: el CLI (`claude`/`codex`/`opencode`) no está usable. Desde
 *   F14.1 trae `reason` para distinguir las DOS causas que antes se
 *   mezclaban (y que la UI reportaba igual, como "no está en tu PATH" —
 *   mensaje engañoso cuando el binario SÍ estaba pero el probe falló):
 *   - `'not-found'`: no se encontró en PATH ni en las ubicaciones comunes.
 *   - `'probe-failed'`: se encontró (ver `resolvedPath`) pero la
 *     comprobación (`--version` con timeout, o la versión mínima en
 *     OpenCode) falló — ver `main/ai/providers/cli-probe.ts`.
 * - `installed`: el CLI existe y responde, pero no se pudo confirmar sesión
 *   iniciada (best-effort en T27; T28/T29/T57 lo reemplazan por el handshake
 *   real del SDK/RPC de cada proveedor).
 * - `authenticated`: un CLI con indicios de sesión iniciada.
 *
 * `account` NUNCA lleva tokens/keys — a lo sumo un email/plan de exhibición.
 * `resolvedPath` es la ruta del binario del usuario (no un secreto): existe
 * para que el mensaje de `probe-failed` sea accionable.
 */
export type AiProviderStatusValue = 'unavailable' | 'installed' | 'authenticated'

export type AiProviderUnavailableReason = 'not-found' | 'probe-failed'

export interface AiAccountInfo {
  email?: string
  plan?: string
}

export interface AiProviderStatus {
  status: AiProviderStatusValue
  /** Solo con `status: 'unavailable'`: por qué (ver el comentario de arriba). */
  reason?: AiProviderUnavailableReason
  /** Solo con `reason: 'probe-failed'`: dónde se encontró el binario que no respondió. */
  resolvedPath?: string
  account?: AiAccountInfo
}

/**
 * Datos mínimos de una release disponible para el auto-updater (T90, F17;
 * contrato — la lógica real llega en T91/`main/updater/updater.ts`).
 *
 * **A propósito NO lleva `releaseNotes`**: `electron-updater` las entrega tal
 * cual las puso GitHub, es decir **HTML crudo** — renderizarlas en el
 * renderer sería abrir un XSS por la puerta grande (mismo criterio que
 * "tratar el contenido de PRs como no confiable" del `CLAUDE.md`). En v0.7.0
 * el camino es enlazar a la release (`releaseUrl` + `updater:openReleasePage`)
 * y punto — es un recorte de alcance CONSCIENTE, no un olvido.
 *
 * `releaseUrl` la construye **main**, nunca el feed: plantilla hardcodeada con
 * `RELEASE_OWNER`/`RELEASE_REPO` (`main/updater/config.ts`) más `version`
 * **validada como semver** antes de interpolarla. Jamás una URL que venga tal
 * cual del feed de `electron-updater`.
 */
export interface UpdateInfoLite {
  version: string
  releaseUrl: string
  releaseDate?: string
}

/**
 * Estado del auto-updater (T90, F17), expuesto por `updater:getStatus` y
 * empujado por `minerva:event:updaterStatusChanged` (`./events.ts`) — union
 * discriminada por `phase`, un solo campo `status` en la UI en vez de
 * booleanos sueltos (mismo criterio que `AnalysisState`).
 *
 * - `disabled`: no hay updater corriendo. Es el estado en dev
 *   (`!app.isPackaged`) y en TODA la suite e2e, o si se fuerza con
 *   `MINERVA_UPDATER=off` — nunca toca la red.
 * - `unsupported`: la instalación existe empaquetada pero esta forma
 *   concreta de instalación no puede auto-actualizarse; `reason` distingue
 *   POR QUÉ:
 *   - `'mac-unsigned'`: macOS sin Developer ID (decisión de producto de F17;
 *     el Developer ID llega después, ver `PLAN.md` § F17).
 *   - `'not-appimage'`: Linux sin `$APPIMAGE` definido — `linux-unpacked` o
 *     un paquete de la distro (deb/rpm/pacman), no la AppImage oficial.
 *   - `'not-writable'`: hay `$APPIMAGE` pero el archivo o su directorio padre
 *     no son escribibles (AppImageLauncher, instalado bajo `/opt`, o
 *     corriendo como root).
 *   `available` es OPCIONAL: en `unsupported` SÍ se consulta el feed y se
 *   compara semver contra la versión instalada (para poder ofrecer "ver la
 *   release" si hay una más nueva), pero nunca se descarga ni se instala nada
 *   — la sola presencia de este campo no habilita el botón de descarga.
 * - `idle`: soportado, sin update pendiente. `lastCheckedAt` (ISO) es
 *   opcional: ausente antes del primer chequeo de esta sesión.
 * - `checking`: hay un chequeo contra el feed en curso (arranque, intervalo
 *   de 6h, o botón manual).
 * - `available`: el feed ofrece una versión más nueva que la instalada,
 *   todavía sin descargar (`autoDownload: false` — la descarga requiere
 *   consentimiento explícito del usuario, son ~130 MB).
 * - `downloading`: descarga en curso tras ese consentimiento; `percent` es
 *   0-100.
 * - `downloaded`: **descargada, se instala AL SALIR de la app**
 *   (`autoInstallOnAppQuit: true`) — esto NO significa "ya instalada". Existe
 *   una acción secundaria (`updater:quitAndInstall`) para reiniciar ya mismo,
 *   pero el camino principal es seguir usando Minerva y que se instale sola
 *   al cerrar.
 * - `error`: el último chequeo/descarga falló; `message` es texto de
 *   exhibición (sin stack interno de main, misma frontera que el resto de
 *   IPC) y `lastCheckedAt` conserva el momento del último chequeo exitoso
 *   previo, si lo hubo.
 */
export type UpdaterStatus =
  | { phase: 'disabled' }
  | {
      phase: 'unsupported'
      reason: 'mac-unsigned' | 'not-appimage' | 'not-writable'
      available?: UpdateInfoLite
    }
  | { phase: 'idle'; lastCheckedAt?: string }
  | { phase: 'checking' }
  | { phase: 'available'; info: UpdateInfoLite }
  | { phase: 'downloading'; info: UpdateInfoLite; percent: number }
  | { phase: 'downloaded'; info: UpdateInfoLite }
  | { phase: 'error'; message: string; lastCheckedAt?: string }

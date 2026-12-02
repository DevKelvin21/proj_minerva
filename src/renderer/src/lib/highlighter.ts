/**
 * Syntax highlighting con Shiki para la vista de diff (T7).
 *
 * Decisiones:
 * - Singleton lazy: `createHighlighterCore` carga gramáticas/tema una sola
 *   vez, la primera vez que se pide highlighting; llamadas siguientes reusan
 *   la misma promesa.
 * - Se usa `shiki/core` + `createHighlighterCore` con un loader por lenguaje
 *   (`import('@shikijs/langs/<lang>')`) en vez del `createHighlighter` del
 *   paquete `shiki` a secas: ese último bundlea los ~200 lenguajes que trae
 *   Shiki de fábrica, aunque solo pasáramos 10 nombres. Core, motor, temas y
 *   gramáticas son `import()` dinámicos: nada de Shiki va en el chunk de
 *   arranque, y cada gramática se carga recién cuando un archivo la necesita.
 * - Motor de regex en JavaScript puro (`createJavaScriptRegexEngine`), no el
 *   de Oniguruma/WASM: evita tener que servir un asset `.wasm` extra desde el
 *   proceso renderer empaquetado y su instanciación async, a costa de un
 *   soporte de gramáticas ligeramente menos preciso en casos borde — aceptable
 *   para el set acotado de lenguajes que usamos aquí.
 * - Set de lenguajes acotado a los que realmente aparecen en diffs de este
 *   producto (ver `SUPPORTED_LANGS`); cualquier otra extensión cae a texto
 *   plano sin highlighting. La T21 sumó `dotenv`/`http`/`docker`/`diff`/
 *   `python` para cubrir los snippets didácticos (setup/endpoint) y los
 *   fences de Markdown compartido, reutilizando este mismo singleton y tema
 *   (`highlightCode` + `resolveSnippetLang` más abajo).
 * - **Limitación aceptada**: se resalta LÍNEA POR LÍNEA (`codeToTokensBase`
 *   sobre el contenido de una sola línea del diff), no el archivo completo.
 *   Esto es necesario porque un diff no tiene "el archivo completo" de forma
 *   directa (mezcla líneas old/new), pero significa que construcciones que
 *   dependen de contexto multilínea (comentarios de bloque `/* ... *\/`
 *   partidos entre líneas, template literals multilínea, etc.) no se
 *   tokenizan con precisión: cada línea se colorea como si fuera un
 *   fragmento aislado de código.
 */
import type { HighlighterCore, LanguageRegistration } from 'shiki/core'
import type { CSSProperties } from 'react'

/**
 * Every token is colored for both appearances at once (Shiki's multi-theme
 * tokens): the span carries `--shiki-light` / `--shiki-dark` and `styles.css`
 * picks one by `data-appearance`, so switching themes never re-tokenizes.
 */
export const SHIKI_THEMES = { light: 'github-light-default', dark: 'github-dark-default' } as const

export const SUPPORTED_LANGS = [
  'typescript',
  'tsx',
  'javascript',
  'json',
  'sql',
  'css',
  'html',
  'markdown',
  'yaml',
  'bash',
  'dotenv',
  'http',
  'docker',
  'diff',
  'python',
  'toml',
] as const

export type SupportedLang = (typeof SUPPORTED_LANGS)[number]

/**
 * Grammars load on demand, one chunk per language: a diff of TypeScript never
 * downloads or compiles the SQL grammar, and none of Shiki sits in the startup
 * bundle (the 16 grammars were ~1 MB of the entry chunk, docs/perf-2026-12.md).
 */
const LANG_LOADERS: Record<SupportedLang, () => Promise<{ default: LanguageRegistration[] }>> = {
  typescript: () => import('@shikijs/langs/typescript'),
  tsx: () => import('@shikijs/langs/tsx'),
  javascript: () => import('@shikijs/langs/javascript'),
  json: () => import('@shikijs/langs/json'),
  sql: () => import('@shikijs/langs/sql'),
  css: () => import('@shikijs/langs/css'),
  html: () => import('@shikijs/langs/html'),
  markdown: () => import('@shikijs/langs/markdown'),
  yaml: () => import('@shikijs/langs/yaml'),
  bash: () => import('@shikijs/langs/bash'),
  dotenv: () => import('@shikijs/langs/dotenv'),
  http: () => import('@shikijs/langs/http'),
  docker: () => import('@shikijs/langs/docker'),
  diff: () => import('@shikijs/langs/diff'),
  python: () => import('@shikijs/langs/python'),
  toml: () => import('@shikijs/langs/toml'),
}

const EXTENSION_TO_LANG: Record<string, SupportedLang> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  json: 'json',
  sql: 'sql',
  css: 'css',
  html: 'html',
  htm: 'html',
  md: 'markdown',
  markdown: 'markdown',
  yml: 'yaml',
  yaml: 'yaml',
  sh: 'bash',
  bash: 'bash',
  // T21-bis: la vista de diff nunca resaltó archivos que la T21 sí cubría en
  // los fences/snippets didácticos — este mapa (por EXTENSIÓN de path) no se
  // actualizó junto con las gramáticas nuevas. Reportado por Edilson con un
  // PR real de Python que se veía plano.
  py: 'python',
  pyi: 'python',
  toml: 'toml',
  env: 'dotenv',
  http: 'http',
  diff: 'diff',
  patch: 'diff',
  dockerfile: 'docker',
}

/**
 * Infiere el lenguaje de shiki a partir del path. `null` si no hay soporte.
 * Primero por nombre de archivo completo (casos sin extensión útil:
 * `Dockerfile`, `.env`, `.env.example`), después por extensión.
 */
export function inferLanguage(path: string): SupportedLang | null {
  const basename = (path.split('/').pop() ?? path).toLowerCase()
  if (basename === 'dockerfile' || basename.startsWith('dockerfile.')) return 'docker'
  if (basename === '.env' || basename.startsWith('.env.')) return 'dotenv'

  const match = /\.([a-zA-Z0-9]+)$/.exec(basename)
  if (!match) return null
  return EXTENSION_TO_LANG[match[1]] ?? null
}

let highlighterPromise: Promise<HighlighterCore> | null = null
const languagePromises = new Map<SupportedLang, Promise<void>>()

/**
 * Lazy singleton: Shiki's core, the regex engine and both themes are loaded
 * (dynamic `import()`) the first time anything is highlighted. Languages are
 * added one by one by `ensureLanguage`.
 */
export function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = (async () => {
      const [core, engine, dark, light] = await Promise.all([
        import('shiki/core'),
        import('shiki/engine/javascript'),
        import('@shikijs/themes/github-dark-default'),
        import('@shikijs/themes/github-light-default'),
      ])
      return core.createHighlighterCore({
        themes: [dark.default, light.default],
        langs: [],
        engine: engine.createJavaScriptRegexEngine(),
      })
    })()
    // A failed chunk load must not poison every later call: the next one retries.
    highlighterPromise.catch(() => {
      highlighterPromise = null
    })
  }
  return highlighterPromise
}

/** The highlighter with `lang`'s grammar loaded (each grammar is fetched and registered once). */
async function highlighterFor(lang: SupportedLang): Promise<HighlighterCore> {
  const highlighter = await getHighlighter()
  let loading = languagePromises.get(lang)
  if (!loading) {
    loading = LANG_LOADERS[lang]().then((mod) => highlighter.loadLanguage(...mod.default))
    loading.catch(() => languagePromises.delete(lang))
    languagePromises.set(lang, loading)
  }
  await loading
  return highlighter
}

export interface HighlightToken {
  content: string
  light?: string
  dark?: string
}

/** Inline style for a token span (custom properties only; paired with the `shiki-token` class). */
export function tokenStyle(token: HighlightToken): CSSProperties | undefined {
  if (!token.light && !token.dark) return undefined
  return { '--shiki-light': token.light, '--shiki-dark': token.dark } as CSSProperties
}

export function tokenClass(token: HighlightToken): string | undefined {
  return token.light || token.dark ? 'shiki-token' : undefined
}

function toHighlightToken(token: {
  content: string
  variants: Record<string, { color?: string }>
}): HighlightToken {
  return {
    content: token.content,
    light: token.variants.light?.color,
    dark: token.variants.dark?.color,
  }
}

/**
 * Resalta una única línea de código de forma aislada (ver limitación en el
 * comentario de arriba del archivo). Si `lang` es `null` devuelve el
 * contenido tal cual, sin tokens de color.
 */
export async function highlightLine(
  content: string,
  lang: SupportedLang | null,
): Promise<HighlightToken[]> {
  if (!lang) return [{ content }]

  const highlighter = await highlighterFor(lang)
  return tokenizeLine(highlighter, content, lang)
}

function tokenizeLine(
  highlighter: HighlighterCore,
  content: string,
  lang: SupportedLang,
): HighlightToken[] {
  try {
    const tokenLines = highlighter.codeToTokensWithThemes(content, { lang, themes: SHIKI_THEMES })
    const tokens = tokenLines[0] ?? []
    if (tokens.length === 0) return [{ content }]
    return tokens.map(toHighlightToken)
  } catch {
    // Contenido no tokenizable (p. ej. gramática que no soporta el fragmento
    // aislado) — se degrada a texto plano en vez de romper la vista de diff.
    return [{ content }]
  }
}

/** Longest stretch of tokenizing before yielding to the event loop (keeps input and paint responsive). */
const SLICE_BUDGET_MS = 8

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * Highlights many independent lines (a diff's unique lines) in time slices:
 * at most `SLICE_BUDGET_MS` of tokenizing per task, so a 4,000-line file no
 * longer freezes the window for the ~650 ms it takes to tokenize. Same output
 * as calling `highlightLine` per line. `isCancelled` is checked between
 * slices so a file the reviewer already left stops tokenizing.
 */
export async function highlightLines(
  lines: Iterable<string>,
  lang: SupportedLang,
  isCancelled: () => boolean = () => false,
): Promise<Map<string, HighlightToken[]> | null> {
  const highlighter = await highlighterFor(lang)
  const result = new Map<string, HighlightToken[]>()
  let sliceStart = performance.now()
  for (const content of lines) {
    if (result.has(content)) continue
    result.set(content, tokenizeLine(highlighter, content, lang))
    if (performance.now() - sliceStart > SLICE_BUDGET_MS) {
      await yieldToEventLoop()
      if (isCancelled()) return null
      sliceStart = performance.now()
    }
  }
  return isCancelled() ? null : result
}

/**
 * Resalta un bloque de código MULTILÍNEA completo (snippets didácticos,
 * fences de Markdown). A diferencia de `highlightLine`, aquí sí existe "el
 * archivo completo" del fragmento de forma directa (no es un diff mezclando
 * old/new línea a línea), así que se tokeniza todo de una sola vez con
 * `codeToTokensBase` y construcciones que dependen de contexto entre líneas
 * (comentarios de bloque partidos, etc.) se resuelven con precisión. Si
 * `lang` es `null` o el contenido no es tokenizable, degrada a texto plano:
 * una línea de entrada -> una línea de salida con un único token sin color.
 */
export async function highlightCode(
  code: string,
  lang: SupportedLang | null,
): Promise<HighlightToken[][]> {
  if (!lang) return toPlainLines(code)

  const highlighter = await highlighterFor(lang)
  try {
    const tokenLines = highlighter.codeToTokensWithThemes(code, { lang, themes: SHIKI_THEMES })
    if (tokenLines.length === 0) return toPlainLines(code)
    return tokenLines.map((line) =>
      line.length === 0 ? [{ content: '' }] : line.map(toHighlightToken),
    )
  } catch {
    // Código raro que la gramática no puede tokenizar completo — se degrada
    // a texto plano en vez de romper el panel didáctico o el Markdown.
    return toPlainLines(code)
  }
}

function toPlainLines(code: string): HighlightToken[][] {
  return code.split('\n').map((line) => [{ content: line }])
}

/**
 * Mapa de lenguajes del dominio (snippets didácticos `curl`/`env`/`bash`/
 * `http`, más aliases comunes de fences de Markdown: `sh`, `py`, `dockerfile`,
 * etc.) a un `SupportedLang` de shiki. Reutiliza `EXTENSION_TO_LANG` (mismos
 * nombres que ya resuelve `inferLanguage` por extensión) y le suma los
 * aliases que no son extensión de archivo. Cualquier lenguaje desconocido
 * cae a `null` (texto plano), sin romper el render.
 */
const SNIPPET_LANG_ALIASES: Record<string, SupportedLang> = {
  ...EXTENSION_TO_LANG,
  typescript: 'typescript',
  javascript: 'javascript',
  jsonc: 'json',
  curl: 'bash',
  shell: 'bash',
  zsh: 'bash',
  env: 'dotenv',
  dotenv: 'dotenv',
  http: 'http',
  docker: 'docker',
  dockerfile: 'docker',
  diff: 'diff',
  py: 'python',
  python: 'python',
}

/** Resuelve el lenguaje de un snippet didáctico o de un fence de Markdown a un `SupportedLang`. */
export function resolveSnippetLang(language: string): SupportedLang | null {
  return SNIPPET_LANG_ALIASES[language.toLowerCase()] ?? null
}

import { useCallback, useEffect, useState } from 'react'
import { parsePatch } from '../lib/diff-parser'
import { highlightLines, inferLanguage, type HighlightToken } from '../lib/highlighter'

interface UseLineHighlightsResult {
  /** Tokens de color para una línea de contenido dado, si ya se resaltó. */
  getTokens: (content: string) => HighlightToken[] | undefined
}

type LineTokens = ReadonlyMap<string, HighlightToken[]>

const EMPTY_TOKENS: LineTokens = new Map()

/**
 * Tokens of the files highlighted recently, by `path` + patch: going back to
 * a file (or to the Files tab, which remounts the diff) paints its colors in
 * the first render instead of tokenizing again. Bounded by total lines so a
 * few huge files cannot pin memory.
 */
const MAX_CACHED_LINES = 40_000
const tokenCache = new Map<string, LineTokens>()
let cachedLines = 0

function cacheKey(path: string, patch: string): string {
  return path + '\u0000' + patch
}

function readCache(key: string): LineTokens | undefined {
  const hit = tokenCache.get(key)
  if (hit) {
    // Refresh recency (Map keeps insertion order).
    tokenCache.delete(key)
    tokenCache.set(key, hit)
  }
  return hit
}

function writeCache(key: string, tokens: LineTokens): void {
  if (tokens.size > MAX_CACHED_LINES) return
  const previous = tokenCache.get(key)
  if (previous) {
    cachedLines -= previous.size
    tokenCache.delete(key)
  }
  tokenCache.set(key, tokens)
  cachedLines += tokens.size
  for (const [oldest, value] of tokenCache) {
    if (cachedLines <= MAX_CACHED_LINES) break
    tokenCache.delete(oldest)
    cachedLines -= value.size
  }
}

/** Test seam: forget every cached file. */
export function clearLineHighlightCache(): void {
  tokenCache.clear()
  cachedLines = 0
}

/**
 * Resalta con Shiki todas las líneas únicas del patch de un archivo, de forma
 * asíncrona y memoizada por `(path, patch)`: cambiar entre split/inline no
 * dispara un nuevo resaltado porque esos toggles no tocan estas dependencias.
 *
 * Se renderiza primero sin colores (`getTokens` devuelve `undefined`, el
 * llamador cae a texto plano) y se aplican los tokens cuando el highlighter
 * termina, sin bloquear el render inicial del diff. The tokenizing runs in
 * time slices (`highlightLines`) and the result is cached per file, so a
 * file seen before renders with colors at once.
 *
 * Nota: no se resetea `tokensByLine` a mano dentro del efecto (eso dispararía
 * un `setState` síncrono en el cuerpo del efecto, que React desaconseja por
 * el doble render que provoca). En vez de eso, el llamador (`DiffView`) monta
 * este hook con `key={file.path}`, así que un cambio de archivo remonta el
 * hook entero y el estado arranca limpio por diseño de React.
 */
export function useLineHighlights(
  path: string,
  patch: string | undefined,
): UseLineHighlightsResult {
  const key = patch ? cacheKey(path, patch) : null
  // The last tokens this instance produced, tagged with their file version.
  const [produced, setProduced] = useState<{ key: string; tokens: LineTokens } | null>(null)
  const tokensByLine: LineTokens =
    key === null
      ? EMPTY_TOKENS
      : produced?.key === key
        ? produced.tokens
        : (readCache(key) ?? EMPTY_TOKENS)

  useEffect(() => {
    let cancelled = false

    const lang = inferLanguage(path)
    if (!lang || !patch) return
    const key = cacheKey(path, patch)
    if (tokenCache.has(key)) return // painted from the cache in render

    const uniqueLines = new Set<string>()
    for (const hunk of parsePatch(patch)) {
      for (const line of hunk.lines) uniqueLines.add(line.content)
    }

    void highlightLines(uniqueLines, lang, () => cancelled)
      .then((tokens) => {
        if (!tokens) return
        writeCache(key, tokens)
        if (!cancelled) setProduced({ key, tokens })
      })
      .catch(() => {
        // A grammar chunk that fails to load leaves the diff in plain text.
      })

    return () => {
      cancelled = true
    }
  }, [path, patch])

  const getTokens = useCallback((content: string) => tokensByLine.get(content), [tokensByLine])

  return { getTokens }
}

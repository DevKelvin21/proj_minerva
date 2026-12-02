import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { prKey } from '../../../../shared/scm'
import type { DiffFile } from '../../../../shared/types'
import { useReviewAnalysis } from '../../hooks/use-review-analysis'
import { useReviewData } from '../../hooks/use-review-data'
import {
  findFlatLayer,
  layerFocus,
  layerVerdictKey,
  resolveLayerFiles,
  stepLayer,
  type FlatLayer,
  type LayerRef,
} from '../../lib/walkthrough'
import { useAppStore } from '../../stores/app-store'
import { EmptyState } from '../ui/EmptyState'
import { icons } from '../ui/icons'
import { Button } from '../ui/Button'
import { DiffView } from '../pr-detail/DiffView'
import { LayerContextBar } from '../pr-detail/LayerContextBar'
import { LayerVerdictBar } from './LayerVerdictBar'

/**
 * One walkthrough layer, the review's guided path (CodeRabbit's "Change
 * Stack"): where it sits (Layer i of n · cohort), its title and explanation,
 * one chip per file with its line ranges, the diff of the picked file
 * showing only the lines the layer covers (or the whole file) with its
 * inline threads, and the verdict bar. J / K move between layers.
 */
export function LayerView(): React.JSX.Element {
  const { t } = useTranslation()
  const { flatLayers, walkthrough } = useReviewAnalysis()
  const activeLayer = useAppStore((s) => s.activeLayer)
  const entry = findFlatLayer(flatLayers, activeLayer)

  if (!entry) {
    const waiting =
      walkthrough.status === 'checking' ||
      walkthrough.status === 'analyzing' ||
      walkthrough.status === 'streaming'
    return (
      <EmptyState
        loading={waiting}
        icon={icons.walkthrough}
        title={waiting ? t('prDetail.layers.analyzing') : t('reviewLayout.layer.missing')}
        hint={waiting ? undefined : t('reviewLayout.layer.missingHint')}
      />
    )
  }
  return <LayerBody key={layerVerdictKey(entry.ref)} entry={entry} />
}

function LayerBody({ entry }: { entry: FlatLayer }): React.JSX.Element {
  const { t } = useTranslation()
  const { flatLayers } = useReviewAnalysis()
  const { pr, files, threads, reloadThreads } = useReviewData()
  const selectedFilePath = useAppStore((s) => s.selectedFilePath)
  const setSelectedFilePath = useAppStore((s) => s.setSelectedFilePath)
  const openLayer = useAppStore((s) => s.openLayer)
  const diffViewMode = useAppStore((s) => s.diffViewMode)
  const setDiffViewMode = useAppStore((s) => s.setDiffViewMode)
  const wordWrap = useAppStore((s) => s.wordWrap)
  const toggleWordWrap = useAppStore((s) => s.toggleWordWrap)
  const linesOnly = useAppStore((s) => s.layerLinesOnly)
  const setLinesOnly = useAppStore((s) => s.setLayerLinesOnly)
  const token = useAppStore((s) => s.layerPickToken)
  const reviewKey = prKey(pr.repo, pr.number)
  const verdicts = useAppStore((s) => s.layerVerdicts[reviewKey])
  const setLayerVerdict = useAppStore((s) => s.setLayerVerdict)

  const resolved = useMemo(() => resolveLayerFiles(entry.layer, files), [entry.layer, files])
  const layerFiles = useMemo(
    () =>
      resolved.known.flatMap((ref) => {
        const file = files.find((f) => f.path === ref.path)
        return file ? [{ ref, file }] : []
      }),
    [resolved, files],
  )
  // The picked file when it belongs to the layer, else the layer's first.
  const current =
    layerFiles.find(({ file }) => file.path === selectedFilePath) ?? layerFiles[0] ?? null
  const focusBase = useMemo(
    () => (current ? layerFocus(current.ref, current.file) : null),
    [current],
  )
  const focus = focusBase ? { ...focusBase, token } : undefined
  const hasRanges = (current?.ref.ranges.length ?? 0) > 0

  const go = (ref: LayerRef | null): (() => void) | null => {
    if (!ref) return null
    return () => {
      const target = findFlatLayer(flatLayers, ref)
      const first = target ? (resolveLayerFiles(target.layer, files).known[0]?.path ?? null) : null
      openLayer(ref, first)
    }
  }
  const previous = go(stepLayer(flatLayers, entry.ref, -1))
  const next = go(stepLayer(flatLayers, entry.ref, 1))
  const layerKey = layerVerdictKey(entry.ref)
  const judged = flatLayers.filter((item) => verdicts?.[layerVerdictKey(item.ref)]).length

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="layer-view">
      <LayerContextBar
        entry={entry}
        total={flatLayers.length}
        files={layerFiles}
        unknownPaths={resolved.unknownPaths}
        selectedPath={current?.file.path ?? ''}
        onSelectFile={setSelectedFilePath}
        onPrevious={previous}
        onNext={next}
      />
      {current ? (
        <>
          {hasRanges && (
            <div
              className="flex shrink-0 items-center gap-1.5 border-b border-border bg-panel/60 px-3 py-1 text-xs text-muted"
              data-testid="layer-lines-bar"
              data-lines-only={linesOnly}
            >
              <span className="min-w-0 truncate">
                {linesOnly ? t('reviewLayout.layer.linesOnly') : t('reviewLayout.layer.wholeFile')}
              </span>
              <span aria-hidden>·</span>
              <Button
                variant="link"
                size="xs"
                onClick={() => setLinesOnly(!linesOnly)}
                data-testid="layer-lines-toggle"
              >
                {linesOnly ? t('reviewLayout.layer.showWholeFile') : t('reviewLayout.layer.showLayerLines')}
              </Button>
            </div>
          )}
          <LayerDiff
            file={current.file}
            focus={focus}
            linesOnly={linesOnly}
            mode={diffViewMode}
            onModeChange={setDiffViewMode}
            wordWrap={wordWrap}
            onToggleWordWrap={toggleWordWrap}
            threads={threads}
            reloadThreads={reloadThreads}
          />
        </>
      ) : (
        <p className="p-4 text-sm text-muted">{t('reviewLayout.layer.noFiles')}</p>
      )}
      <LayerVerdictBar
        verdict={verdicts?.[layerKey] ?? null}
        onVerdict={(verdict) => setLayerVerdict(reviewKey, layerKey, verdict)}
        onNext={next}
        judged={judged}
        total={flatLayers.length}
      />
    </div>
  )
}

function LayerDiff({
  file,
  focus,
  linesOnly,
  ...rest
}: {
  file: DiffFile
  focus: Parameters<typeof DiffView>[0]['layerFocus']
  linesOnly: boolean
  mode: Parameters<typeof DiffView>[0]['mode']
  onModeChange: Parameters<typeof DiffView>[0]['onModeChange']
  wordWrap: boolean
  onToggleWordWrap: () => void
  threads: Parameters<typeof DiffView>[0]['threads']
  reloadThreads: Parameters<typeof DiffView>[0]['reloadThreads']
}): React.JSX.Element {
  const { pr } = useReviewData()
  return (
    <DiffView
      key={file.path}
      file={file}
      repo={pr.repo}
      number={pr.number}
      layerFocus={focus}
      linesOnly={linesOnly}
      {...rest}
    />
  )
}

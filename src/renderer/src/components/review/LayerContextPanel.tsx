import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { prKey } from '../../../../shared/scm'
import { useReviewAnalysis } from '../../hooks/use-review-analysis'
import { useReviewData } from '../../hooks/use-review-data'
import { explanationParts } from '../../lib/markdown-parts'
import { findFlatLayer, layerThreads, type FlatLayer } from '../../lib/walkthrough'
import { layerReference } from './references'
import { useAppStore } from '../../stores/app-store'
import { useChatStore } from '../../stores/chat-store'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { icons } from '../ui/icons'
import { Markdown } from '../ui/Markdown'
import { TextArea } from '../ui/TextArea'
import { ThreadCard } from '../pr-detail/ThreadCard'

/**
 * "This layer" in the context panel, next to the layer view: the layer's
 * explanation broken into its parts, the threads on its lines (reply, set
 * their status, add them to the AI context), and an "Ask about this layer"
 * box that sends the question to Ask AI with the layer named.
 */
export function LayerContextPanel(): React.JSX.Element {
  const { t } = useTranslation()
  const { flatLayers } = useReviewAnalysis()
  const activeLayer = useAppStore((s) => s.activeLayer)
  const entry = findFlatLayer(flatLayers, activeLayer)
  if (!entry) {
    return <p className="p-3 text-xs text-muted">{t('reviewLayout.layer.missing')}</p>
  }
  return <LayerContext key={entry.index} entry={entry} total={flatLayers.length} />
}

function LayerContext({ entry, total }: { entry: FlatLayer; total: number }): React.JSX.Element {
  const { t } = useTranslation()
  const { pr, threads, files } = useReviewData()
  const openLineThread = useAppStore((s) => s.openLineThread)
  const setContextPanelMode = useAppStore((s) => s.setContextPanelMode)
  const setDraftText = useChatStore((s) => s.setDraftText)
  const send = useChatStore((s) => s.send)
  const [question, setQuestion] = useState('')
  const parts = useMemo(() => explanationParts(entry.layer.markdown), [entry.layer.markdown])
  const onLayer = useMemo(() => layerThreads(entry.layer, threads), [entry.layer, threads])
  const key = prKey(pr.repo, pr.number)

  function ask(): void {
    const text = question.trim()
    if (!text) return
    setDraftText(key, layerReference(entry, t) + '\n\n' + text)
    setQuestion('')
    setContextPanelMode('ask')
    void send(pr.repo, pr.number)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="layer-context-panel">
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <p className="text-[11px] font-medium text-muted tabular-nums">
          {t('prDetail.layers.layerOf', { index: entry.index + 1, total })}
          {entry.cohortTitle ? ' · ' + entry.cohortTitle : ''}
        </p>
        <h3 className="pb-2 text-sm font-semibold text-text">{entry.layer.title}</h3>

        {parts.length > 0 && (
          <section aria-label={t('reviewLayout.context.explanation')} className="mb-3">
            <ol className="flex flex-col gap-1.5">
              {parts.map((part, index) => (
                <li
                  key={index}
                  className="flex gap-2 rounded-md border border-border bg-bg px-2.5 py-1.5 text-xs"
                  data-testid="layer-part"
                >
                  {parts.length > 1 && (
                    <span className="shrink-0 font-semibold text-muted tabular-nums">{index + 1}</span>
                  )}
                  <span className="min-w-0 flex-1 text-text">
                    <Markdown content={part} images={false} />
                  </span>
                </li>
              ))}
            </ol>
          </section>
        )}

        <section aria-label={t('reviewLayout.context.threads')} className="flex flex-col gap-2">
          <h4 className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">
            <Icon icon={icons.threads} size="xs" />
            {t('reviewLayout.context.threadsCount', { count: onLayer.length })}
          </h4>
          {onLayer.length === 0 ? (
            <p className="text-xs text-muted">{t('reviewLayout.context.noThreads')}</p>
          ) : (
            onLayer.map((thread) => (
              <ThreadCard
                key={thread.id}
                thread={thread}
                showExcerpt
                onNavigateToLine={
                  thread.path && files.some((file) => file.path === thread.path)
                    ? () => openLineThread(thread.path!, thread.line ?? 0, thread.id)
                    : undefined
                }
              />
            ))
          )}
        </section>
      </div>
      <form
        className="flex shrink-0 flex-col gap-1.5 border-t border-border p-2"
        onSubmit={(event) => {
          event.preventDefault()
          ask()
        }}
        data-testid="ask-layer"
      >
        <TextArea
          rows={2}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              ask()
            }
          }}
          placeholder={t('reviewLayout.context.askLayerPlaceholder')}
          aria-label={t('reviewLayout.context.askLayer')}
          className="resize-none"
        />
        <Button
          type="submit"
          variant="primary"
          size="xs"
          className="self-end"
          disabled={question.trim().length === 0}
          icon={<Icon icon={icons.ai} size="xs" />}
        >
          {t('reviewLayout.context.askLayer')}
        </Button>
      </form>
    </div>
  )
}

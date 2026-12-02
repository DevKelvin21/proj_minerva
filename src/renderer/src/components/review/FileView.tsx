import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useReviewData } from '../../hooks/use-review-data'
import { truncatedFilesMessage } from '../../lib/scm-labels'
import { useAppStore } from '../../stores/app-store'
import { Callout } from '../ui/Callout'
import { InlineError } from '../ui/InlineError'
import { DiffView } from '../pr-detail/DiffView'

/**
 * One file's full diff (the navigator's Files mode, a `path:line` link, a
 * chat chip): the file header with its View menu (split / unified / wrap),
 * then the diff with its gutter actions, line comments and "add to AI
 * context". The first file shows when nothing is picked yet.
 */
export function FileView(): React.JSX.Element {
  const { t } = useTranslation()
  const { pr, files, filesLoading: loading, filesError: error, threads, reloadThreads } = useReviewData()
  const selectedFilePath = useAppStore((s) => s.selectedFilePath)
  const setSelectedFilePath = useAppStore((s) => s.setSelectedFilePath)
  const diffViewMode = useAppStore((s) => s.diffViewMode)
  const setDiffViewMode = useAppStore((s) => s.setDiffViewMode)
  const wordWrap = useAppStore((s) => s.wordWrap)
  const toggleWordWrap = useAppStore((s) => s.toggleWordWrap)

  // Picks the first file when the files land (or when the picked one is not
  // in the list). A jump from the chat to a removed line of a renamed file
  // names its OLD path: that is the renamed file.
  useEffect(() => {
    if (files.length === 0) return
    const stillExists = selectedFilePath && files.some((f) => f.path === selectedFilePath)
    if (stillExists) return
    const renamed = selectedFilePath
      ? files.find((f) => f.previousPath === selectedFilePath)
      : undefined
    setSelectedFilePath((renamed ?? files[0]).path)
  }, [files, selectedFilePath, setSelectedFilePath])

  if (error) {
    return <InlineError className="p-4" message={t('prDetail.files.loadError', { error })} />
  }
  if (loading) return <p className="p-4 text-sm text-muted">{t('prDetail.files.loading')}</p>
  if (files.length === 0) return <p className="p-4 text-sm text-muted">{t('prDetail.files.empty')}</p>

  const selectedFile =
    files.find((f) => f.path === selectedFilePath) ??
    files.find((f) => f.previousPath === selectedFilePath) ??
    files[0]

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="file-view">
      {pr.filesTruncated === true && (
        <Callout
          tone="warning"
          variant="strip"
          role="status"
          data-testid="files-truncated-banner"
          className="shrink-0 border-b border-border"
        >
          {truncatedFilesMessage(files.length, pr.changedFiles, pr.repo.provider, t)}
        </Callout>
      )}
      <DiffView
        key={selectedFile.path}
        file={selectedFile}
        mode={diffViewMode}
        onModeChange={setDiffViewMode}
        wordWrap={wordWrap}
        onToggleWordWrap={toggleWordWrap}
        repo={pr.repo}
        number={pr.number}
        threads={threads}
        reloadThreads={reloadThreads}
      />
    </div>
  )
}

import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '../ui/Icon'
import { icons } from '../ui/icons'
import type { DiffFile } from '../../../../shared/types'
import type { FileTreeMode } from '../../stores/app-store'
import { buildFileTree } from '../../lib/file-tree'
import { IconButton } from '../ui/IconButton'
import { FileRow } from '../ui/FileRow'
import { FileStatusIcon } from './FileStatusIcon'
import { FileTreeNode } from './FileTreeNode'
import { moveFocusInList } from '../review/nav-keys'

interface FileTreeProps {
  files: DiffFile[]
  mode: FileTreeMode
  onModeChange: (mode: FileTreeMode) => void
  /** The file on screen (`null` = none: another view is in the center). */
  selectedPath: string | null
  onSelectFile: (path: string) => void
}

/**
 * The review navigator's Files mode: "N files", a tree / list toggle, and
 * the changed files as a folder tree or a flat list, each with its status
 * icon and +/- counts. Fills its column (the navigator scrolls it).
 */
export function FileTree({
  files,
  mode,
  onModeChange,
  selectedPath,
  onSelectFile,
}: FileTreeProps): React.JSX.Element {
  const { t } = useTranslation()
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(new Set())

  const tree = useMemo(() => buildFileTree(files), [files])
  const sortedFlatFiles = useMemo(
    () => [...files].sort((a, b) => a.path.localeCompare(b.path)),
    [files],
  )

  function toggleFolder(path: string): void {
    setCollapsedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="file-tree">
      <div className="flex shrink-0 items-center justify-between gap-1 px-2 py-1">
        <span className="px-1 text-xs font-medium text-muted">
          {t('prDetail.fileTree.fileCount', { count: files.length })}
        </span>
        <div className="flex gap-0.5">
          <IconButton
            size="sm"
            icon={<Icon icon={icons.treeView} size="sm" />}
            label={t('prDetail.fileTree.treeView')}
            active={mode === 'tree'}
            onClick={() => onModeChange('tree')}
          />
          <IconButton
            size="sm"
            icon={<Icon icon={icons.listView} size="sm" />}
            label={t('prDetail.fileTree.listView')}
            active={mode === 'list'}
            onClick={() => onModeChange('list')}
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-1" onKeyDown={moveFocusInList}>
        {mode === 'tree' ? (
          <ul>
            {tree.map((node) => (
              <FileTreeNode
                key={node.path}
                node={node}
                depth={0}
                selectedPath={selectedPath}
                collapsedFolders={collapsedFolders}
                onSelectFile={onSelectFile}
                onToggleFolder={toggleFolder}
              />
            ))}
          </ul>
        ) : (
          <ul>
            {sortedFlatFiles.map((file) => (
              <li key={file.path}>
                <FileRow
                  icon={<FileStatusIcon status={file.status} />}
                  name={file.path}
                  path={file.path}
                  additions={file.additions}
                  deletions={file.deletions}
                  selected={file.path === selectedPath}
                  onSelect={() => onSelectFile(file.path)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

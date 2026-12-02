import { useAppStore } from '../../stores/app-store'
import { OverviewView } from './OverviewView'
import { ConversationView } from './ConversationView'
import { LayerView } from './LayerView'
import { FileView } from './FileView'
import { SectionView } from './SectionView'

/**
 * The review's center: ONE view at a time, the one the navigator (or a
 * link, a shortcut, the palette) picked. Each view owns its own scroll.
 */
export function ReviewCenter(): React.JSX.Element {
  const view = useAppStore((s) => s.reviewView)
  return (
    <main
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-bg"
      data-testid="review-center"
      data-view={view}
    >
      {view === 'overview' ? (
        <OverviewView />
      ) : view === 'conversation' ? (
        <ConversationView />
      ) : view === 'layer' ? (
        <LayerView />
      ) : view === 'file' ? (
        <FileView />
      ) : (
        <SectionView view={view} />
      )}
    </main>
  )
}

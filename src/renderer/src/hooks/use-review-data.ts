import { createContext, useContext } from 'react'
import type { CommentThread, DiffFile, PullRequestDetail } from '../../../shared/types'

/**
 * The PR under review as every review surface needs it (header, navigator,
 * center views, context panel): its detail, its comment threads and its
 * files, each asked of main ONCE per PR by `ReviewPane` and shared here.
 */
export interface ReviewData {
  pr: PullRequestDetail
  threads: CommentThread[]
  threadsLoading: boolean
  threadsError: string | null
  /** Asks main for the threads again; resolves with the fresh list. */
  reloadThreads: () => Promise<CommentThread[]>
  files: DiffFile[]
  filesLoading: boolean
  filesError: string | null
}

export const ReviewDataContext = createContext<ReviewData | null>(null)

export function useReviewData(): ReviewData {
  const value = useContext(ReviewDataContext)
  if (!value) throw new Error('useReviewData outside ReviewDataContext')
  return value
}

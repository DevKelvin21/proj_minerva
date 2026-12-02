import { useState } from 'react'
import type { PullRequestDetail } from '../../../shared/types'
import { describeMergeError, type MergeChoice, type MergeFailure } from '../lib/merge'
import { useAppStore } from '../stores/app-store'
import { useMergeOptions } from './use-merge-options'

export type MergeBusy = 'merge' | 'autoOn' | 'autoOff' | null

/** What the review header says after a write that changed the PR. */
export type MergeNoticeState =
  | { kind: 'merged'; branchDeleteFailed: boolean }
  | { kind: 'completing' }

export interface MergeControlState {
  options: ReturnType<typeof useMergeOptions>['options']
  loading: boolean
  error: string | null
  reload: () => void
  busy: MergeBusy
  failure: MergeFailure | null
  notice: MergeNoticeState | null
  run: (kind: Exclude<MergeBusy, null>, choice: MergeChoice | null) => Promise<void>
}

/**
 * The Merge control's state and its writes, wherever its panel is mounted
 * (the review header's "Submit review" popover): the merge options of the
 * open PR, the write in flight, the last refusal and the notice after a
 * merge. Every write goes through main, which re-checks the PR and asks with
 * a native dialog; nothing here writes on its own. `onDone` runs after a
 * write that went through (the popover closes), `onFailure` after a refusal
 * (the popover stays open to show it).
 *
 * Mounted per PR (the header is keyed by PR), so no state leaks to another PR.
 */
export function useMergeControl(
  pr: PullRequestDetail,
  { onDone, onFailure }: { onDone: () => void; onFailure: () => void },
): MergeControlState {
  const isOpen = pr.state === 'open'
  const { options, loading, error, reload } = useMergeOptions(pr.repo, pr.number, pr.headSha, isOpen)
  const [busy, setBusy] = useState<MergeBusy>(null)
  const [failure, setFailure] = useState<MergeFailure | null>(null)
  const [notice, setNotice] = useState<MergeNoticeState | null>(null)
  const bumpScmData = useAppStore((s) => s.bumpScmData)
  const replaceSelectedPr = useAppStore((s) => s.replaceSelectedPr)

  async function run(kind: Exclude<MergeBusy, null>, choice: MergeChoice | null): Promise<void> {
    setBusy(kind)
    setFailure(null)
    try {
      if (kind === 'merge' && choice) {
        const result = await window.minerva.scm.merge({
          repo: pr.repo,
          number: pr.number,
          expectedHeadSha: pr.headSha,
          ...choice,
        })
        if (result.outcome === 'cancelled') return
        onDone()
        setNotice(
          result.outcome === 'merged'
            ? { kind: 'merged', branchDeleteFailed: result.branchDeleteFailed === true }
            : { kind: 'completing' },
        )
        replaceSelectedPr(result.pr)
      } else {
        const result =
          kind === 'autoOn' && choice
            ? await window.minerva.scm.setAutoMerge({
                repo: pr.repo,
                number: pr.number,
                enable: true,
                expectedHeadSha: pr.headSha,
                ...choice,
              })
            : await window.minerva.scm.setAutoMerge({ repo: pr.repo, number: pr.number, enable: false })
        if (result.outcome === 'cancelled') return
        // The trigger now says the new state; the popover has done its job.
        onDone()
        replaceSelectedPr(result.pr)
      }
      bumpScmData()
    } catch (err: unknown) {
      const described = describeMergeError(err)
      setFailure(described)
      onFailure()
      if (described.shouldRefresh) bumpScmData()
    } finally {
      setBusy(null)
    }
  }

  return { options, loading, error, reload, busy, failure, notice, run }
}

import { useEffect, useState } from 'react'
import type { ScmAuthStatus, ScmProviderId } from '../../../shared/scm'
import { useAppStore } from '../stores/app-store'
import { errorText } from '../lib/error-text'

const POLL_INTERVAL_MS = 3000

function toErrorMessage(error: unknown): string {
  return errorText(error)
}

/** A provider that is configured but not ready yet: keep polling until it signs in. */
function isWaitingForSession(status: ScmAuthStatus | undefined): boolean {
  return status !== undefined && status.state !== 'signed_in' && status.state !== 'disabled'
}

/** Stable string of the states worth polling for, so the effect only re-runs when they change. */
function pollKey(statuses: Record<ScmProviderId, ScmAuthStatus> | null): string {
  if (statuses === null) return ''
  return Object.values(statuses)
    .filter(isWaitingForSession)
    .map((status) => status.provider + ':' + status.state)
    .join(',')
}

/**
 * One `scm:getAuthStatus` in flight at a time, shared by every mounted hook:
 * the title bar alone mounts two (`ScmAttentionChips`, `AccountsMenu`) and
 * Settings two more, and each used to ask on mount and run its own 3 s poll.
 */
let inFlight: Promise<Record<ScmProviderId, ScmAuthStatus>> | null = null

function fetchAuthStatus(): Promise<Record<ScmProviderId, ScmAuthStatus>> {
  if (!inFlight) {
    inFlight = window.minerva.scm.getAuthStatus().finally(() => {
      inFlight = null
    })
  }
  return inFlight
}

/** The single poll timer and the mounted hooks that want it (each gets the poll's errors). */
let pollTimer: ReturnType<typeof setInterval> | null = null
const pollErrorListeners = new Set<(message: string) => void>()

function pollTick(): void {
  void fetchAuthStatus()
    .then((next) => useAppStore.getState().setScmAuth(next))
    .catch((err: unknown) => {
      const message = toErrorMessage(err)
      for (const listener of pollErrorListeners) listener(message)
    })
}

function startSharedPoll(onError: (message: string) => void): () => void {
  pollErrorListeners.add(onError)
  if (pollTimer === null) pollTimer = setInterval(pollTick, POLL_INTERVAL_MS)
  return () => {
    pollErrorListeners.delete(onError)
    if (pollErrorListeners.size === 0 && pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }
}

interface UseScmAuthResult {
  /** `null` until the first `scm:getAuthStatus` answers. */
  statuses: Record<ScmProviderId, ScmAuthStatus> | null
  error: string | null
}

/**
 * Per-provider SCM auth status via `scm:getAuthStatus`. Lives in the store
 * (`scmAuth`) because several consumers (TitleBar, Sidebar, Settings, data
 * hooks) must see the SAME transition — `usePullRequests` refetches when it
 * changes.
 *
 * Polling is declarative: while any configured provider is not signed in
 * (`gh` missing or without a session), ONE shared interval re-asks every
 * `POLL_INTERVAL_MS`, so running `gh auth login` in a terminal shows up on
 * its own (plus the 5s probe TTL in main). Account switches don't depend on
 * this: `useSettings().setGithubAccount` pushes a fresh status right away.
 */
export function useScmAuth(): UseScmAuthResult {
  const statuses = useAppStore((s) => s.scmAuth)
  const setStatuses = useAppStore((s) => s.setScmAuth)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchAuthStatus()
      .then((result) => {
        if (!cancelled) setStatuses(result)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(toErrorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [setStatuses])

  const key = pollKey(statuses)
  useEffect(() => {
    if (key === '') return undefined
    // Every instance reads the same store, so one timer serves them all; the
    // store write is shared too, and a tick that changes nothing is dropped
    // there (`setScmAuth`), so subscribers do not re-render every 3 s.
    return startSharedPoll(setError)
  }, [key])

  return { statuses, error }
}

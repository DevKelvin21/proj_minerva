import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { ScmAuthStatus, ScmProviderId } from '../../../shared/scm'

// The store reads persisted UI prefs from `window.localStorage` when created.
let useAppStore: typeof import('./app-store').useAppStore
beforeAll(async () => {
  const storage = new Map<string, string>()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  })
  ;({ useAppStore } = await import('./app-store'))
})

function statuses(login: string): Record<ScmProviderId, ScmAuthStatus> {
  return {
    github: { provider: 'github', state: 'signed_in', user: { login } },
    azure: { provider: 'azure', state: 'disabled' },
  } as Record<ScmProviderId, ScmAuthStatus>
}

describe('setScmAuth', () => {
  it('keeps the same object when a poll answers with an equal status', () => {
    useAppStore.getState().setScmAuth(statuses('mgarcia'))
    const first = useAppStore.getState().scmAuth
    useAppStore.getState().setScmAuth(statuses('mgarcia'))
    expect(useAppStore.getState().scmAuth).toBe(first)
  })

  it('stores a status that changed', () => {
    useAppStore.getState().setScmAuth(statuses('mgarcia'))
    useAppStore.getState().setScmAuth(statuses('jrivas'))
    expect(useAppStore.getState().scmAuth?.github.user?.login).toBe('jrivas')
  })
})

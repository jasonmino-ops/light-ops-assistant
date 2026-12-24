import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CredentialStore } from '../src/main/activation/credentialStore'
import { RetailCashDesktop } from '../src/main/local-engine/retailCashDesktop'

vi.mock('electron', () => ({ app: { getPath: () => '/unused-m1-profile' } }))
afterEach(() => vi.unstubAllGlobals())

describe('M1 cash and device authorization', () => {
  it.each([200, 401, 403, 503])('uses an anonymous reachability probe for status %i', async status => {
    const fetch = vi.fn(async () => new Response(null, { status }))
    vi.stubGlobal('fetch', fetch)
    const desk = new RetailCashDesktop('https://example.invalid', {} as CredentialStore)
    expect(await desk.isIssuerReachable()).toBe(status !== 503)
    expect(fetch).toHaveBeenCalledWith(new URL('https://example.invalid/api/desktop/device/status'),
      expect.objectContaining({ credentials: 'omit', redirect: 'error' }))
    const request = fetch.mock.calls[0] as unknown as [URL, RequestInit]
    expect(new Headers(request[1].headers).has('authorization')).toBe(false)
  })

  it('does not read the prior grant or open a ledger when metadata denies offline use', async () => {
    const store = { readMetadata: vi.fn(async () => ({ schemaVersion: 1, offlineBlocked: true })), readOfflineCredential: vi.fn() }
    const desk = new RetailCashDesktop('https://example.invalid', store as unknown as CredentialStore)
    expect(await desk.openOffline(vi.fn())).toBe(false)
    expect(store.readOfflineCredential).not.toHaveBeenCalled()
  })

  it('requires a committed credential before reading the enrolled cash bundle', async () => {
    const store = { readMetadata: vi.fn(async () => ({ schemaVersion: 1 })), readOfflineCredential: vi.fn(async () => null) }
    const desk = new RetailCashDesktop('https://example.invalid', store as unknown as CredentialStore)
    expect(await desk.openOffline(vi.fn())).toBe(false)
    expect(store.readOfflineCredential).toHaveBeenCalledOnce()
  })
})

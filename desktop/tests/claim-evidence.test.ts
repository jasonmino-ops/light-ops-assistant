import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClaimEvidence } from '../src/main/printing/claimEvidence'

const roots: string[] = []
afterEach(async () => { vi.restoreAllMocks(); for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true }) })
const scope = { tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a' }
const batch = { id: 'batch-a', controlPlaneId: 'plane-a', tenantId: 'tenant-a', storeId: 'store-a',
  ownerDeviceId: 'device-a', ownerEpoch: 1, stateVersion: 7, leaseId: 'lease-a', mode: 'V3_ACTIVE' as const,
  expiresAt: '2099-01-01T00:00:00Z', revokedAt: null, createdAt: '2026-11-30T00:00:00Z' }
async function harness() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'claim-facts-')); roots.push(root)
  return { root, evidence: new ClaimEvidence(root, scope) }
}
describe('claim diagnostic facts, not print states', () => {
  it('serializes concurrent facts with original batch identity and reopens without mutation', async () => {
    const { root, evidence } = await harness()
    await Promise.all(Array.from({ length: 20 }, (_, i) => evidence.append(batch, {
      kind: 'RECEIVE_ATTEMPT', attemptId: `attempt-${i}`, role: i % 2 ? 'KITCHEN' : 'FRONT',
    })))
    await evidence.drain()
    const before = await fs.readFile(evidence.file(scope, 'attempt-0'))
    const facts = await new ClaimEvidence(root, scope).read(scope)
    expect(facts).toHaveLength(20)
    expect(new Set(facts.map(f => f.attemptId))).toEqual(new Set(Array.from({ length: 20 }, (_, i) => `attempt-${i}`)))
    expect(facts.every(f => f.batchId === 'batch-a' && f.leaseId === 'lease-a' && f.ownerEpoch === 1)).toBe(true)
    expect(await fs.readFile(evidence.file(scope, 'attempt-0'))).toEqual(before)
  })
  it('keeps tenant/store/device evidence in distinct files and rejects an incorrect binding', async () => {
    const { root, evidence } = await harness()
    await evidence.append(batch, { kind: 'RECEIVE_ATTEMPT', attemptId: 'attempt-a', role: 'FRONT' })
    const other = { tenantId: 'tenant-b', storeId: 'store-b', deviceId: 'device-b' }
    const second = new ClaimEvidence(root, other)
    await second.append({ ...batch, tenantId: other.tenantId, storeId: other.storeId, ownerDeviceId: other.deviceId },
      { kind: 'RECEIVE_ATTEMPT', attemptId: 'attempt-b', role: 'KITCHEN' })
    expect(evidence.file(scope, 'attempt-a')).not.toBe(second.file(other, 'attempt-b'))
    await expect(evidence.read(other)).rejects.toThrow('IDENTITY_MISMATCH')
    expect((await second.read(other))[0].attemptId).toBe('attempt-b')
    expect((await evidence.read(scope))[0].attemptId).toBe('attempt-a')
  })
  it.each(['truncated', 'wrong-scope', 'schema'] as const)('preserves %s evidence and refuses to append or reset it', async kind => {
    const { root, evidence } = await harness()
    await evidence.append(batch, { kind: 'RECEIVE_ATTEMPT', attemptId: 'attempt-a', role: 'FRONT' })
    const file = evidence.file(scope, 'attempt-a'), text = await fs.readFile(file, 'utf8')
    const broken = kind === 'truncated' ? text.slice(0, -3)
      : text.replace(kind === 'schema' ? '"schemaVersion":1' : '"storeId":"store-a"', kind === 'schema' ? '"schemaVersion":2' : '"storeId":"store-b"')
    await fs.writeFile(file, broken)
    const reopened = new ClaimEvidence(root, scope)
    await expect(reopened.read(scope)).rejects.toThrow('CORRUPT')
    await expect(reopened.append(batch, { kind: 'RECEIVE_ATTEMPT', attemptId: 'attempt-a', role: 'FRONT' })).rejects.toThrow('UNAVAILABLE')
    expect(await fs.readFile(file, 'utf8')).toBe(broken)
  })
  it('does not persist arbitrary payload fields or error messages', async () => {
    const { evidence } = await harness()
    await expect(evidence.append(batch, { kind: 'RECEIVE_ATTEMPT', attemptId: 'attempt', role: 'FRONT',
      payload: 'PRIVATE', reason: 'private text' } as any)).rejects.toThrow('UNAVAILABLE')
    expect(await evidence.read(scope)).toEqual([])
  })
  it('does not accumulate normal empty polls or scan historical attempts for a new append', async () => {
    const { evidence } = await harness()
    await evidence.append(batch, { kind: 'RECEIVE_ATTEMPT', attemptId: 'historical', role: 'FRONT' })
    await evidence.append(batch, { kind: 'CLAIM_IDENTIFIED', attemptId: 'historical', role: 'FRONT', printJobId: 'old-job' })
    const before = await fs.readFile(evidence.file(scope, 'historical'))
    const read = vi.spyOn(fs, 'readFile')
    for (let i = 0; i < 30; i++) {
      const fact = { attemptId: `empty-${i}`, role: 'KITCHEN' as const }
      await evidence.append(batch, { ...fact, kind: 'RECEIVE_ATTEMPT' })
      await evidence.append(batch, { ...fact, kind: 'RECEIVE_EMPTY' })
      await evidence.discardEmpty(batch, fact.attemptId, fact.role)
    }
    expect(read.mock.calls.every(([file]) => String(file) !== evidence.file(scope, 'historical'))).toBe(true)
    expect(await fs.readFile(evidence.file(scope, 'historical'))).toEqual(before)
    expect(await fs.readdir(path.dirname(evidence.file(scope, 'historical')))).toEqual(['attempt-historical.jsonl'])
  })
  it.each(['identified', 'unknown', 'wrong-role', 'wrong-batch', 'contradictory-effect'] as const)('cannot discard %s evidence as an empty poll', async kind => {
    const { evidence } = await harness(), fact = { attemptId: 'attempt', role: 'FRONT' as const }
    await evidence.append(batch, { ...fact, kind: 'RECEIVE_ATTEMPT' })
    await evidence.append(batch, { ...fact, kind: kind === 'identified' ? 'CLAIM_IDENTIFIED'
      : kind === 'unknown' ? 'RECEIVE_UNCONFIRMED' : 'RECEIVE_EMPTY',
      ...(kind === 'identified' ? { printJobId: 'job-a' } : {}),
      ...(kind === 'contradictory-effect' ? { executionId: 'execution-a', ledgerState: 'CROSSING_UNKNOWN' } : {}) })
    const before = await fs.readFile(evidence.file(scope, fact.attemptId))
    await expect(evidence.discardEmpty(kind === 'wrong-batch' ? { ...batch, id: 'batch-other' } : batch,
      fact.attemptId, kind === 'wrong-role' ? 'KITCHEN' : 'FRONT')).rejects.toThrow('UNAVAILABLE')
    expect(await fs.readFile(evidence.file(scope, fact.attemptId))).toEqual(before)
  })
  it('does not substitute a new epoch or batch into an existing attempt', async () => {
    const { evidence } = await harness()
    await evidence.append(batch, { kind: 'RECEIVE_ATTEMPT', attemptId: 'attempt', role: 'FRONT' })
    await expect(evidence.append({ ...batch, id: 'new-batch', ownerEpoch: 2 },
      { kind: 'CLAIM_IDENTIFIED', attemptId: 'attempt', role: 'FRONT', printJobId: 'job' })).rejects.toThrow('UNAVAILABLE')
    expect((await evidence.read(scope))[0].batchId).toBe('batch-a')
  })
  it('uses safe Windows basenames even for reserved words and rejects path punctuation', async () => {
    const { evidence } = await harness()
    expect(path.basename(evidence.file(scope, 'CON'))).toBe('attempt-CON.jsonl')
    await expect(evidence.append(batch, { kind: 'RECEIVE_ATTEMPT', attemptId: 'a:b', role: 'FRONT' })).rejects.toThrow('UNAVAILABLE')
    expect(await evidence.read(scope)).toEqual([])
  })
  it('bounds a single attempt read without discarding oversized evidence', async () => {
    const { root, evidence } = await harness()
    await evidence.append(batch, { kind: 'RECEIVE_ATTEMPT', attemptId: 'large', role: 'FRONT' })
    const file = evidence.file(scope, 'large')
    await fs.writeFile(file, 'x'.repeat(70 * 1024))
    const read = vi.spyOn(fs, 'readFile')
    await expect(new ClaimEvidence(root, scope).append(batch,
      { kind: 'RECEIVE_UNCONFIRMED', attemptId: 'large', role: 'FRONT' })).rejects.toThrow('UNAVAILABLE')
    expect(read).not.toHaveBeenCalled()
    expect((await fs.stat(file)).size).toBe(70 * 1024)
  })
  it('fails a sync rather than claiming durable success and stops further writes', async () => {
    const { evidence } = await harness(), open = fs.open.bind(fs)
    let syncCalls = 0
    vi.spyOn(fs, 'open').mockImplementation(async (...args: Parameters<typeof fs.open>) => {
      const handle = await open(...args)
      if (String(args[0]).endsWith('.jsonl')) vi.spyOn(handle, 'sync').mockImplementation(async () => {
        syncCalls++; throw new Error('SYNTHETIC_FSYNC_FAILURE')
      })
      return handle
    })
    await expect(evidence.append(batch, { kind: 'RECEIVE_ATTEMPT', attemptId: 'attempt', role: 'FRONT' })).rejects.toThrow('UNAVAILABLE')
    await expect(evidence.append(batch, { kind: 'RECEIVE_ATTEMPT', attemptId: 'another', role: 'FRONT' })).rejects.toThrow('UNAVAILABLE')
    expect(syncCalls).toBe(1)
    await evidence.drain()
  })
})

import { describe, expect, it } from 'vitest'
import { RetailCashClock } from '../src/main/local-engine/retailCashClock'

describe('M1 sealed clock continuity', () => {
  const anchor = { serverTime: 1_800_000_000_000, observedWall: 123_000, seenFloor: 1_800_000_000_000 }

  it('carries forward the signed offset and detects rollback across a clean process restart', () => {
    let wall = anchor.observedWall
    let tick = 0
    const clock = new RetailCashClock(anchor, () => wall, () => tick)
    wall += 50_000
    tick += 50_000
    const sealed = clock.advance(clock.read())
    expect(sealed.seenFloor).toBe(anchor.serverTime + 50_000)
    expect(new RetailCashClock(sealed, () => wall, () => 0).read()).toBe(sealed.seenFloor)
    wall -= 1
    expect(() => new RetailCashClock(sealed, () => wall, () => 0).read()).toThrow('M1_CASH_CLOCK_UNTRUSTED')
  })

  it('rejects leaps away from the in-process monotonic clock and invalid archived floors', () => {
    let wall = anchor.observedWall
    const clock = new RetailCashClock(anchor, () => wall, () => 0)
    wall += 130_000
    expect(() => clock.read()).toThrow('M1_CASH_CLOCK_UNTRUSTED')
    expect(() => new RetailCashClock({ ...anchor, seenFloor: anchor.serverTime - 1 }, () => wall, () => 0).read())
      .toThrow('M1_CASH_CLOCK_UNTRUSTED')
  })
})

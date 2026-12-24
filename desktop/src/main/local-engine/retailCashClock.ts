export type RetailClockAnchor = Readonly<{ serverTime: number; observedWall: number; seenFloor: number }>
const toleranceMs = 120_000

// OS wall time on a new process must continue the sealed server anchor. Inside
// a process the clock cannot move backwards or drift away from the monotonic counter.
export class RetailCashClock {
  private readonly openingWall: number
  private readonly openingTick: number

  constructor(
    private anchor: RetailClockAnchor,
    private readonly wall = Date.now,
    private readonly tick = () => performance.now(),
  ) {
    this.openingWall = wall()
    this.openingTick = tick()
  }

  read(): number {
    const wall = this.wall()
    const elapsed = this.tick() - this.openingTick
    const observed = this.anchor.serverTime + this.openingWall - this.anchor.observedWall + Math.floor(elapsed)
    if (!Number.isSafeInteger(this.anchor.serverTime) || !Number.isSafeInteger(this.anchor.observedWall) ||
        !Number.isSafeInteger(this.anchor.seenFloor) || this.anchor.serverTime <= 0 ||
        this.anchor.seenFloor < this.anchor.serverTime || !Number.isSafeInteger(observed) ||
        wall < this.anchor.observedWall || !Number.isFinite(elapsed) || elapsed < 0 ||
        Math.abs((wall - this.openingWall) - elapsed) > toleranceMs || observed < this.anchor.seenFloor) {
      throw new Error('M1_CASH_CLOCK_UNTRUSTED')
    }
    return observed
  }

  advance(now: number): RetailClockAnchor {
    if (now < this.anchor.seenFloor) throw new Error('M1_CASH_CLOCK_UNTRUSTED')
    this.anchor = { ...this.anchor, seenFloor: now }
    return this.anchor
  }
}

export type BillOffer = { mode: 'RATE' | 'AMOUNT'; value: string }
export type BillQuote = { grossCents: number; discountCents: number; dueCents: number }
export type AppliedBillOffer = BillOffer & BillQuote

export function moneyCents(value: string): number | null {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function centsText(cents: number): string {
  return (cents / 100).toFixed(2)
}

export function quoteBill(grossCents: number, offer?: BillOffer | null): BillQuote | null {
  if (!Number.isSafeInteger(grossCents) || grossCents < 0 || grossCents > 999_999_999_999) return null
  if (!offer) return { grossCents, discountCents: 0, dueCents: grossCents }
  const value = moneyCents(offer.value)
  if (value === null || value <= 0 || (offer.mode === 'RATE' && value > 10_000)) return null
  const dueCents = offer.mode === 'AMOUNT'
    ? value
    : Number((BigInt(grossCents) * BigInt(value) + BigInt(5_000)) / BigInt(10_000))
  if (dueCents <= 0 || dueCents > grossCents) return null
  return { grossCents, discountCents: grossCents - dueCents, dueCents }
}

export function allocateNet(
  lines: readonly { id: string; grossCents: number }[],
  quote: BillQuote,
): Map<string, number> {
  if (quote.grossCents <= 0 || quote.dueCents <= 0
    || lines.some(line => line.grossCents < 0 || !Number.isSafeInteger(line.grossCents))
    || new Set(lines.map(line => line.id)).size !== lines.length
    || lines.reduce((total, line) => total + line.grossCents, 0) !== quote.grossCents) {
    throw new Error('INVALID_DINING_ALLOCATION')
  }
  const denominator = BigInt(quote.grossCents)
  let unallocated = quote.dueCents
  const shares = lines.map(line => {
    const numerator = BigInt(line.grossCents) * BigInt(quote.dueCents)
    const cents = Number(numerator / denominator)
    unallocated -= cents
    return { id: line.id, cents, remainder: numerator % denominator }
  })
  shares.sort((a, b) => a.remainder === b.remainder
    ? (a.id < b.id ? -1 : 1)
    : (a.remainder > b.remainder ? -1 : 1))
  return new Map(shares.map((share, index) => [share.id, share.cents + (index < unallocated ? 1 : 0)]))
}

export function cappedRefundCents(
  lineNetCents: number,
  soldHundredths: number,
  refundedHundredths: number,
  refundedCents: number,
  requestHundredths: number,
): number | null {
  if (![lineNetCents, soldHundredths, refundedHundredths, refundedCents, requestHundredths].every(Number.isSafeInteger)
    || lineNetCents < 0 || soldHundredths <= 0 || refundedHundredths < 0 || refundedCents < 0
    || requestHundredths <= 0 || refundedHundredths + requestHundredths > soldHundredths) return null
  const denominator = BigInt(soldHundredths)
  const numerator = BigInt(lineNetCents) * BigInt(refundedHundredths + requestHundredths)
  const amount = Number((numerator + denominator / BigInt(2)) / denominator) - refundedCents
  return amount < 0 || refundedCents + amount > lineNetCents ? null : amount
}

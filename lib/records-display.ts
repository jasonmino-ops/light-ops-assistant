type RecordLine = { diningMealId?: string }

// The API cursor still counts raw rows. In a history view, replace those rows
// with the complete visible part of each settled dining order on this page.
export function displayRecordLines<T extends RecordLine>(
  lines: T[],
  diningOrderRows?: Record<string, T[]>,
): T[] {
  if (!diningOrderRows) return lines
  const seen = new Set<string>()
  return lines.flatMap(row => {
    const mealId = row.diningMealId
    if (!mealId || !Object.hasOwn(diningOrderRows, mealId)) return [row]
    if (seen.has(mealId)) return []
    seen.add(mealId)
    return diningOrderRows[mealId]
  })
}

// Reporting reads carry the paid amount only when the caller can see the whole
// meal. Count each payment once even when multiple rows share its reference.
export function confirmedRecordAmounts<T extends {
  diningMealId?: string
  confirmedDiningPayment?: number
  paymentStatus?: string | null
  lineAmount: number
}>(rows: T[]): T[] {
  const seen = new Set<string>()
  return rows.flatMap(row => {
    if (row.paymentStatus === 'UNKNOWN') return []
    const { diningMealId, confirmedDiningPayment } = row
    if (!diningMealId || typeof confirmedDiningPayment !== 'number') return [row]
    if (seen.has(diningMealId)) return []
    seen.add(diningMealId)
    return [{ ...row, lineAmount: confirmedDiningPayment }]
  })
}

import { Prisma } from '@prisma/client'

export const DINING_DISPLAY_TIMEOUT_MS = 10 * 60 * 1000

export function ordinaryDisplayWritable(now: Date): Prisma.PosSessionWhereInput {
  return { OR: [
    { diningProjection: { equals: Prisma.DbNull } },
    { status: { notIn: ['DRAFT', 'AWAITING_PAYMENT'] } },
    { updatedAt: { lte: new Date(now.getTime() - DINING_DISPLAY_TIMEOUT_MS) } },
  ] }
}

export function diningDisplayFields(value: Prisma.JsonValue | null) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || typeof value.billNo !== 'string' || typeof value.version !== 'number') return {}
  return { diningBillNo: value.billNo, diningVersion: value.version }
}

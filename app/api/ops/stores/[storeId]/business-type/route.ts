/**
 * /api/ops/stores/[storeId]/business-type — 运营后台管理门店商户类别
 *
 * GET  安全预检：返回当前类别以及是否允许变更（只读）。权限：OPS_ADMIN 及以上。
 * POST 变更类别。Body: { to, expectedFrom, reason, confirmStoreCode }
 *      权限：数据库中真实存在且 ACTIVE 的 OPS_ADMIN / SUPER_ADMIN（不接受 legacy 运营身份），
 *      保证审计记录能落到具体的人。
 *
 * 只对“尚未营业”的门店开放，规则见 lib/ops-business-type.ts。
 */
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { checkOpsAuthContext, getFkBackedOpsAdminIdentity, hasOpsRole } from '@/lib/ops-auth'
import {
  BusinessTypeChangeError,
  changeStoreBusinessType,
  preflightBusinessTypeChange,
} from '@/lib/ops-business-type'

type Params = { params: Promise<{ storeId: string }> }

export async function GET(req: NextRequest, { params }: Params) {
  const ops = await checkOpsAuthContext(req)
  if (!ops || !hasOpsRole(ops.role, 'OPS_ADMIN')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 })
  }
  const { storeId } = await params
  const store = await prisma.store.findUnique({
    where: { id: storeId },
    select: { id: true, tenantId: true, code: true, name: true, businessType: true },
  })
  if (!store) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 })

  try {
    const preflight = await prisma.$transaction((tx) =>
      preflightBusinessTypeChange(tx, { tenantId: store.tenantId, storeId: store.id }))
    return NextResponse.json({
      storeId: store.id, storeCode: store.code, storeName: store.name,
      businessType: store.businessType, ...preflight,
    })
  } catch (error) {
    // 预检自身失败 = 无法确认 → 按不允许返回，而不是 500 后让前端自行猜测。
    console.error('[ops/business-type] preflight failed', error instanceof Error ? error.name : 'UNKNOWN')
    return NextResponse.json({
      storeId: store.id, storeCode: store.code, storeName: store.name,
      businessType: store.businessType,
      allowed: false, blockers: ['CHECK_FAILED_UNKNOWN'], unknownChecks: ['preflight'],
    })
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  const admin = await getFkBackedOpsAdminIdentity(req, 'OPS_ADMIN')
  if (!admin) return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 })

  const { storeId } = await params
  const body = await req.json().catch(() => null) as {
    to?: unknown; expectedFrom?: unknown; reason?: unknown; confirmStoreCode?: unknown
  } | null
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 })
  }

  try {
    const result = await prisma.$transaction((tx) => changeStoreBusinessType(tx, {
      storeId,
      to: body.to,
      expectedFrom: body.expectedFrom,
      reason: body.reason,
      confirmStoreCode: body.confirmStoreCode,
      actor: { opsAdminId: admin.id, opsAdminName: admin.name, opsRole: admin.role },
    }))
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    if (error instanceof BusinessTypeChangeError) {
      return NextResponse.json({ error: error.code, ...(error.details ?? {}) }, { status: error.status })
    }
    console.error('[ops/business-type] change failed', error instanceof Error ? error.name : 'UNKNOWN')
    return NextResponse.json({ error: 'BUSINESS_TYPE_CHANGE_FAILED' }, { status: 500 })
  }
}

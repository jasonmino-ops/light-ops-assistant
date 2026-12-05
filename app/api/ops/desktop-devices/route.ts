/**
 * GET /api/ops/desktop-devices — ES-RELEASE-MANAGEMENT-01 P2 ③
 *
 * Ops（OPS_ADMIN 及以上）跨租户只读列出 Desktop 设备及其终端上报的运行版本
 * （desktopVersion / providerVersion / addonVersion / versionReportedAt）。
 * null 表示该设备从未上报（旧版本 Desktop），由页面显示为 UNKNOWN。
 * 不读写门店类别字段，不做任何写操作，不下发任何指令。
 */

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { checkOpsAuth, hasOpsRole } from '@/lib/ops-auth'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const STORE_CODE_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const MAX_DEVICES = 500

export type OpsDesktopDeviceRow = {
  deviceId: string
  status: string
  storeCode: string
  storeName: string
  tenantName: string
  desktopVersion: string | null
  providerVersion: string | null
  addonVersion: string | null
  versionReportedAt: string | null
  lastSeenAt: string | null
  activatedAt: string
  revokedAt: string | null
}

export type OpsDesktopDevicesResponse = {
  generatedAt: string
  truncated: boolean
  devices: OpsDesktopDeviceRow[]
}

export async function GET(req: NextRequest) {
  const opsRole = await checkOpsAuth(req)
  if (!opsRole || !hasOpsRole(opsRole, 'OPS_ADMIN')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 })
  }

  const storeCode = req.nextUrl.searchParams.get('storeCode')?.trim() ?? ''
  if (storeCode && !STORE_CODE_PATTERN.test(storeCode)) {
    return NextResponse.json({ error: 'INVALID_STORE_CODE' }, { status: 400 })
  }

  const rows = await prisma.desktopDevice.findMany({
    where: storeCode ? { store: { code: storeCode } } : undefined,
    select: {
      id: true,
      status: true,
      desktopVersion: true,
      providerVersion: true,
      addonVersion: true,
      versionReportedAt: true,
      lastSeenAt: true,
      activatedAt: true,
      revokedAt: true,
      store: { select: { code: true, name: true } },
      tenant: { select: { name: true } },
    },
    orderBy: [{ lastSeenAt: { sort: 'desc', nulls: 'last' } }, { activatedAt: 'desc' }],
    take: MAX_DEVICES + 1,
  })

  const truncated = rows.length > MAX_DEVICES
  const devices: OpsDesktopDeviceRow[] = rows.slice(0, MAX_DEVICES).map((row) => ({
    deviceId: row.id,
    status: row.status,
    storeCode: row.store.code,
    storeName: row.store.name,
    tenantName: row.tenant.name,
    desktopVersion: row.desktopVersion,
    providerVersion: row.providerVersion,
    addonVersion: row.addonVersion,
    versionReportedAt: row.versionReportedAt?.toISOString() ?? null,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    activatedAt: row.activatedAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
  }))

  const body: OpsDesktopDevicesResponse = { generatedAt: new Date().toISOString(), truncated, devices }
  return NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store' } })
}

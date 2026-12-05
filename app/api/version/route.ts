/**
 * GET /api/version — ES-RELEASE-MANAGEMENT-01 P1
 *
 * 公开只读版本端点：当前 Production 的 Git SHA、releaseId / summary、已放行的终端组件版本、
 * 最低版本（P1 全为 null，不阻断）与暂停渠道。不读数据库，不暴露密钥，不依赖登录。
 * 供更新器、运维设备页、发布后 smoke 与行业基线登记读取。
 */

import { NextResponse } from 'next/server'
import { buildVersionPayload } from '@/lib/release/version'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET() {
  const payload = buildVersionPayload({ env: process.env })
  return NextResponse.json(payload, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  })
}

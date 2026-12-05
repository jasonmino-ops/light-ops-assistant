'use client'

/**
 * /ops/device-center — ES-RELEASE-MANAGEMENT-01 P2 ③
 * 只读：每台 Desktop 终端上报的 Desktop / Provider / Add-on 运行版本。
 * 数据来自 GET /api/ops/desktop-devices；未上报显示 UNKNOWN，不以安装记录推断。
 */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { apiFetch, OWNER_CTX } from '@/lib/api'
import type { OpsDesktopDeviceRow, OpsDesktopDevicesResponse } from '@/app/api/ops/desktop-devices/route'

const UNKNOWN = 'UNKNOWN'

function formatTime(value: string | null) {
  if (!value) return '—'
  return new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Phnom_Penh', hour12: false })
}

function versionCell(value: string | null) {
  return value ? <span style={s.version}>{value}</span> : <span style={s.unknown}>{UNKNOWN}</span>
}

export default function OpsDeviceCenterPage() {
  const [authState, setAuthState] = useState<'checking' | 'ok' | 'denied'>('checking')
  const [data, setData] = useState<OpsDesktopDevicesResponse | null>(null)

  useEffect(() => {
    let cancelled = false
    apiFetch('/api/ops/desktop-devices', { cache: 'no-store' }, OWNER_CTX)
      .then(async (response) => {
        if (!response.ok) {
          if (!cancelled) setAuthState('denied')
          return
        }
        const body = await response.json() as OpsDesktopDevicesResponse
        if (!cancelled) {
          setData(body)
          setAuthState('ok')
        }
      })
      .catch(() => {
        if (!cancelled) setAuthState('denied')
      })
    return () => { cancelled = true }
  }, [])

  if (authState === 'checking' || (authState === 'ok' && !data)) return <div style={s.center}>检查运营后台权限...</div>

  if (authState === 'denied') {
    return (
      <div style={s.center}>
        <div style={{ fontSize: 40 }}>⛔</div>
        <p style={s.denied}>无权限访问设备版本</p>
        <Link href="/ops" style={s.backLink}>← 返回运营后台</Link>
      </div>
    )
  }

  const devices = data!.devices
  const reported = devices.filter((d) => d.desktopVersion !== null).length
  const active = devices.filter((d) => d.status === 'ACTIVE').length

  return (
    <div data-device-center-page="readonly" style={s.page}>
      <header style={s.header}>
        <div>
          <Link href="/ops" style={s.backLink}>← 返回运营后台</Link>
          <div style={s.kicker}>Founder / Ops · Read-only</div>
          <h1 style={s.title}>设备版本</h1>
          <p style={s.subtitle}>每台 Desktop 终端启动时上报的实际运行版本。未上报即 UNKNOWN，不以安装记录推断。</p>
        </div>
        <div style={s.readonlyBadge}>只读</div>
      </header>

      <main style={s.main}>
        <div style={s.summaryGrid}>
          <div style={s.summaryCard}><div style={s.summaryLabel}>设备总数</div><div style={s.summaryValue}>{devices.length}</div></div>
          <div style={s.summaryCard}><div style={s.summaryLabel}>ACTIVE</div><div style={s.summaryValue}>{active}</div></div>
          <div style={s.summaryCard}><div style={s.summaryLabel}>已上报版本</div><div style={s.summaryValue}>{reported}</div><div style={s.summaryDetail}>其余 {devices.length - reported} 台为 UNKNOWN</div></div>
        </div>

        <div style={s.recordedNote}>
          读取时间 {formatTime(data!.generatedAt)}（金边时间）{data!.truncated ? ' · 列表已截断，仅显示最近活跃的前 500 台' : ''}
        </div>

        <section style={s.section}>
          {devices.length === 0 ? (
            <div style={s.empty}>尚无 Desktop 设备记录</div>
          ) : (
            <div style={s.tableWrap}>
              <table style={s.table}>
                <thead>
                  <tr>
                    <th style={s.th}>门店</th>
                    <th style={s.th}>租户</th>
                    <th style={s.th}>状态</th>
                    <th style={s.th}>Desktop</th>
                    <th style={s.th}>Provider</th>
                    <th style={s.th}>Add-on</th>
                    <th style={s.th}>版本上报时间</th>
                    <th style={s.th}>最近在线</th>
                    <th style={s.th}>设备 ID</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.map((d: OpsDesktopDeviceRow) => (
                    <tr key={d.deviceId}>
                      <td style={s.td}><div style={s.storeName}>{d.storeName}</div><div style={s.storeCode}>{d.storeCode}</div></td>
                      <td style={s.td}>{d.tenantName}</td>
                      <td style={s.td}><span style={d.status === 'ACTIVE' ? s.statusActive : s.statusOther}>{d.status}</span></td>
                      <td style={s.td}>{versionCell(d.desktopVersion)}</td>
                      <td style={s.td}>{versionCell(d.providerVersion)}</td>
                      <td style={s.td}>{versionCell(d.addonVersion)}</td>
                      <td style={s.td}>{formatTime(d.versionReportedAt)}</td>
                      <td style={s.td}>{formatTime(d.lastSeenAt)}</td>
                      <td style={{ ...s.td, ...s.mono }}>{d.deviceId}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'

const s: Record<string, React.CSSProperties> = {
  page: { minHeight: '100vh', background: '#f6f7f9', color: '#111827' },
  header: { padding: '24px 18px 18px', background: '#fff', borderBottom: '1px solid #e5e7eb', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 },
  main: { maxWidth: 1180, margin: '0 auto', padding: '20px 18px 48px' },
  backLink: { display: 'inline-flex', alignItems: 'center', minHeight: 36, padding: '0 10px', marginBottom: 10, border: '1px solid #d1d5db', borderRadius: 8, color: '#374151', textDecoration: 'none', background: '#fff' },
  kicker: { color: '#6b7280', fontSize: 12, letterSpacing: 0.4, textTransform: 'uppercase' as const },
  title: { margin: '4px 0 0', fontSize: 30, lineHeight: 1.2 },
  subtitle: { margin: '8px 0 0', color: '#4b5563', fontSize: 14 },
  readonlyBadge: { border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', borderRadius: 999, padding: '6px 11px', fontSize: 12, fontWeight: 700 },
  recordedNote: { marginBottom: 16, color: '#6b7280', fontSize: 13 },
  summaryGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 20 },
  summaryCard: { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 16, minHeight: 96 },
  summaryLabel: { color: '#6b7280', fontSize: 13 },
  summaryValue: { marginTop: 9, fontSize: 22, fontWeight: 750, fontFamily: MONO },
  summaryDetail: { marginTop: 7, color: '#6b7280', fontSize: 12 },
  section: { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 16, marginBottom: 16 },
  empty: { border: '1px dashed #d1d5db', borderRadius: 9, padding: '22px 16px', color: '#6b7280', textAlign: 'center' as const, fontSize: 14 },
  tableWrap: { overflowX: 'auto' as const },
  table: { width: '100%', borderCollapse: 'collapse' as const, fontSize: 13 },
  th: { textAlign: 'left' as const, padding: '8px 10px', borderBottom: '1px solid #e5e7eb', color: '#6b7280', fontSize: 12, whiteSpace: 'nowrap' as const },
  td: { padding: '10px', borderBottom: '1px solid #f3f4f6', verticalAlign: 'top' as const, whiteSpace: 'nowrap' as const },
  storeName: { fontWeight: 700 },
  storeCode: { color: '#6b7280', fontSize: 11, fontFamily: MONO },
  statusActive: { border: '1px solid #93c5fd', borderRadius: 999, background: '#eff6ff', color: '#1d4ed8', padding: '3px 8px', fontSize: 11, fontWeight: 700 },
  statusOther: { border: '1px solid #e5e7eb', borderRadius: 999, background: '#f3f4f6', color: '#4b5563', padding: '3px 8px', fontSize: 11, fontWeight: 700 },
  version: { fontFamily: MONO, fontWeight: 700 },
  unknown: { fontFamily: MONO, color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, padding: '2px 6px', fontSize: 11, fontWeight: 700 },
  mono: { fontFamily: MONO, fontSize: 11, color: '#6b7280' },
  center: { minHeight: '100vh', display: 'grid', placeItems: 'center', color: '#4b5563', background: '#f6f7f9' },
  denied: { color: '#b91c1c', fontWeight: 700 },
}

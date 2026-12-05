'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { apiFetch, OWNER_CTX } from '@/lib/api'
import { getOpsRenewalDueTenants } from '@/lib/ops-subscription-renewal-summary'
import type { SubscriptionReminderDisplayState, SubscriptionReminderResult } from '@/lib/subscription-reminder'

// ─── Types ────────────────────────────────────────────────────────────────────

type StoreApplicationRow = {
  id: string
  storeName: string
  ownerName: string
  telegramId: string
  telegramUsername: string | null
  status: string
  createdAt: string
}

type ConversationRow = {
  telegramId: string
  displayName?: string | null
  senderName: string | null
  tenantId: string | null
  tenantName?: string | null
  lastMessage: string
  lastAt: string
  messageCount: number
  sessionState: string | null  // auto_active | awaiting_human | human_active | null
  leadContext: {
    id: string
    storeName: string
    ownerName: string
    source: string
    campaign: string | null
    inviteCode: string | null
    status: string
    stage: string | null
    identitySource: 'APPLICANT' | 'SUPPORT'
  } | null
}

type ConversationsResponse = {
  activeConversations: ConversationRow[]
  archivedConversations: ConversationRow[]
  counts: {
    active: number
    archived: number
    awaitingHuman: number
    humanActive: number
  }
}

type ThreadMessage = {
  id: string
  sentBy: string
  senderName: string | null
  content: string
  messageType: string
  status: string
  errorMessage: string | null
  createdAt: string
}

type TenantRow = {
  id: string
  name: string
  status: string
  tier: string
  createdAt: string
  storeCount: number
  /** 营业门店的实际商户类别（去重）；单店即一个值。 */
  businessTypes?: string[]
  ownerBound: number
  ownerTotal: number
  staffBound: number
  staffTotal: number
  todaySaleCount: number
  lastActiveAt: string | null
  subscriptionReminder: SubscriptionReminderResult
}

type OverviewTenantRow = {
  tenantId: string
  tenantName: string
  tenantStatus: string
  createdAt: string
  storeCount: number
  storeNames: string[]
  storeCodes: string[]
  ownerBound: boolean
  hasEffectiveOwner: boolean
  staffCount: number
  lastSaleAt: string | null
  lastCustomerOrderAt: string | null
  lastActivityAt: string | null
  offlinePendingCount: number
  currencies: string[]
  runStatus: 'NORMAL' | 'BINDING_INCOMPLETE' | 'OPENED_UNUSED' | 'INACTIVE_RECENTLY' | 'NEEDS_ATTENTION'
}

type OpsOverviewResponse = {
  tenants: OverviewTenantRow[]
}

type HealthAttentionItem = {
  tenantId: string
  tenantName: string
  storeId: string | null
  storeName: string | null
  storeCode: string | null
  issueType: string
  issueLabel: string
  count: number
  firstSeenAt: string | null
  lastSeenAt: string | null
  coverageLevel: string
}

type OpsHealthResponse = {
  attentionItems: HealthAttentionItem[]
}

type MerchantIssue = {
  label: string
  count: number
  lastSeenAt: string | null
}

type AttentionMerchant = {
  tenantId: string
  tenantName: string
  storeNames: string[]
  storeCodes: string[]
  issues: MerchantIssue[]
  issueCount: number
  totalCount: number
  lastSeenAt: string | null
}

const TIER_META: Record<string, { label: string; color: string; bg: string; border: string }> = {
  LITE:        { label: '轻试用版',     color: '#389e0d', bg: '#f6ffed', border: '#b7eb8f' },
  STANDARD:    { label: '标准收银版',   color: '#1677ff', bg: '#e6f4ff', border: '#91caff' },
  MULTI_STORE: { label: '门店标准化版', color: '#722ed1', bg: '#f9f0ff', border: '#d3adf7' },
}

// ─── Page ─────────────────────────────────────────────────────────────────────

type StatusFilter = 'ACTIVE' | 'ARCHIVED' | 'all'

export default function OpsPage() {
  const [authState, setAuthState] = useState<'checking' | 'ok' | 'denied'>('checking')
  const [tenants, setTenants] = useState<TenantRow[]>([])
  const [renewalDueTenants, setRenewalDueTenants] = useState<TenantRow[]>([])
  const [loading, setLoading] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ACTIVE')
  const [opsRole, setOpsRole] = useState<string>('')
  const [applications, setApplications] = useState<StoreApplicationRow[]>([])
  const [conversations, setConversations] = useState<ConversationRow[]>([])
  const [archivedConversations, setArchivedConversations] = useState<ConversationRow[]>([])
  const [conversationCounts, setConversationCounts] = useState<ConversationsResponse['counts'] | null>(null)
  const [overviewTenants, setOverviewTenants] = useState<OverviewTenantRow[]>([])
  const [healthAttentionItems, setHealthAttentionItems] = useState<HealthAttentionItem[]>([])
  const [merchantWorkError, setMerchantWorkError] = useState('')
  const [showMoreMenu, setShowMoreMenu] = useState(false)
  const [showAllConversations, setShowAllConversations] = useState(false)
  const [showAllTenants, setShowAllTenants] = useState(false)
  const [initialConversation, setInitialConversation] = useState('')

  useEffect(() => {
    setInitialConversation(new URLSearchParams(window.location.search).get('conversation') ?? '')
  }, [])

  // ── Auth check ─────────────────────────────────────────────────────────────
  useEffect(() => {
    apiFetch('/api/ops/check', undefined, OWNER_CTX)
      .then(async (r) => {
        if (r.ok) {
          const data = await r.json()
          if (data.opsRole === 'BD') {
            window.location.replace('/ops/sales')
            return
          }
          setOpsRole(data.opsRole ?? '')
          setAuthState('ok')
        } else {
          setAuthState('denied')
        }
      })
      .catch(() => setAuthState('denied'))
  }, [])

  // ── Load tenants ───────────────────────────────────────────────────────────
  async function loadTenants(filter: StatusFilter = statusFilter) {
    setLoading(true)
    try {
      const url = filter === 'ACTIVE' ? '/api/ops/tenants' : `/api/ops/tenants?status=${filter}`
      const r = await apiFetch(url, { cache: 'no-store' }, OWNER_CTX)
      if (r.ok) {
        const rows = await r.json() as TenantRow[]
        setTenants(rows)
        if (filter === 'ACTIVE') setRenewalDueTenants(getOpsRenewalDueTenants(rows))
      }
    } finally {
      setLoading(false)
    }
  }

  function applyFilter(f: StatusFilter) {
    setStatusFilter(f)
    loadTenants(f)
  }

  function loadApplications() {
    apiFetch('/api/ops/applications', undefined, OWNER_CTX)
      .then((r) => (r.ok ? r.json() : []))
      .then(setApplications)
      .catch(() => {})
  }

  function loadConversations() {
    apiFetch('/api/ops/conversations', undefined, OWNER_CTX)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: ConversationsResponse | ConversationRow[] | null) => {
        if (Array.isArray(body)) {
          setConversations(body)
          setArchivedConversations([])
          setConversationCounts(null)
          return
        }
        setConversations(body?.activeConversations ?? [])
        setArchivedConversations(body?.archivedConversations ?? [])
        setConversationCounts(body?.counts ?? null)
      })
      .catch(() => {})
  }

  async function loadMerchantWorkQueues() {
    setMerchantWorkError('')
    const [overviewResult, healthResult] = await Promise.allSettled([
      apiFetch('/api/ops/overview', undefined, OWNER_CTX),
      apiFetch('/api/ops/health', undefined, OWNER_CTX),
    ])

    if (overviewResult.status === 'fulfilled' && overviewResult.value.ok) {
      const body = await overviewResult.value.json() as OpsOverviewResponse
      setOverviewTenants(body.tenants ?? [])
    } else {
      setOverviewTenants([])
      setMerchantWorkError('商户运行概览暂时不可用')
    }

    if (healthResult.status === 'fulfilled' && healthResult.value.ok) {
      const body = await healthResult.value.json() as OpsHealthResponse
      setHealthAttentionItems(body.attentionItems ?? [])
    } else {
      setHealthAttentionItems([])
      setMerchantWorkError((current) => current || '运行健康关注项暂时不可用')
    }
  }

  useEffect(() => {
    if (authState === 'ok') {
      loadTenants()
      loadApplications()
      loadConversations()
      loadMerchantWorkQueues()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authState])

  // ─── Render: checking / denied ─────────────────────────────────────────────
  if (authState === 'checking') {
    return (
      <div style={s.center}>
        <div style={s.spinner} />
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      </div>
    )
  }
  if (authState === 'denied') {
    return (
      <div style={s.center}>
        <div style={{ fontSize: 40 }}>⛔</div>
        <p style={{ color: '#ff4d4f', fontWeight: 600 }}>无权限访问内部后台</p>
        <Link href="/dashboard" style={s.backLink}>← 返回概览</Link>
      </div>
    )
  }

  const activeTenantCount = tenants.filter((tenant) => tenant.status === 'ACTIVE').length
  const attentionMerchants = buildAttentionMerchants(overviewTenants, healthAttentionItems).slice(0, 5)
  const recentActiveMerchants = [...overviewTenants]
    .filter((tenant) => tenant.lastActivityAt)
    .sort((a, b) => new Date(b.lastActivityAt ?? 0).getTime() - new Date(a.lastActivityAt ?? 0).getTime())
    .slice(0, 5)
  const opsLinks = (
    <>
      {opsRole === 'SUPER_ADMIN' && (
        <Link href="/ops/admins" style={s.sysLink}>管理员</Link>
      )}
      <Link href="/ops/overview" style={s.sysLink} title="查看全部商户运行状态">运行概览</Link>
      <Link href="/ops/health" style={s.sysLink} title="查看平台核心业务链路和当前可识别异常">运行健康</Link>
      <Link href="/ops/release-status" style={s.sysLink} title="查看已完成但尚未发布或待验收的修改">版本与待发布</Link>
      <Link href="/ops/device-center" style={s.sysLink} title="查看每台 Desktop 终端上报的 Desktop / Provider / Add-on 运行版本">设备版本</Link>
      <Link href="/ops/acquisition-invites" style={s.sysLink}>邀请开店</Link>
      <Link href="/ops/sales" style={s.sysLink}>Sales Workspace</Link>
      <Link href="/ops/sales-leads" style={s.sysLink}>Sales Leads</Link>
      <Link href="/system" style={s.sysLink}>系统自检</Link>
    </>
  )

  // ─── Render: main ──────────────────────────────────────────────────────────
  return (
    <div style={s.page}>
      <div style={s.header}>
        <div style={s.headerMain}>
          <div>
            <div style={s.headerTitle}>🔧 内部运营后台</div>
            <div style={s.headerSub}>{tenants.length} 个商户</div>
          </div>
          <button style={s.createBtn} onClick={() => setShowCreate((v) => !v)}>
            {showCreate ? '取消' : '+ 新增商户'}
          </button>
        </div>

        <div className="ops-desktop-nav" style={s.desktopNav}>
          {opsLinks}
        </div>

        <div className="ops-mobile-nav" style={s.mobileNav}>
          <Link href="/ops" style={{ ...s.mobileNavItem, ...s.mobileNavActive }}>首页</Link>
          <Link href="/ops/overview" style={s.mobileNavItem}>运行概览</Link>
          <Link href="/ops/health" style={s.mobileNavItem}>运行健康</Link>
          <button
            type="button"
            style={s.mobileNavItem}
            onClick={() => setShowMoreMenu((value) => !value)}
          >
            更多
          </button>
          {showMoreMenu && (
            <div style={s.moreMenu}>
              {opsRole === 'SUPER_ADMIN' && <Link href="/ops/admins" style={s.moreMenuItem}>管理员</Link>}
              <Link href="/ops/release-status" style={s.moreMenuItem}>版本与待发布</Link>
              <Link href="/ops/device-center" style={s.moreMenuItem}>设备版本</Link>
              <Link href="/ops/acquisition-invites" style={s.moreMenuItem}>邀请开店</Link>
              <Link href="/ops/sales" style={s.moreMenuItem}>Sales Workspace</Link>
              <Link href="/ops/sales-leads" style={s.moreMenuItem}>Sales Leads</Link>
              <Link href="/system" style={s.moreMenuItem}>系统自检</Link>
              <a href="#ops-broadcast" style={s.moreMenuItem} onClick={() => setShowMoreMenu(false)}>广播发送</a>
              <a href="#ops-applications" style={s.moreMenuItem} onClick={() => setShowMoreMenu(false)}>开店申请</a>
              <a href="#ops-tenants" style={s.moreMenuItem} onClick={() => { setShowAllTenants(true); setShowMoreMenu(false) }}>全部商户</a>
            </div>
          )}
        </div>

        <style>{`
          .ops-mobile-nav { display: none !important; }
          @media (max-width: 640px) {
            .ops-desktop-nav { display: none !important; }
            .ops-mobile-nav { display: grid !important; }
            .ops-summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
            .ops-work-grid { grid-template-columns: 1fr !important; }
          }
        `}</style>
      </div>

      <div style={s.body}>

        <div className="ops-summary-grid" style={s.summaryGrid}>
          <SummaryTile label="运营中商户" value={String(activeTenantCount)} />
          <SummaryTile label="当前筛选" value={String(tenants.length)} />
          <SummaryTile label="当前会话" value={String(conversationCounts?.active ?? conversations.length)} />
          <SummaryTile label="待处理申请" value={String(applications.length)} />
          <SummaryTile label="待续费商家" value={String(renewalDueTenants.length)} />
        </div>

        {/* ── Create form ── */}
        {showCreate && (
          <CreateForm
            onCreated={(id) => { setShowCreate(false); loadTenants(); window.location.href = `/ops/${id}` }}
            onCancel={() => setShowCreate(false)}
          />
        )}

        {/* ── Store applications ── */}
        {applications.length > 0 && (
          <div id="ops-applications">
            <ApplicationsSection
              applications={applications}
              onApproved={() => { loadApplications(); loadTenants() }}
            />
          </div>
        )}

        {/* ── Customer conversations ── */}
        <div id="ops-conversations">
          <ConversationsSection
            conversations={conversations}
            archivedConversations={archivedConversations}
            onRefresh={loadConversations}
            showAll={showAllConversations}
            onToggleAll={() => setShowAllConversations((value) => !value)}
            initialConversation={initialConversation}
          />
        </div>

        <div style={s.renewalQueue}>
          <MerchantQueueSection
            title="待续费商家"
            count={renewalDueTenants.length}
            emptyText="当前没有待续费商家"
          >
            {renewalDueTenants.map((tenant) => (
              <SubscriptionRenewalCard key={tenant.id} tenant={tenant} />
            ))}
          </MerchantQueueSection>
        </div>

        <div className="ops-work-grid" style={s.workGrid}>
          <MerchantQueueSection
            title="需要关注商户"
            count={attentionMerchants.length}
            emptyText={merchantWorkError || '当前没有明确需要关注的商户'}
          >
            {attentionMerchants.map((merchant) => (
              <AttentionMerchantCard key={merchant.tenantId} merchant={merchant} />
            ))}
          </MerchantQueueSection>

          <MerchantQueueSection
            title="最近活跃商户"
            count={recentActiveMerchants.length}
            emptyText={merchantWorkError || '暂无最近业务活动'}
          >
            {recentActiveMerchants.map((tenant) => (
              <RecentMerchantCard key={tenant.tenantId} tenant={tenant} />
            ))}
          </MerchantQueueSection>
        </div>

        <div id="ops-tenants" style={s.sectionHead}>
          <div style={s.sectionTitle}>全部商户</div>
          <button type="button" style={s.textBtn} onClick={() => setShowAllTenants((value) => !value)}>
            {showAllTenants ? '收起' : '查看全部商户'}
          </button>
        </div>

        {!showAllTenants && (
          <button type="button" style={s.fullWidthGhostBtn} onClick={() => setShowAllTenants(true)}>
            查看全部商户
          </button>
        )}

        {showAllTenants && (
          <>
            {/* ── Status filter tabs ── */}
            <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
              {([
                { key: 'ACTIVE',   label: '运营中' },
                { key: 'ARCHIVED', label: '已归档' },
                { key: 'all',      label: '全部' },
              ] as { key: StatusFilter; label: string }[]).map(({ key, label }) => (
                <button
                  key={key}
                  onClick={() => applyFilter(key)}
                  style={{
                    height: 30, padding: '0 14px', fontSize: 12, fontWeight: statusFilter === key ? 700 : 400,
                    border: `1.5px solid ${statusFilter === key ? '#1677ff' : '#e8e8e8'}`,
                    borderRadius: 20, cursor: 'pointer',
                    background: statusFilter === key ? '#e6f4ff' : '#fff',
                    color: statusFilter === key ? '#1677ff' : '#888',
                  }}
                >{label}</button>
              ))}
            </div>

            {/* ── Tenant list ── */}
            {loading && tenants.length === 0 ? (
              <div style={s.emptyHint}>加载中…</div>
            ) : tenants.length === 0 ? (
              <div style={s.emptyHint}>暂无商户，点击「新增商户」创建第一个。</div>
            ) : (
              tenants.map((t) => <TenantCard key={t.id} tenant={t} />)
            )}
          </>
        )}

        {/* ── Broadcast ── */}
        <div id="ops-broadcast">
          <BroadcastSection tenants={tenants} />
        </div>

      </div>
    </div>
  )
}

function SummaryTile({ label, value }: { label: string; value: string }) {
  return (
    <div style={s.summaryTile}>
      <div style={s.summaryValue}>{value}</div>
      <div style={s.summaryLabel}>{label}</div>
    </div>
  )
}

function compactList(values: (string | null | undefined)[], max = 2) {
  const cleaned = Array.from(new Set(values.filter(Boolean) as string[]))
  if (cleaned.length === 0) return '无'
  const head = cleaned.slice(0, max).join('、')
  return cleaned.length > max ? `${head} 等 ${cleaned.length} 个` : head
}

function fmtOpsTime(value: string | null) {
  if (!value) return '无记录'
  return new Date(value).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function laterIso(a: string | null, b: string | null) {
  if (!a) return b
  if (!b) return a
  return new Date(a).getTime() >= new Date(b).getTime() ? a : b
}

function buildAttentionMerchants(
  overviewTenants: OverviewTenantRow[],
  healthItems: HealthAttentionItem[],
) {
  const overviewByTenant = new Map(overviewTenants.map((tenant) => [tenant.tenantId, tenant]))
  const rows = new Map<string, AttentionMerchant>()

  function ensure(tenantId: string, fallbackName: string, storeNames: string[], storeCodes: string[]) {
    const overview = overviewByTenant.get(tenantId)
    const current = rows.get(tenantId)
    if (current) {
      if (overview) {
        current.tenantName = overview.tenantName
        current.storeNames = overview.storeNames
        current.storeCodes = overview.storeCodes
      }
      return current
    }

    const row: AttentionMerchant = {
      tenantId,
      tenantName: overview?.tenantName ?? fallbackName,
      storeNames: overview?.storeNames?.length ? overview.storeNames : storeNames,
      storeCodes: overview?.storeCodes?.length ? overview.storeCodes : storeCodes,
      issues: [],
      issueCount: 0,
      totalCount: 0,
      lastSeenAt: null,
    }
    rows.set(tenantId, row)
    return row
  }

  function addIssue(row: AttentionMerchant, issue: MerchantIssue) {
    const existing = row.issues.find((item) => item.label === issue.label)
    if (existing) {
      existing.count += issue.count
      existing.lastSeenAt = laterIso(existing.lastSeenAt, issue.lastSeenAt)
    } else {
      row.issues.push(issue)
    }
    row.issueCount = row.issues.length
    row.totalCount += issue.count
    row.lastSeenAt = laterIso(row.lastSeenAt, issue.lastSeenAt)
  }

  for (const item of healthItems) {
    const row = ensure(
      item.tenantId,
      item.tenantName,
      item.storeName ? [item.storeName] : [],
      item.storeCode ? [item.storeCode] : [],
    )
    addIssue(row, {
      label: item.issueLabel,
      count: item.count,
      lastSeenAt: item.lastSeenAt,
    })
  }

  for (const tenant of overviewTenants) {
    const row = ensure(tenant.tenantId, tenant.tenantName, tenant.storeNames, tenant.storeCodes)
    if (!tenant.hasEffectiveOwner || tenant.runStatus === 'BINDING_INCOMPLETE') {
      addIssue(row, { label: '未完成 OWNER 绑定', count: 1, lastSeenAt: tenant.createdAt })
    }
    if (tenant.offlinePendingCount > 0) {
      addIssue(row, {
        label: '存在离线待同步',
        count: tenant.offlinePendingCount,
        lastSeenAt: tenant.lastActivityAt ?? tenant.createdAt,
      })
    }
    if (tenant.runStatus === 'NEEDS_ATTENTION' && tenant.offlinePendingCount === 0) {
      addIssue(row, { label: '运行状态需要关注', count: 1, lastSeenAt: tenant.lastActivityAt ?? tenant.createdAt })
    }
  }

  return Array.from(rows.values())
    .filter((row) => row.issues.length > 0)
    .sort((a, b) => {
      const timeDiff = new Date(b.lastSeenAt ?? 0).getTime() - new Date(a.lastSeenAt ?? 0).getTime()
      if (timeDiff !== 0) return timeDiff
      return b.totalCount - a.totalCount
    })
}

function MerchantQueueSection({
  title,
  count,
  emptyText,
  children,
}: {
  title: string
  count: number
  emptyText: string
  children: React.ReactNode
}) {
  return (
    <div style={s.queueSection}>
      <div style={s.queueHeader}>
        <div style={s.queueTitle}>{title}</div>
        <span style={s.queueCount}>{count}</span>
      </div>
      {count === 0 ? (
        <div style={s.queueEmpty}>{emptyText}</div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>{children}</div>
      )}
    </div>
  )
}

function AttentionMerchantCard({ merchant }: { merchant: AttentionMerchant }) {
  const primaryIssue = merchant.issues[0]
  return (
    <div style={s.queueCard}>
      <div style={s.queueCardTop}>
        <div style={s.queueMerchantName}>{merchant.tenantName}</div>
        <span style={s.issueBadge}>{merchant.issueCount} 类问题</span>
      </div>
      <div style={s.queueMeta}>门店：{compactList(merchant.storeNames)}</div>
      <div style={s.queueMeta}>编码：{compactList(merchant.storeCodes)}</div>
      <div style={s.issueLine}>
        <span style={s.issueDot} />
        <span style={s.issueText}>{primaryIssue?.label ?? '需要关注'}</span>
        {merchant.issues.length > 1 && <span style={s.issueMore}>+{merchant.issues.length - 1}</span>}
      </div>
      <div style={s.queueFooter}>
        <span style={s.queueMeta}>最近：{fmtOpsTime(merchant.lastSeenAt)}</span>
        <Link href="/ops/health" style={s.healthLink}>查看运行健康</Link>
      </div>
    </div>
  )
}

function RecentMerchantCard({ tenant }: { tenant: OverviewTenantRow }) {
  return (
    <div style={s.queueCard}>
      <div style={s.queueCardTop}>
        <div style={s.queueMerchantName}>{tenant.tenantName}</div>
        <span style={tenant.hasEffectiveOwner ? s.ownerOk : s.ownerWarn}>
          {tenant.hasEffectiveOwner ? 'OWNER 已绑定' : 'OWNER 未完成'}
        </span>
      </div>
      <div style={s.queueMeta}>门店：{compactList(tenant.storeNames)}</div>
      <div style={s.activityGrid}>
        <div>
          <div style={s.activityLabel}>最近业务</div>
          <div style={s.activityValue}>{fmtOpsTime(tenant.lastActivityAt)}</div>
        </div>
        <div>
          <div style={s.activityLabel}>销售</div>
          <div style={s.activityValue}>{fmtOpsTime(tenant.lastSaleAt)}</div>
        </div>
        <div>
          <div style={s.activityLabel}>顾客订单</div>
          <div style={s.activityValue}>{fmtOpsTime(tenant.lastCustomerOrderAt)}</div>
        </div>
      </div>
      <div style={s.queueFooter}>
        <span style={s.queueMeta}>STAFF {tenant.staffCount} 人</span>
        <span style={s.queueMeta}>编码：{compactList(tenant.storeCodes)}</span>
      </div>
    </div>
  )
}

const SUBSCRIPTION_REMINDER_META: Record<Exclude<SubscriptionReminderDisplayState, 'NORMAL'>, {
  label: string
  color: string
  background: string
  border: string
}> = {
  REMIND: { label: '即将到期', color: '#b45309', background: '#fffbeb', border: '#fde68a' },
  GRACE: { label: '宽限期', color: '#c2410c', background: '#fff7ed', border: '#fdba74' },
  EXPIRED: { label: '已到期', color: '#be123c', background: '#fff1f2', border: '#fda4af' },
}

function SubscriptionRenewalCard({ tenant }: { tenant: TenantRow }) {
  const state = tenant.subscriptionReminder.displayState
  if (state === 'NORMAL') return null
  const meta = SUBSCRIPTION_REMINDER_META[state]

  return (
    <Link href={`/ops/${tenant.id}`} style={s.renewalCard}>
      <div style={s.queueCardTop}>
        <div style={s.queueMerchantName}>{tenant.name}</div>
        <span style={{ ...s.renewalStatus, color: meta.color, background: meta.background, borderColor: meta.border }}>
          {meta.label}
        </span>
      </div>
      <div style={s.queueFooter}>
        <span style={s.queueMeta}>有效到期：{fmtOpsTime(tenant.subscriptionReminder.expiry)}</span>
        <span style={s.healthLink}>进入商户详情 →</span>
      </div>
    </Link>
  )
}

// ─── TenantCard ───────────────────────────────────────────────────────────────

function TenantCard({ tenant: t }: { tenant: TenantRow }) {
  const active = t.status === 'ACTIVE'
  const lastActive = t.lastActiveAt
    ? new Date(t.lastActiveAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '无记录'

  return (
    <Link href={`/ops/${t.id}`} style={s.card}>
      <div style={s.cardTop}>
        <div style={s.cardName}>{t.name}</div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {(t.businessTypes ?? []).map((bt) => (
            <span key={bt} data-testid={`tenant-business-type-${bt}`} style={{ ...s.statusBadge, background: '#f1f5f9', color: '#334155', borderColor: '#94a3b8' }}>
              {OPS_BUSINESS_TYPE_OPTIONS.find((o) => o.value === bt)?.label ?? bt}
            </span>
          ))}
          {(() => { const tm = TIER_META[t.tier] ?? TIER_META.LITE; return (
            <span style={{ ...s.statusBadge, background: tm.bg, color: tm.color, borderColor: tm.border }}>{tm.label}</span>
          )})()}
          <span style={active ? { ...s.statusBadge, background: '#f6ffed', color: '#52c41a', borderColor: '#b7eb8f' } : { ...s.statusBadge, background: '#fff1f0', color: '#ff4d4f', borderColor: '#ffa39e' }}>
            {active ? '运营中' : '已归档'}
          </span>
        </div>
      </div>
      <div style={s.cardId}>ID: {t.id.slice(0, 16)}…</div>

      <div style={s.statsRow}>
        <StatPill icon="🏪" label="门店" value={String(t.storeCount)} />
        <StatPill icon="👑" label="老板" value={`${t.ownerBound}/${t.ownerTotal}`} color={t.ownerBound === t.ownerTotal && t.ownerTotal > 0 ? '#52c41a' : '#fa8c16'} />
        <StatPill icon="👤" label="员工" value={`${t.staffBound}/${t.staffTotal}`} />
        <StatPill icon="📦" label="今日单" value={String(t.todaySaleCount)} color={t.todaySaleCount > 0 ? '#1677ff' : undefined} />
      </div>

      <div style={s.cardFooter}>
        <span style={s.cardMeta}>最近活跃：{lastActive}</span>
        <span style={s.cardArrow}>查看详情 →</span>
      </div>
    </Link>
  )
}

function StatPill({ icon, label, value, color }: { icon: string; label: string; value: string; color?: string }) {
  return (
    <div style={s.statPill}>
      <span style={s.statIcon}>{icon}</span>
      <span style={s.statLabel}>{label}</span>
      <span style={{ ...s.statValue, color: color ?? '#333' }}>{value}</span>
    </div>
  )
}

// ─── BroadcastSection ────────────────────────────────────────────────────────

type BroadcastScope = 'ALL_OWNERS' | 'ALL_STAFF' | 'TENANT_MEMBERS'

type BroadcastResult = {
  total: number
  success: number
  failed: number
  errors: { displayName: string; telegramId: string; error: string }[]
}

const SCOPE_OPTIONS: { value: BroadcastScope; label: string; desc: string }[] = [
  { value: 'ALL_OWNERS', label: '全部老板', desc: '所有已绑定的 OWNER 账号' },
  { value: 'ALL_STAFF',  label: '全部员工', desc: '所有已绑定的 STAFF 账号' },
  { value: 'TENANT_MEMBERS', label: '指定商户', desc: '某个商户下全部已绑定成员' },
]

function BroadcastSection({ tenants }: { tenants: TenantRow[] }) {
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<BroadcastScope>('ALL_OWNERS')
  const [tenantId, setTenantId] = useState('')
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<BroadcastResult | null>(null)
  const [sendError, setSendError] = useState('')

  const activeTenants = tenants.filter((t) => t.status === 'ACTIVE')

  async function send() {
    if (!text.trim()) { setSendError('请输入消息内容'); return }
    if (scope === 'TENANT_MEMBERS' && !tenantId) { setSendError('请选择目标商户'); return }
    setSending(true)
    setSendError('')
    setResult(null)
    try {
      const r = await apiFetch('/api/ops/broadcast', {
        method: 'POST',
        body: JSON.stringify({ scope, tenantId: scope === 'TENANT_MEMBERS' ? tenantId : undefined, text }),
      }, OWNER_CTX)
      const body = await r.json()
      if (r.ok && body.ok) {
        setResult(body)
        setText('')
      } else {
        setSendError(body.message ?? body.error ?? '发送失败')
      }
    } catch {
      setSendError('网络错误，请重试')
    } finally {
      setSending(false)
    }
  }

  return (
    <div style={{ ...s.appSection, border: '1.5px solid #722ed122', marginBottom: 12 }}>
      {/* 标题栏 */}
      <div
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
        onClick={() => { setOpen((v) => !v); setResult(null); setSendError('') }}
      >
        <div style={{ ...s.appSectionTitle, color: '#722ed1', margin: 0 }}>
          📣 广播发送
        </div>
        <span style={{ fontSize: 12, color: '#aaa' }}>{open ? '收起 ↑' : '展开 ↓'}</span>
      </div>

      {open && (
        <div style={{ marginTop: 14 }}>
          {/* 发送范围 */}
          <div style={s.fieldLabel}>发送范围</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
            {SCOPE_OPTIONS.map(({ value, label, desc }) => (
              <button
                key={value}
                onClick={() => { setScope(value); setTenantId('') }}
                title={desc}
                style={{
                  height: 32, padding: '0 14px', fontSize: 12, cursor: 'pointer', borderRadius: 6,
                  fontWeight: scope === value ? 700 : 400,
                  border: `1.5px solid ${scope === value ? '#722ed1' : '#e8e8e8'}`,
                  background: scope === value ? '#f9f0ff' : '#f5f5f5',
                  color: scope === value ? '#722ed1' : '#888',
                }}
              >{label}</button>
            ))}
          </div>

          {/* 商户选择（仅 TENANT_MEMBERS） */}
          {scope === 'TENANT_MEMBERS' && (
            <div style={{ marginTop: 10 }}>
              <div style={s.fieldLabel}>目标商户</div>
              <select
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                style={{ ...s.fieldInput, marginTop: 6, height: 38, cursor: 'pointer' }}
              >
                <option value="">请选择商户…</option>
                {activeTenants.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* 消息内容 */}
          <div style={{ marginTop: 10 }}>
            <div style={s.fieldLabel}>消息内容（文本）</div>
            <textarea
              style={{ ...s.replyArea, marginTop: 6, height: 100 }}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="请输入要群发的消息内容…"
            />
            <div style={{ fontSize: 11, color: '#bbb', marginTop: 3, textAlign: 'right' }}>
              {text.length} 字
            </div>
          </div>

          {/* 错误提示 */}
          {sendError && (
            <div style={{ fontSize: 12, color: '#ff4d4f', marginTop: 6 }}>{sendError}</div>
          )}

          {/* 发送结果 */}
          {result && (
            <div style={{ marginTop: 10, padding: '10px 12px', background: '#f6ffed', borderRadius: 8, border: '1px solid #b7eb8f' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#389e0d', marginBottom: 6 }}>
                发送完成 — 共 {result.total} 人，成功 {result.success}，失败 {result.failed}
              </div>
              {result.errors.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, color: '#ff4d4f', marginBottom: 4 }}>失败详情：</div>
                  {result.errors.map((e, i) => (
                    <div key={i} style={{ fontSize: 11, color: '#ff4d4f', marginBottom: 2 }}>
                      · {e.displayName}（{e.telegramId}）：{e.error}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 发送按钮 */}
          <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
            <button
              style={{
                height: 36, padding: '0 20px', background: '#722ed1', color: '#fff',
                border: 'none', borderRadius: 6, fontSize: 13, fontWeight: 600,
                cursor: (!text.trim() || sending) ? 'not-allowed' : 'pointer',
                opacity: (!text.trim() || sending) ? 0.5 : 1,
              }}
              disabled={!text.trim() || sending}
              onClick={send}
            >
              {sending ? '发送中…' : '群发消息'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── ConversationsSection ────────────────────────────────────────────────────

function ConversationsSection({
  conversations,
  archivedConversations,
  onRefresh,
  showAll,
  onToggleAll,
  initialConversation,
}: {
  conversations: ConversationRow[]
  archivedConversations: ConversationRow[]
  onRefresh: () => void
  showAll: boolean
  onToggleAll: () => void
  initialConversation: string
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [thread, setThread] = useState<ThreadMessage[]>([])
  const [loadingThread, setLoadingThread] = useState(false)
  const [replyText, setReplyText] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [takingOver, setTakingOver] = useState(false)
  const [takeoverDone, setTakeoverDone] = useState<Set<string>>(new Set())
  const initialConversationOpened = useRef(false)

  async function openConversation(telegramId: string) {
    setSelected(telegramId)
    setReplyText('')
    setSendError('')
    setLoadingThread(true)
    try {
      const r = await apiFetch(`/api/ops/conversations/${telegramId}`, undefined, OWNER_CTX)
      if (r.ok) setThread(await r.json())
    } finally {
      setLoadingThread(false)
    }
  }

  useEffect(() => {
    if (!initialConversation || initialConversationOpened.current) return
    const exists = [...conversations, ...archivedConversations]
      .some((conversation) => conversation.telegramId === initialConversation)
    if (!exists) return
    initialConversationOpened.current = true
    void openConversation(initialConversation)
  }, [initialConversation, conversations, archivedConversations])

  async function takeover(telegramId: string) {
    if (takingOver) return
    setTakingOver(true)
    try {
      const r = await apiFetch(`/api/ops/support/${telegramId}/takeover`, { method: 'POST' }, OWNER_CTX)
      if (r.ok) {
        setTakeoverDone((prev) => new Set([...prev, telegramId]))
        onRefresh()
      }
    } catch { /* ignore */ } finally {
      setTakingOver(false)
    }
  }

  async function sendReply(conv: ConversationRow) {
    if (!replyText.trim() || sending) return
    setSending(true)
    setSendError('')
    try {
      const r = await apiFetch('/api/ops/messages', {
        method: 'POST',
        body: JSON.stringify({
          recipientTelegramId: conv.telegramId,
          text: replyText.trim(),
          ...(conv.tenantId ? { tenantId: conv.tenantId } : {}),
        }),
      }, OWNER_CTX)
      const body = await r.json()
      if (r.ok && body.ok) {
        setReplyText('')
        // 重新拉线程
        const r2 = await apiFetch(`/api/ops/conversations/${conv.telegramId}`, undefined, OWNER_CTX)
        if (r2.ok) setThread(await r2.json())
      } else {
        setSendError(body.message ?? body.error ?? '发送失败')
      }
    } catch {
      setSendError('网络错误，请重试')
    } finally {
      setSending(false)
    }
  }

  const allConversations = [...conversations, ...archivedConversations]
  const selectedConv = allConversations.find((c) => c.telegramId === selected) ?? null
  const visibleConversations = showAll ? conversations : conversations.slice(0, 5)

  function conversationName(conv: ConversationRow) {
    return conv.displayName ?? conv.senderName ?? conv.telegramId
  }

  function statusLabel(sessionState: string | null) {
    if (sessionState === 'awaiting_human') return '等待人工'
    if (sessionState === 'human_active') return '人工处理中'
    if (sessionState === 'auto_active') return '自动服务'
    return null
  }

  function statusStyle(sessionState: string | null) {
    if (sessionState === 'awaiting_human') return s.stateAwaiting
    if (sessionState === 'human_active') return s.stateHuman
    if (sessionState === 'auto_active') return s.stateAuto
    return null
  }

  function renderConversationRow(conv: ConversationRow) {
    const label = statusLabel(conv.sessionState)
    const labelStyle = statusStyle(conv.sessionState)
    return (
      <div
        key={conv.telegramId}
        onClick={() => openConversation(conv.telegramId)}
        style={s.convRow}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={s.convName}>{conversationName(conv)}</span>
            <span style={s.convTime}>{fmtTime(conv.lastAt)}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
            <div style={s.convPreview}>
              {conv.lastMessage.length > 40 ? conv.lastMessage.slice(0, 40) + '…' : conv.lastMessage}
            </div>
            {label && labelStyle && <span style={labelStyle}>{label}</span>}
          </div>
          {conv.tenantName && (
            <div style={s.convSource}>{conv.tenantName}</div>
          )}
          {conv.leadContext && (
            <div style={s.convSource}>
              Lead · {conv.leadContext.storeName} · {conv.leadContext.source}
              {conv.leadContext.campaign ? ` / ${conv.leadContext.campaign}` : ''}
              {conv.leadContext.identitySource === 'SUPPORT' ? ' · 客服上下文' : ' · 已绑定申请人'}
            </div>
          )}
        </div>
        <div style={s.convCount}>客户消息数 {conv.messageCount}</div>
      </div>
    )
  }

  const fmtTime = (iso: string) =>
    new Date(iso).toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    })

  return (
    <div style={{ ...s.appSection, border: '1.5px solid #1677ff22', marginBottom: 12 }}>
      {/* 区块标题 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <div style={{ ...s.appSectionTitle, color: '#1677ff', margin: 0 }}>
          💬 当前会话
          {conversations.length > 0 && (
            <span style={{ ...s.appBadge, background: '#1677ff' }}>{conversations.length}</span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {selected && (
            <button
              onClick={() => { setSelected(null); setThread([]) }}
              style={{ fontSize: 12, color: '#888', background: 'none', border: 'none', cursor: 'pointer' }}
            >
              ← 返回列表
            </button>
          )}
          <button
            onClick={() => { onRefresh(); if (selected) openConversation(selected) }}
            style={{ fontSize: 12, color: '#1677ff', background: 'none', border: 'none', cursor: 'pointer' }}
          >
            刷新
          </button>
        </div>
      </div>

      {/* 会话列表 */}
      {!selected && (
        <>
          {conversations.length === 0 ? (
            <div style={{ fontSize: 13, color: '#ccc', textAlign: 'center', padding: '12px 0' }}>
              暂无客户消息
            </div>
          ) : (
            visibleConversations.map(renderConversationRow)
          )}
          {conversations.length > 5 && (
            <button type="button" style={s.fullWidthGhostBtn} onClick={onToggleAll}>
              {showAll ? '收起会话' : '查看全部会话'}
            </button>
          )}
          <div style={s.archiveBox}>
            <button type="button" style={s.archiveToggle} onClick={() => setShowArchived((value) => !value)}>
              {showArchived ? '收起历史会话' : `查看历史会话（${archivedConversations.length}）`}
            </button>
            <div style={s.archiveHint}>超过 30 天无新客户消息，且不处于人工处理状态</div>
            {showArchived && (
              <div style={{ marginTop: 8 }}>
                {archivedConversations.length === 0 ? (
                  <div style={{ fontSize: 12, color: '#bbb', textAlign: 'center', padding: '8px 0' }}>暂无历史会话</div>
                ) : (
                  archivedConversations.map(renderConversationRow)
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* 会话详情 + 回复 */}
      {selected && selectedConv && (
        <div>
          {/* 客户名称 + 接管按钮 */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, paddingBottom: 8, borderBottom: '1px solid #f0f0f0' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#1a1a1a' }}>
              {conversationName(selectedConv)}
              <span style={{ fontSize: 11, color: '#bbb', marginLeft: 8, fontWeight: 400 }}>
                TG: {selectedConv.telegramId}
              </span>
              {(selectedConv.sessionState === 'human_active' || takeoverDone.has(selectedConv.telegramId)) && (
                <span style={{ fontSize: 10, marginLeft: 8, padding: '1px 6px', borderRadius: 10, background: '#f6ffed', color: '#52c41a', border: '1px solid #b7eb8f' }}>人工接管中</span>
              )}
              {selectedConv.sessionState === 'awaiting_human' && !takeoverDone.has(selectedConv.telegramId) && (
                <span style={{ fontSize: 10, marginLeft: 8, padding: '1px 6px', borderRadius: 10, background: '#fff7e6', color: '#fa8c16', border: '1px solid #ffd591' }}>等待接管</span>
              )}
            </div>
            {selectedConv.sessionState !== 'human_active' && !takeoverDone.has(selectedConv.telegramId) && (
              <button
                onClick={() => takeover(selectedConv.telegramId)}
                disabled={takingOver}
                style={{
                  height: 28, padding: '0 12px', fontSize: 11, fontWeight: 600,
                  background: '#1677ff', color: '#fff', border: 'none', borderRadius: 6,
                  cursor: takingOver ? 'not-allowed' : 'pointer',
                  opacity: takingOver ? 0.6 : 1,
                }}
              >
                {takingOver ? '接管中…' : '人工接管'}
              </button>
            )}
          </div>

          {selectedConv.leadContext && (
            <div style={{ background: '#eff6ff', color: '#1e40af', borderRadius: 8, padding: '8px 10px', fontSize: 12, marginBottom: 8 }}>
              销售 Lead：{selectedConv.leadContext.storeName} / {selectedConv.leadContext.ownerName}
              {' · '}{selectedConv.leadContext.source}
              {selectedConv.leadContext.campaign ? ` / ${selectedConv.leadContext.campaign}` : ''}
              {' · '}{selectedConv.leadContext.status}
              {selectedConv.leadContext.stage ? ` · ${selectedConv.leadContext.stage}` : ''}
            </div>
          )}

          {/* 消息气泡区 */}
          <div style={s.threadBox}>
            {loadingThread ? (
              <div style={{ textAlign: 'center', padding: '20px 0' }}>
                <div style={s.spinner} />
                <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
              </div>
            ) : thread.length === 0 ? (
              <div style={{ fontSize: 12, color: '#ccc', textAlign: 'center', padding: '16px 0' }}>暂无记录</div>
            ) : (
              thread.map((msg) => {
                const isOps = msg.sentBy === 'OPS' || msg.sentBy === 'SYSTEM'
                return (
                  <div key={msg.id} style={{ display: 'flex', flexDirection: 'column', alignItems: isOps ? 'flex-end' : 'flex-start', marginBottom: 8 }}>
                    <div style={{ ...s.bubble, ...(isOps ? s.bubbleOps : s.bubbleCustomer) }}>
                      {msg.content}
                    </div>
                    <div style={{ fontSize: 10, color: '#ccc', marginTop: 2 }}>
                      {fmtTime(msg.createdAt)}
                      {isOps && msg.status === 'FAILED' && (
                        <span style={{ color: '#ff4d4f', marginLeft: 4 }}>✕ 发送失败</span>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* 回复输入区 */}
          <div style={{ marginTop: 10 }}>
            <textarea
              style={s.replyArea}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="输入回复内容…"
              rows={3}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) sendReply(selectedConv)
              }}
            />
            {sendError && (
              <div style={{ fontSize: 12, color: '#ff4d4f', marginTop: 4 }}>{sendError}</div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
              <button
                style={{ ...s.sendBtn, opacity: (!replyText.trim() || sending) ? 0.5 : 1 }}
                disabled={!replyText.trim() || sending}
                onClick={() => sendReply(selectedConv)}
              >
                {sending ? '发送中…' : '发送 (Ctrl+Enter)'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── ApplicationsSection ─────────────────────────────────────────────────────

function ApplicationsSection({
  applications,
  onApproved,
}: {
  applications: StoreApplicationRow[]
  onApproved: () => void
}) {
  const [approving, setApproving] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<string | null>(null)
  // approved: id → { notified: boolean }
  const [approved, setApproved] = useState<Record<string, { notified: boolean }>>({})
  const [sending, setSending] = useState<string | null>(null)
  const [sendResult, setSendResult] = useState<Record<string, 'sent' | string>>({})
  // 审批时必须为每个申请明确选择商户类别；不预选任何默认值。
  const [bizById, setBizById] = useState<Record<string, string>>({})

  async function approve(id: string) {
    const businessType = bizById[id]
    if (!businessType) { window.alert('请先选择商户类别'); return }
    const label = OPS_BUSINESS_TYPE_OPTIONS.find((o) => o.value === businessType)?.label ?? businessType
    if (!window.confirm(`确认以「${label}」类别开通该门店？开通后类别只能由运营后台调整。`)) return
    setApproving(id)
    try {
      const r = await apiFetch(`/api/ops/applications/${id}/approve`, {
        method: 'POST', body: JSON.stringify({ businessType }),
      }, OWNER_CTX)
      const body = await r.json()
      if (r.ok && body.ok) {
        setApproved((prev) => ({ ...prev, [id]: { notified: !!body.notified } }))
        onApproved()
      } else {
        window.alert(body.message ?? body.error ?? '审核失败')
      }
    } catch {
      window.alert('网络错误')
    } finally {
      setApproving(null)
    }
  }

  async function resendNotify(id: string) {
    setSending(id)
    setSendResult((prev) => { const n = { ...prev }; delete n[id]; return n })
    try {
      const r = await apiFetch(`/api/ops/applications/${id}/notify`, { method: 'POST' }, OWNER_CTX)
      const body = await r.json()
      if (r.ok && body.ok) {
        setSendResult((prev) => ({ ...prev, [id]: 'sent' }))
      } else {
        setSendResult((prev) => ({ ...prev, [id]: body.message ?? body.error ?? '发送失败' }))
      }
    } catch {
      setSendResult((prev) => ({ ...prev, [id]: '网络错误，请重试' }))
    } finally {
      setSending(null)
    }
  }

  async function reject(id: string, ban: boolean) {
    const reason = window.prompt(ban ? '拒绝并封禁原因（必填）' : '拒绝原因（必填）')
    if (!reason?.trim()) return
    if (ban && !window.confirm('Reject 与 Ban 是两个动作。确认同时禁止该 Telegram 再次创建开店申请？')) return
    setRejecting(id)
    try {
      const r = await apiFetch(`/api/ops/applications/${id}/reject`, {
        method: 'POST', body: JSON.stringify({ reason, ban }),
      }, OWNER_CTX)
      const body = await r.json()
      if (r.ok) onApproved()
      else window.alert(body.error === 'BAN_FORBIDDEN' ? '仅 FK-backed OPS_ADMIN / SUPER_ADMIN 可执行 Ban' : body.error)
    } catch {
      window.alert('网络错误')
    } finally {
      setRejecting(null)
    }
  }

  return (
    <div style={s.appSection}>
      <div style={s.appSectionTitle}>
        📋 开店申请
        <span style={s.appBadge}>{applications.length}</span>
      </div>
      {applications.map((app) => (
        <div key={app.id} style={s.appRow}>
          <div style={s.appInfo}>
            <div style={s.appStoreName}>{app.storeName}</div>
            <div style={s.appMeta}>
              {app.ownerName}
              {app.telegramUsername ? ` · @${app.telegramUsername}` : ` · ID:${app.telegramId}`}
              {' · '}
              {new Date(app.createdAt).toLocaleString('zh-CN', {
                month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
              })}
            </div>
            {approved[app.id] && (
              <div style={{ fontSize: 12, marginTop: 4, color: approved[app.id].notified ? '#52c41a' : '#fa8c16' }}>
                {approved[app.id].notified ? '✓ 已通过，通知已发送' : '✓ 已通过（通知发送失败，请手动补发）'}
              </div>
            )}
            {sendResult[app.id] && (
              <div style={{
                fontSize: 12, marginTop: 2,
                color: sendResult[app.id] === 'sent' ? '#52c41a' : '#ff4d4f',
              }}>
                {sendResult[app.id] === 'sent' ? '✓ 通知已重新发送' : `✕ ${sendResult[app.id]}`}
              </div>
            )}
          </div>
          {!approved[app.id] && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 }}>
              <select
                aria-label="商户类别"
                data-testid={`application-business-type-${app.id}`}
                value={bizById[app.id] ?? ''}
                onChange={(e) => setBizById((prev) => ({ ...prev, [app.id]: e.target.value }))}
                style={{ height: 32, fontSize: 12, borderRadius: 6, border: '1px solid #d9d9d9', background: '#fff', color: '#333' }}
              >
                <option value="">选择商户类别 *</option>
                {OPS_BUSINESS_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <button
                style={{ ...s.approveBtn, opacity: approving === app.id || !bizById[app.id] ? 0.6 : 1 }}
                disabled={approving === app.id || rejecting === app.id || !bizById[app.id]}
                onClick={() => approve(app.id)}
              >
                {approving === app.id ? '处理中…' : '通过'}
              </button>
              <button style={s.sendBtn} disabled={rejecting === app.id} onClick={() => void reject(app.id, false)}>拒绝</button>
              <button style={{ ...s.sendBtn, color: '#cf1322' }} disabled={rejecting === app.id} onClick={() => void reject(app.id, true)}>拒绝 + Ban</button>
            </div>
          )}
          {approved[app.id] && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, flexShrink: 0 }}>
              <span style={s.approvedTag}>✓ 已通过</span>
              <button
                style={{ ...s.sendBtn, opacity: sending === app.id ? 0.6 : 1 }}
                disabled={sending === app.id}
                onClick={() => resendNotify(app.id)}
              >
                {sending === app.id ? '发送中…' : '重新发送通知'}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── CreateForm ───────────────────────────────────────────────────────────────

const TIER_OPTIONS = [
  { value: 'LITE',        label: '轻试用版' },
  { value: 'STANDARD',    label: '标准收银版' },
  { value: 'MULTI_STORE', label: '门店标准化版' },
]

// 商户类别：运营开通门店时必选。取值与 lib/business-type.ts 一致。
const OPS_BUSINESS_TYPE_OPTIONS = [
  { value: 'FOOD',    label: '餐饮' },
  { value: 'RETAIL',  label: '零售' },
  { value: 'SERVICE', label: '服务' },
  { value: 'GENERAL', label: '综合' },
]

function CreateForm({ onCreated, onCancel }: { onCreated: (tenantId: string) => void; onCancel: () => void }) {
  const [form, setForm] = useState({ tenantName: '', storeName: '', tier: 'LITE', businessType: '' })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function set(k: keyof typeof form, v: string) { setForm((f) => ({ ...f, [k]: v })) }

  async function submit() {
    if (!form.tenantName.trim()) {
      setError('请填写商户名')
      return
    }
    if (!form.storeName.trim()) {
      setError('请填写门店名')
      return
    }
    if (!form.businessType) {
      setError('请选择商户类别')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const r = await apiFetch('/api/ops/tenants', {
        method: 'POST',
        body: JSON.stringify(form),
      }, OWNER_CTX)
      const body = await r.json()
      if (r.ok) onCreated(body.tenantId)
      else setError(body.message ?? body.error ?? '创建失败')
    } catch {
      setError('网络错误，请重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div style={s.createForm}>
      <div style={s.formTitle}>新增商户</div>
      <div style={s.formGrid}>
        <Field label="商户名 *" value={form.tenantName} onChange={(v) => set('tenantName', v)} placeholder="张记超市" />
        <Field label="门店名 *" value={form.storeName} onChange={(v) => set('storeName', v)} placeholder="请输入门店名称 / សូមបញ្ចូលឈ្មោះហាង" />
      </div>
      <div style={{ marginTop: 12 }}>
        <div style={s.fieldLabel}>产品档次</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          {TIER_OPTIONS.map(({ value, label }) => {
            const tm = TIER_META[value]
            const active = form.tier === value
            return (
              <button
                key={value}
                type="button"
                onClick={() => set('tier', value)}
                style={{
                  flex: 1, height: 34, border: `1.5px solid ${active ? tm.border : '#e8e8e8'}`,
                  borderRadius: 6, fontSize: 12, fontWeight: active ? 700 : 400,
                  background: active ? tm.bg : '#f5f5f5', color: active ? tm.color : '#888',
                  cursor: 'pointer',
                }}
              >{label}</button>
            )
          })}
        </div>
      </div>
      <div style={{ marginTop: 12 }}>
        <div style={s.fieldLabel}>商户类别 *（开通后只能由运营后台调整）</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          {OPS_BUSINESS_TYPE_OPTIONS.map(({ value, label }) => {
            const active = form.businessType === value
            return (
              <button
                key={value}
                type="button"
                data-testid={`create-business-type-${value}`}
                aria-pressed={active}
                onClick={() => set('businessType', value)}
                style={{
                  flex: 1, height: 34, border: `1.5px solid ${active ? '#1677ff' : '#e8e8e8'}`,
                  borderRadius: 6, fontSize: 12, fontWeight: active ? 700 : 400,
                  background: active ? '#e6f4ff' : '#f5f5f5', color: active ? '#1677ff' : '#888',
                  cursor: 'pointer',
                }}
              >{label}</button>
            )
          })}
        </div>
      </div>
      {error && <div style={s.errorMsg}>{error}</div>}
      <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
        <button style={s.cancelBtn} onClick={onCancel}>取消</button>
        <button style={{ ...s.submitFormBtn, opacity: submitting ? 0.7 : 1 }} disabled={submitting} onClick={submit}>
          {submitting ? '创建中…' : '确认创建'}
        </button>
      </div>
      <p style={{ ...s.emptyHint, marginTop: 10 }}>老板账号自动生成，创建后跳转详情页生成绑定码</p>
    </div>
  )
}

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div>
      <div style={s.fieldLabel}>{label}</div>
      <input style={s.fieldInput} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s: Record<string, React.CSSProperties> = {
  page: { minHeight: '100vh', background: '#f0f2f5', paddingBottom: 40 },
  header: {
    background: '#1a1a2e', padding: '18px 20px',
    display: 'flex', flexDirection: 'column', gap: 12,
  },
  headerMain: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  },
  headerTitle: { color: '#fff', fontSize: 18, fontWeight: 700 },
  headerSub: { color: 'rgba(255,255,255,0.45)', fontSize: 12, marginTop: 2 },
  sysLink: { color: 'rgba(255,255,255,0.6)', fontSize: 13, textDecoration: 'none' },
  desktopNav: { display: 'flex', gap: 14, alignItems: 'center' },
  mobileNav: {
    position: 'relative',
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    gap: 6,
  },
  mobileNavItem: {
    minWidth: 0,
    height: 34,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '0 6px',
    borderRadius: 8,
    border: '1px solid rgba(255,255,255,0.12)',
    background: 'rgba(255,255,255,0.07)',
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12,
    fontWeight: 600,
    textDecoration: 'none',
    whiteSpace: 'nowrap',
    cursor: 'pointer',
  },
  mobileNavActive: {
    background: 'rgba(22,119,255,0.24)',
    color: '#fff',
    borderColor: 'rgba(145,202,255,0.45)',
  },
  moreMenu: {
    position: 'absolute',
    right: 0,
    top: 40,
    zIndex: 20,
    minWidth: 148,
    padding: 6,
    background: '#fff',
    borderRadius: 10,
    boxShadow: '0 12px 30px rgba(15,23,42,0.2)',
    border: '1px solid #e5e7eb',
  },
  moreMenuItem: {
    display: 'block',
    padding: '10px 12px',
    borderRadius: 8,
    color: '#1f2937',
    fontSize: 13,
    fontWeight: 600,
    textDecoration: 'none',
  },
  createBtn: {
    height: 34, padding: '0 16px', background: '#1677ff', color: '#fff',
    border: 'none', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer', flexShrink: 0,
  },
  body: { maxWidth: 680, margin: '0 auto', padding: '14px 12px' },
  summaryGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
    gap: 8,
    marginBottom: 12,
  },
  summaryTile: {
    background: '#fff',
    borderRadius: 10,
    padding: '10px 8px',
    boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
    border: '1px solid #eef2f7',
  },
  summaryValue: { fontSize: 18, fontWeight: 800, color: '#111827', lineHeight: 1.1 },
  summaryLabel: { fontSize: 11, color: '#8c8c8c', marginTop: 4, whiteSpace: 'nowrap' },
  workGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 10,
    marginBottom: 12,
  },
  renewalQueue: {
    marginBottom: 12,
  },
  queueSection: {
    background: '#fff',
    borderRadius: 12,
    padding: '14px 14px',
    boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
    border: '1px solid #eef2f7',
    minWidth: 0,
  },
  queueHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  queueTitle: { fontSize: 14, fontWeight: 800, color: '#1f2937' },
  queueCount: {
    minWidth: 22,
    height: 22,
    padding: '0 7px',
    borderRadius: 12,
    background: '#eff6ff',
    color: '#1677ff',
    fontSize: 12,
    fontWeight: 800,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  queueEmpty: {
    minHeight: 74,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    background: '#f9fafb',
    color: '#9ca3af',
    fontSize: 13,
    textAlign: 'center',
    padding: '0 12px',
  },
  queueCard: {
    border: '1px solid #eef2f7',
    borderRadius: 10,
    padding: '10px 12px',
    background: '#fff',
    minWidth: 0,
  },
  renewalCard: {
    display: 'block',
    border: '1px solid #eef2f7',
    borderRadius: 10,
    padding: '10px 12px',
    background: '#fff',
    minWidth: 0,
    textDecoration: 'none',
  },
  renewalStatus: {
    flexShrink: 0,
    borderRadius: 12,
    padding: '2px 8px',
    border: '1px solid',
    fontSize: 11,
    fontWeight: 800,
  },
  queueCardTop: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 4,
  },
  queueMerchantName: {
    fontSize: 14,
    fontWeight: 800,
    color: '#111827',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  queueMeta: {
    fontSize: 11,
    color: '#8c8c8c',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  issueBadge: {
    flexShrink: 0,
    borderRadius: 12,
    padding: '2px 8px',
    background: '#fff7e6',
    color: '#fa8c16',
    border: '1px solid #ffd591',
    fontSize: 11,
    fontWeight: 800,
  },
  issueLine: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    minWidth: 0,
  },
  issueDot: {
    width: 6,
    height: 6,
    borderRadius: '50%',
    background: '#fa8c16',
    flexShrink: 0,
  },
  issueText: {
    fontSize: 12,
    color: '#1f2937',
    fontWeight: 700,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  issueMore: {
    flexShrink: 0,
    fontSize: 11,
    color: '#fa8c16',
    fontWeight: 800,
  },
  queueFooter: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 8,
  },
  healthLink: {
    flexShrink: 0,
    color: '#1677ff',
    fontSize: 12,
    fontWeight: 800,
    textDecoration: 'none',
  },
  ownerOk: {
    flexShrink: 0,
    borderRadius: 12,
    padding: '2px 8px',
    background: '#f6ffed',
    color: '#389e0d',
    border: '1px solid #b7eb8f',
    fontSize: 11,
    fontWeight: 800,
  },
  ownerWarn: {
    flexShrink: 0,
    borderRadius: 12,
    padding: '2px 8px',
    background: '#fff7e6',
    color: '#fa8c16',
    border: '1px solid #ffd591',
    fontSize: 11,
    fontWeight: 800,
  },
  activityGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    gap: 6,
    marginTop: 8,
  },
  activityLabel: { fontSize: 10, color: '#9ca3af', marginBottom: 2 },
  activityValue: {
    fontSize: 11,
    color: '#374151',
    fontWeight: 700,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  sectionHead: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    margin: '4px 0 10px',
  },
  sectionTitle: { fontSize: 14, fontWeight: 800, color: '#1f2937' },
  textBtn: {
    border: 'none',
    background: 'transparent',
    color: '#1677ff',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
  },
  fullWidthGhostBtn: {
    width: '100%',
    height: 36,
    margin: '2px 0 12px',
    border: '1px solid #dbeafe',
    borderRadius: 8,
    background: '#eff6ff',
    color: '#1677ff',
    fontSize: 13,
    fontWeight: 700,
    cursor: 'pointer',
  },

  card: {
    display: 'block', background: '#fff', borderRadius: 12, padding: '14px 16px',
    marginBottom: 10, boxShadow: '0 1px 4px rgba(0,0,0,0.06)', textDecoration: 'none',
    color: 'inherit', cursor: 'pointer',
  },
  cardTop: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  cardName: { fontSize: 16, fontWeight: 700, color: '#1a1a1a' },
  statusBadge: {
    fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 10,
    border: '1px solid', letterSpacing: '0.02em',
  },
  cardId: { fontSize: 11, color: '#ccc', fontFamily: 'monospace', marginBottom: 12 },
  statsRow: { display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  statPill: {
    display: 'flex', alignItems: 'center', gap: 4, background: '#f8f8f8',
    borderRadius: 6, padding: '4px 10px', border: '1px solid #f0f0f0',
  },
  statIcon: { fontSize: 13 },
  statLabel: { fontSize: 11, color: '#aaa' },
  statValue: { fontSize: 13, fontWeight: 700 },
  cardFooter: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  cardMeta: { fontSize: 12, color: '#bbb' },
  cardArrow: { fontSize: 12, color: '#1677ff', fontWeight: 600 },

  createForm: {
    background: '#fff', borderRadius: 12, padding: '18px 16px',
    marginBottom: 12, boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
    border: '1.5px solid #1677ff33',
  },
  formTitle: { fontSize: 14, fontWeight: 700, color: '#1677ff', marginBottom: 14 },
  formGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 },
  fieldLabel: { fontSize: 12, color: '#888', marginBottom: 4 },
  fieldInput: {
    width: '100%', height: 38, border: '1.5px solid #e8e8e8', borderRadius: 6,
    padding: '0 10px', fontSize: 14, outline: 'none', boxSizing: 'border-box',
  },
  errorMsg: { fontSize: 13, color: '#ff4d4f', marginTop: 8 },
  cancelBtn: {
    height: 38, padding: '0 18px', background: '#f5f5f5', border: '1px solid #e0e0e0',
    borderRadius: 6, fontSize: 13, cursor: 'pointer',
  },
  submitFormBtn: {
    flex: 1, height: 38, background: '#1677ff', color: '#fff',
    border: 'none', borderRadius: 6, fontSize: 14, fontWeight: 600, cursor: 'pointer',
  },

  center: {
    minHeight: '100vh', display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', gap: 12, background: '#f0f2f5',
  },
  spinner: {
    width: 32, height: 32, borderRadius: '50%', border: '3px solid #e8e8e8',
    borderTopColor: '#1677ff', animation: 'spin 0.8s linear infinite',
  },
  backLink: { fontSize: 14, color: '#1677ff', textDecoration: 'none' },
  emptyHint: { fontSize: 13, color: '#bbb', textAlign: 'center', padding: '20px 0' },

  appSection: {
    background: '#fff', borderRadius: 12, padding: '14px 16px',
    marginBottom: 12, boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
    border: '1.5px solid #fa8c1633',
  },
  appSectionTitle: {
    fontSize: 13, fontWeight: 700, color: '#fa8c16', marginBottom: 10,
    display: 'flex', alignItems: 'center', gap: 6,
  },
  appBadge: {
    fontSize: 11, fontWeight: 700, background: '#fa8c16', color: '#fff',
    borderRadius: 10, padding: '1px 7px',
  },
  appRow: {
    display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10,
    padding: '10px 0', borderTop: '1px solid #f5f5f5',
  },
  appInfo: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 },
  appStoreName: { fontSize: 14, fontWeight: 700, color: '#1a1a1a' },
  appMeta: { fontSize: 12, color: '#8c8c8c' },
  approveBtn: {
    height: 32, padding: '0 14px', background: '#52c41a', color: '#fff',
    border: 'none', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer', flexShrink: 0,
  },
  approvedTag: {
    fontSize: 12, color: '#52c41a', fontWeight: 600, flexShrink: 0,
  },
  sendBtn: {
    height: 32, padding: '0 16px', background: '#1677ff', color: '#fff',
    border: 'none', borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: 'pointer', flexShrink: 0,
  },

  // conversations
  convRow: {
    display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0',
    borderTop: '1px solid #f5f5f5', cursor: 'pointer',
  },
  convAvatar: {
    width: 36, height: 36, borderRadius: '50%', background: '#e6f4ff',
    border: '1.5px solid #91caff', display: 'flex', alignItems: 'center',
    justifyContent: 'center', fontSize: 14, fontWeight: 700, color: '#1677ff', flexShrink: 0,
  },
  convName: { fontSize: 13, fontWeight: 600, color: '#1a1a1a' },
  convTime: { fontSize: 11, color: '#bbb' },
  convPreview: { fontSize: 12, color: '#888', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  convSource: { fontSize: 10, color: '#b7b7b7', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  convCount: {
    minWidth: 66, height: 22, borderRadius: 12, background: '#eef6ff', color: '#1677ff',
    fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center',
    padding: '0 7px', flexShrink: 0, whiteSpace: 'nowrap',
  },
  stateAwaiting: {
    fontSize: 10, padding: '1px 6px', borderRadius: 10,
    background: '#fff7e6', color: '#fa8c16', border: '1px solid #ffd591', whiteSpace: 'nowrap',
  },
  stateHuman: {
    fontSize: 10, padding: '1px 6px', borderRadius: 10,
    background: '#f6ffed', color: '#52c41a', border: '1px solid #b7eb8f', whiteSpace: 'nowrap',
  },
  stateAuto: {
    fontSize: 10, padding: '1px 6px', borderRadius: 10,
    background: '#f5f5f5', color: '#8c8c8c', border: '1px solid #e5e7eb', whiteSpace: 'nowrap',
  },
  archiveBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTop: '1px dashed #e5e7eb',
  },
  archiveToggle: {
    border: 'none',
    background: 'transparent',
    color: '#1677ff',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
    padding: 0,
  },
  archiveHint: { fontSize: 11, color: '#b7b7b7', marginTop: 4 },

  // thread
  threadBox: {
    maxHeight: 280, overflowY: 'auto', padding: '8px 0',
    borderTop: '1px solid #f0f0f0', borderBottom: '1px solid #f0f0f0',
  },
  bubble: {
    maxWidth: '75%', padding: '8px 12px', borderRadius: 12,
    fontSize: 13, lineHeight: 1.5, wordBreak: 'break-word',
  },
  bubbleCustomer: { background: '#f5f5f5', color: '#1a1a1a', borderBottomLeftRadius: 4 },
  bubbleOps: { background: '#1677ff', color: '#fff', borderBottomRightRadius: 4 },

  replyArea: {
    width: '100%', border: '1.5px solid #e8e8e8', borderRadius: 8,
    padding: '8px 10px', fontSize: 13, outline: 'none',
    boxSizing: 'border-box', resize: 'none', fontFamily: 'inherit',
  } as React.CSSProperties,
}

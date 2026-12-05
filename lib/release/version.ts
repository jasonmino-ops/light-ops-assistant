/**
 * lib/release/version.ts — GET /api/version 的纯函数构造器（ES-RELEASE-MANAGEMENT-01 P1）
 *
 * 版本真源：
 * - webSha：部署环境的 VERCEL_GIT_COMMIT_SHA（Production = release 分支 head）；本地或非 Vercel 环境为 null。
 * - 其余字段：lib/release/current-release.json（人工维护，随 release record 更新）。
 *
 * 本模块不读数据库、不读请求头、不含任何密钥；min.desktop / min.addon 在 P1 为 null（不阻断，见 02-MVP设计方案 §5.1 / §5.2）；
 * min.tray 只记录已运行的 Tray 426 协商版本 0.1.3（当前实现为精确匹配而非 >=，见 lib/es-tray-relay/auth.ts），本模块不执行任何阻断。
 */

import currentRelease from './current-release.json'

export type ComponentChannels = Record<string, string | null>

export type CurrentReleaseFile = {
  schemaVersion: number
  releaseId: string | null
  summary: string | null
  industryScope: string[]
  components: Record<string, ComponentChannels>
  min: Record<string, string | null>
  paused: string[]
}

export type VersionPayload = {
  schemaVersion: 1
  webSha: string | null
  webShaShort: string | null
  webRef: string | null
  environment: 'production' | 'preview' | 'development' | 'unknown'
  releaseId: string | null
  summary: string | null
  industryScope: string[]
  components: Record<string, ComponentChannels>
  min: Record<string, string | null>
  paused: string[]
  generatedAt: string
}

const FULL_SHA = /^[a-f0-9]{40}$/

export function normalizeSha(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const sha = value.trim().toLowerCase()
  return FULL_SHA.test(sha) ? sha : null
}

export function normalizeEnvironment(value: unknown): VersionPayload['environment'] {
  if (value === 'production' || value === 'preview' || value === 'development') return value
  return 'unknown'
}

export function assertCurrentReleaseFile(input: unknown): CurrentReleaseFile {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('CURRENT_RELEASE_INVALID')
  const file = input as Record<string, unknown>
  if (file.schemaVersion !== 1) throw new Error('CURRENT_RELEASE_SCHEMA_VERSION')
  if (file.releaseId !== null && typeof file.releaseId !== 'string') throw new Error('CURRENT_RELEASE_RELEASE_ID')
  if (file.summary !== null && typeof file.summary !== 'string') throw new Error('CURRENT_RELEASE_SUMMARY')
  if (!Array.isArray(file.industryScope) || !file.industryScope.every((v) => typeof v === 'string')) {
    throw new Error('CURRENT_RELEASE_INDUSTRY_SCOPE')
  }
  if (!file.components || typeof file.components !== 'object') throw new Error('CURRENT_RELEASE_COMPONENTS')
  if (!file.min || typeof file.min !== 'object') throw new Error('CURRENT_RELEASE_MIN')
  if (!Array.isArray(file.paused) || !file.paused.every((v) => typeof v === 'string')) throw new Error('CURRENT_RELEASE_PAUSED')
  return {
    schemaVersion: 1,
    releaseId: file.releaseId as string | null,
    summary: file.summary as string | null,
    industryScope: file.industryScope as string[],
    components: file.components as Record<string, ComponentChannels>,
    min: file.min as Record<string, string | null>,
    paused: file.paused as string[],
  }
}

export function buildVersionPayload(input: {
  env: Record<string, string | undefined>
  current?: unknown
  now?: Date
}): VersionPayload {
  const current = assertCurrentReleaseFile(input.current ?? currentRelease)
  const webSha = normalizeSha(input.env.VERCEL_GIT_COMMIT_SHA)
  const webRef = typeof input.env.VERCEL_GIT_COMMIT_REF === 'string' && input.env.VERCEL_GIT_COMMIT_REF.trim()
    ? input.env.VERCEL_GIT_COMMIT_REF.trim()
    : null
  return {
    schemaVersion: 1,
    webSha,
    webShaShort: webSha ? webSha.slice(0, 9) : null,
    webRef,
    environment: normalizeEnvironment(input.env.VERCEL_ENV),
    releaseId: current.releaseId,
    summary: current.summary,
    industryScope: [...current.industryScope],
    components: current.components,
    min: current.min,
    paused: [...current.paused],
    generatedAt: (input.now ?? new Date()).toISOString(),
  }
}

#!/usr/bin/env node
/**
 * scripts/governance/release-candidates.mjs — 按需发布候选清单（ES-RELEASE-MANAGEMENT-01 P1）
 *
 * 只读列出 <release-ref>..<main-ref> 之间的非 merge 提交，按改动路径给出：
 *   - docsOnly：是否仅 docs/ 与治理说明
 *   - deliveryClass：WEB / DESKTOP_SHELL / MIXED（register.json 的交付分类）
 *   - migration：是否触及 prisma/migrations 或 schema
 *   - protectedPaths：命中 docs/change-gates/gate-config.json forbidden_paths 的文件
 *   - industryHint：按路径给出的行业范围提示（COMMON / FOOD / RETAIL），仅供填写 INDUSTRY SCOPE 时参考
 * 并生成 release record 可选字段草稿（summary / industryScope / components）。
 *
 * 不写文件、不改 Git、不授权任何发布。用法：
 *   node scripts/governance/release-candidates.mjs [--release-ref origin/release] [--main-ref origin/main] [--format md|json]
 */

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const DOCS_ONLY_PREFIXES = ['docs/', 'AGENTS.md', 'CLAUDE.md', '.review-handoff/', 'Claude outputs/']
const DESKTOP_PREFIXES = ['desktop/', 'packages/', 'e-shop-tray/']
const MIGRATION_PREFIXES = ['prisma/migrations/', 'prisma/schema.prisma']
const INDUSTRY_HINTS = [
  { prefix: 'lib/dine-in/', scope: 'FOOD' },
  { prefix: 'lib/tablet/', scope: 'FOOD' },
  { prefix: 'app/desktop/dine-in/', scope: 'FOOD' },
  { prefix: 'app/desktop/tablet/', scope: 'FOOD' },
  { prefix: 'app/api/dine-in/', scope: 'FOOD' },
  { prefix: 'app/api/tablet', scope: 'FOOD' },
  { prefix: 'lib/product-unit.ts', scope: 'RETAIL' },
]

function git(args, cwd = repoRoot) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

function startsWithAny(path, prefixes) {
  return prefixes.some((p) => path === p || path.startsWith(p))
}

export function loadGateConfig(root = repoRoot) {
  const raw = readFileSync(resolve(root, 'docs/change-gates/gate-config.json'), 'utf8')
  return JSON.parse(raw)
}

export function isProtectedPath(path, gateConfig) {
  const abs = gateConfig?.forbidden_paths?.absolute ?? []
  const globs = gateConfig?.forbidden_paths?.glob_patterns ?? []
  if (abs.some((a) => path === a || path.startsWith(a.endsWith('/') ? a : `${a}/`))) return true
  return globs.some((g) => path.startsWith(g.replace(/\*\*.*$/, '')))
}

export function classifyPaths(paths, gateConfig) {
  const files = [...paths].filter(Boolean)
  const nonDocs = files.filter((f) => !startsWithAny(f, DOCS_ONLY_PREFIXES))
  const docsOnly = nonDocs.length === 0
  const desktop = nonDocs.filter((f) => startsWithAny(f, DESKTOP_PREFIXES))
  const web = nonDocs.filter((f) => !startsWithAny(f, DESKTOP_PREFIXES))
  let deliveryClass = 'NONE'
  if (!docsOnly) {
    if (desktop.length > 0 && web.length > 0) deliveryClass = 'MIXED'
    else if (desktop.length > 0) deliveryClass = 'DESKTOP_SHELL'
    else deliveryClass = 'WEB'
  }
  const migration = files.some((f) => startsWithAny(f, MIGRATION_PREFIXES))
  const protectedPaths = gateConfig ? files.filter((f) => isProtectedPath(f, gateConfig)) : []
  const hints = new Set()
  for (const f of nonDocs) for (const h of INDUSTRY_HINTS) if (f.startsWith(h.prefix)) hints.add(h.scope)
  const industryHint = hints.size === 0 ? ['COMMON'] : [...hints].sort()
  return { docsOnly, deliveryClass, migration, protectedPaths, industryHint, fileCount: files.length }
}

function assertRef(name, value) {
  if (typeof value !== 'string' || value.length === 0 || value.startsWith('-') || /\s/.test(value)) {
    throw new Error(`invalid ${name}: ${JSON.stringify(value)}`)
  }
  return value
}

export function parseArgs(argv) {
  const out = { releaseRef: 'origin/release', mainRef: 'origin/main', format: 'md' }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--release-ref') out.releaseRef = assertRef('--release-ref', argv[++i])
    else if (a === '--main-ref') out.mainRef = assertRef('--main-ref', argv[++i])
    else if (a === '--format') out.format = argv[++i]
    else throw new Error(`unknown argument: ${a}`)
  }
  if (!['md', 'json'].includes(out.format)) throw new Error(`unsupported --format ${out.format}`)
  return out
}

export function collectCandidates({ releaseRef, mainRef, root = repoRoot }) {
  const gateConfig = loadGateConfig(root)
  const mergeBase = git(['merge-base', mainRef, releaseRef], root)
  const commits = git(['rev-list', '--no-merges', '--reverse', `${releaseRef}..${mainRef}`], root)
    .split('\n')
    .filter(Boolean)
  const items = commits.map((sha) => {
    const [short, date, subject] = git(['log', '-1', '--format=%h%x00%ad%x00%s', '--date=short', sha], root).split('\0')
    const paths = git(['diff-tree', '--no-commit-id', '--name-only', '-r', sha], root).split('\n').filter(Boolean)
    const cls = classifyPaths(paths, gateConfig)
    return { sha, short, date, subject, ...cls, paths }
  })
  return {
    generatedAt: new Date().toISOString(),
    releaseRef,
    releaseSha: git(['rev-parse', releaseRef], root),
    mainRef,
    mainSha: git(['rev-parse', mainRef], root),
    mergeBase,
    counts: {
      total: items.length,
      docsOnly: items.filter((i) => i.docsOnly).length,
      code: items.filter((i) => !i.docsOnly).length,
      migration: items.filter((i) => i.migration).length,
    },
    items,
    recordDraft: {
      summary: null,
      industryScope: [...new Set(items.filter((i) => !i.docsOnly).flatMap((i) => i.industryHint))].sort(),
      components: items.some((i) => i.deliveryClass !== 'WEB' && i.deliveryClass !== 'NONE') ? { desktop: 'REQUIRES_DESKTOP_RELEASE' } : {},
    },
  }
}

export function renderMarkdown(result) {
  const lines = []
  lines.push(`# 按需发布候选清单（${result.releaseRef} → ${result.mainRef}）`)
  lines.push('')
  lines.push(`- 生成时间：${result.generatedAt}`)
  lines.push(`- ${result.releaseRef}：\`${result.releaseSha.slice(0, 9)}\`；${result.mainRef}：\`${result.mainSha.slice(0, 9)}\`；merge-base：\`${result.mergeBase.slice(0, 9)}\``)
  lines.push(`- 非 merge 提交 ${result.counts.total} 个：docs-only ${result.counts.docsOnly}，含代码 ${result.counts.code}，含 migration ${result.counts.migration}`)
  lines.push('')
  lines.push('| commit | 日期 | 主题 | 交付分类 | migration | 受保护路径 | 行业提示 |')
  lines.push('|---|---|---|---|---|---|---|')
  for (const i of result.items) {
    const protectedCell = i.protectedPaths.length ? i.protectedPaths.join('<br>') : '—'
    lines.push(`| \`${i.short}\` | ${i.date} | ${i.subject.replace(/\|/g, '\\|')} | ${i.docsOnly ? 'DOCS' : i.deliveryClass} | ${i.migration ? '**是**' : '否'} | ${protectedCell} | ${i.industryHint.join(', ')} |`)
  }
  lines.push('')
  lines.push('## release record 可选字段草稿')
  lines.push('')
  lines.push('```json')
  lines.push(JSON.stringify(result.recordDraft, null, 2))
  lines.push('```')
  lines.push('')
  lines.push('> 本清单只读生成，不构成就绪判定或发布授权；就绪状态须对照各任务的 Release / Acceptance 记录人工确认。')
  return lines.join('\n')
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const args = parseArgs(process.argv.slice(2))
  const result = collectCandidates(args)
  process.stdout.write(args.format === 'json' ? `${JSON.stringify(result, null, 2)}\n` : `${renderMarkdown(result)}\n`)
}

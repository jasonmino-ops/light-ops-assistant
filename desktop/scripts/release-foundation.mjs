#!/usr/bin/env node

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  access,
  mkdir,
  readdir,
  readFile,
  stat,
  writeFile,
} from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { ADDON_VERSION } from './single-installer-contract.mjs'

const require = createRequire(import.meta.url)
const { evaluateFile, validateException } = require('../../scripts/guards/check-change-scope.js')
const { readUsbFrontSuccessor } = require('../../scripts/governance/es-print-usb-baseline-01.cjs')
const { readUnifiedPrintSuccessor } = require('../../scripts/governance/es-print-unified-integration-01.cjs')
const { readDirectShiftSuccessor } = require('../../scripts/governance/es-shift-report-direct-print-01.cjs')
const { readLf01aPrintFrozenSuccessor } = require('../../tests/support/lf01a-print-frozen-successor.cjs')
const { validateRegister, validatePilot, validatePilotSourcePaths } = require('../../scripts/governance/delivery-classification.cjs')

const scriptDir = resolve(fileURLToPath(new URL('.', import.meta.url)))
const desktopDir = resolve(scriptDir, '..')
const repoRoot = resolve(desktopDir, '..')

const BASELINE_FREEZE_TAG = '0d5e221aaec8a325a71372591c39e4fdb4c914a3'
const DEFAULT_PROVIDER_COMMIT = '7785be145d5259991038d17839d322e2694e338c'
const RISK_REGISTER_PATH = 'docs/governance/ES-ENGINEERING-RISK-BASED-DELIVERY-01-register.json'
const PROVENANCE_SCHEMA = 'ep-mb3-07a.release-provenance.v1'
const PHASE1_DESKTOP_VERSION = '0.2.0-pilot.2'
const PHASE1_UPDATE_METADATA_NAME = 'latest.yml'
// ES-RELEASE-MANAGEMENT-01 P2 ⑨⑩: rc channel, rc frozen-boundary admission record, compatibility matrix.
// Only the P2 rc line (0.4.0-rc.N) is admitted here; the historical 0.3.0-rc.N candidates keep their exact
// policies through the version dispatch at the top of runPolicy.
const P2_RC_VERSION_PATTERN = /^0\.4\.0-rc\.(0|[1-9]\d*)$/
const P2_RC_ADMISSION_PATH = 'docs/releases/ES-RELEASE-MANAGEMENT-01/p2-rc-frozen-boundary-admission.json'
const COMPAT_MATRIX_PATH = 'desktop/compat-matrix.json'
const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/
const COMPONENT_VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/
const SHA_MANIFEST_NAME = 'SHA256SUMS.txt'
const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/
const HASH_LINE_PATTERN = /^([a-fA-F0-9]{64})  (.+)$/
const SECRET_PATTERN =
  /(GH_TOKEN|GITHUB_TOKEN|SECRET|PASSWORD|Authorization|Bearer|deviceToken|activation credential|certificate password|WIN_CSC|CSC_KEY)/i

export const FROZEN_BOUNDARY_GROUPS = [
  {
    label: '06A Cloud Activation Contract',
    paths: ['docs/milestone-b/EP-MB3-06A-CLOUD-DESKTOP-ACTIVATION-API-CONTRACT.md'],
  },
  {
    label: 'ActivationRuntime',
    paths: ['desktop/src/main/activation/activationRuntime.ts'],
  },
  {
    label: 'CredentialStore',
    paths: ['desktop/src/main/activation/credentialStore.ts'],
  },
  {
    label: 'main startup gate',
    paths: ['desktop/src/main/main.ts'],
  },
  {
    label: 'WindowManager',
    paths: ['desktop/src/main/windowManager.ts'],
  },
  {
    label: 'Runtime Core',
    paths: ['desktop/src/main/hrt'],
  },
  {
    label: 'Provider Contract',
    paths: ['packages/hrt-contract'],
  },
  {
    label: 'Prisma',
    paths: ['prisma'],
  },
  {
    label: 'Payment',
    paths: ['app/api/payments', 'app/api/sales', 'app/api/orders'],
  },
  {
    label: 'Printer',
    paths: ['lib/cloudPrinter.ts', 'app/api/print', 'app/api/printer'],
  },
  {
    label: 'Scanner',
    paths: ['app/sale', 'app/components/Scanner', 'desktop/src/main/hardware'],
  },
  {
    label: 'cashier/customer/mobile business',
    paths: ['app/cashier', 'app/menu', 'app/m', 'app/home', 'app/invite', 'app/table-qrcodes', 'app/records'],
  },
]

const FROZEN_BOUNDARY_SUCCESSORS = new Map([
  ['ActivationRuntime', '227146b9e215e1441082c04e8941de8611592226'],
  ['main startup gate', '227146b9e215e1441082c04e8941de8611592226'],
  ['WindowManager', '17c764427f1e53288dedb82a1965b1365c1ded3d'],
  ['Scanner', '8317b4c2bd0ee0a90b7df4b2fe64b3489ebd6a99'],
  ['Prisma', 'cb55c5a9e78cb7f80c8295a0387bb82cb0af8494'],
  ['cashier/customer/mobile business', '8fdf9b310a9b23e1e3c9e02cf88ec2790a9f879c'],
])

// Four independent historical anchors take effect only in the exact,
// newly authorized software-closure composition.
const SOFTWARE_CLOSURE_FOUNDATION_SUCCESSORS = new Map([
  ['Scanner', '5211e38dd2d3c1636f76673ab3dd2816a9657b12'],
  ['Prisma', '52bdd9836327505623177b4624920fb6d0a277ed'],
  ['Payment', '52bdd9836327505623177b4624920fb6d0a277ed'],
  ['cashier/customer/mobile business', '5211e38dd2d3c1636f76673ab3dd2816a9657b12'],
])

function parseArgs(argv) {
  const args = {}
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index]
    if (!value.startsWith('--')) {
      throw new Error(`unexpected argument: ${value}`)
    }
    const key = value.slice(2)
    const next = argv[index + 1]
    if (next == null || next.startsWith('--')) {
      args[key] = true
    } else {
      args[key] = next
      index += 1
    }
  }
  return args
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

function git(args) {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function gitBytes(args) {
  return execFileSync('git', args, {
    cwd: repoRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function gitIsAncestor(ancestor, descendant) {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', ancestor, descendant], {
      cwd: repoRoot,
      stdio: 'ignore',
    })
    return true
  } catch {
    return false
  }
}

function validateSemver(version) {
  const match = version.match(SEMVER_PATTERN)
  if (!match) throw new Error(`invalid Desktop semver: ${version}`)
  return {
    version,
    prerelease: match[4] ?? null,
  }
}

export function inferReleaseChannel(version) {
  const parsed = validateSemver(version)
  if (parsed.prerelease == null) return 'stable'
  const prereleaseParts = parsed.prerelease.split('.')
  if (prereleaseParts[0] === 'pilot') return 'pilot'
  if (prereleaseParts[0] === 'rc') return 'rc'
  throw new Error(`unsupported prerelease channel for Desktop version ${version}`)
}

export function expectedUpdateMetadataName(channel) {
  if (channel === 'pilot') return PHASE1_UPDATE_METADATA_NAME
  // The Desktop updater reads the exact tag's directory with electron-updater's generic provider, whose
  // default channel file is latest.yml; rc therefore publishes the same metadata file name as pilot/stable.
  if (channel === 'rc') return 'latest.yml'
  if (channel === 'stable') return 'latest.yml'
  throw new Error(`unsupported release channel: ${channel}`)
}

function expectedTag(version) {
  return `desktop-v${version}`
}

function expectedInstallerName(version) {
  return `E-Shop-Desktop-Setup-${version}.exe`
}

function expectedReleaseNotesName(version) {
  return `release-notes-${version}.md`
}

function expectedProvenanceName(version) {
  return `release-provenance-${version}.json`
}

function expectedReleaseAssetNames(facts) {
  return [
    facts.installerName,
    `${facts.installerName}.blockmap`,
    facts.updateMetadataName,
    SHA_MANIFEST_NAME,
    expectedProvenanceName(facts.version),
    expectedReleaseNotesName(facts.version),
  ].sort()
}

function expectedShaAssetNames(facts) {
  return expectedReleaseAssetNames(facts).filter((fileName) => fileName !== SHA_MANIFEST_NAME)
}

function expectedProvenanceArtifactNames(facts) {
  return [
    facts.installerName,
    `${facts.installerName}.blockmap`,
    facts.updateMetadataName,
    expectedReleaseNotesName(facts.version),
  ].sort()
}

function isGitHubGeneratedSourceArchive(fileName, facts) {
  const normalized = fileName.toLowerCase()
  const tag = facts.tag.toLowerCase()
  return (
    normalized === `${tag}.zip` ||
    normalized === `${tag}.tar.gz` ||
    normalized === 'source-code.zip' ||
    normalized === 'source-code.tar.gz'
  )
}

function assertSameNames(actualNames, expectedNames, label) {
  const actual = [...actualNames].sort()
  const expected = [...expectedNames].sort()
  assertNoDuplicateNames(actual)
  assertNoDuplicateNames(expected)
  const actualSet = new Set(actual)
  const expectedSet = new Set(expected)
  const missing = expected.filter((fileName) => !actualSet.has(fileName))
  const unexpected = actual.filter((fileName) => !expectedSet.has(fileName))
  if (missing.length > 0 || unexpected.length > 0) {
    throw new Error(
      `${label} mismatch; missing: ${missing.join(', ') || '(none)'}; unexpected: ${
        unexpected.join(', ') || '(none)'
      }`,
    )
  }
}

function assertContainsNames(actualNames, expectedNames, label) {
  assertNoDuplicateNames(actualNames)
  const actual = new Set(actualNames)
  const missing = [...expectedNames].sort().filter((fileName) => !actual.has(fileName))
  if (missing.length > 0) {
    throw new Error(`${label} missing release asset: ${missing.join(', ')}`)
  }
}

async function sha256(path) {
  const hash = createHash('sha256')
  hash.update(await readFile(path))
  return hash.digest('hex')
}

function sha256Bytes(value) {
  return createHash('sha256').update(value).digest('hex')
}

function assertCommitSha(value, label) {
  if (typeof value !== 'string' || !/^[a-f0-9]{40}$/.test(value)) {
    throw new Error(`${label} must be a full lowercase commit SHA`)
  }
}

function gitObjectExists(commit) {
  try {
    execFileSync('git', ['cat-file', '-e', `${commit}^{commit}`], {
      cwd: repoRoot,
      stdio: 'ignore',
    })
    return true
  } catch {
    return false
  }
}

function gitBlobSha256(commit, filePath) {
  try {
    return sha256Bytes(gitBytes(['show', `${commit}:${filePath}`]))
  } catch {
    throw new Error(`missing source file at ${commit}: ${filePath}`)
  }
}

async function fileDescriptor(path) {
  const info = await stat(path)
  return {
    fileName: basename(path),
    byteSize: info.size,
    sha256: await sha256(path),
  }
}

async function assertExists(path, label) {
  try {
    await access(path)
  } catch {
    throw new Error(`missing ${label}: ${path}`)
  }
}

function assertNoDuplicateNames(files) {
  const names = new Set()
  for (const file of files) {
    const name = basename(file)
    if (names.has(name)) throw new Error(`duplicate release asset filename: ${name}`)
    names.add(name)
  }
}

function assertNoSecrets(text, label) {
  if (SECRET_PATTERN.test(text)) {
    throw new Error(`${label} contains forbidden secret-like text`)
  }
}

async function loadReleaseFacts() {
  const desktopPackage = await readJson(join(desktopDir, 'package.json'))
  const rootPackage = await readJson(join(repoRoot, 'package.json'))
  const electronPackage = await readJson(join(desktopDir, 'node_modules/electron/package.json'))
  const electronBuilderPackage = await readJson(join(desktopDir, 'node_modules/electron-builder/package.json'))
  const builderConfig = await readFile(join(desktopDir, 'electron-builder.yml'), 'utf8')
  const version = desktopPackage.version
  const channel = inferReleaseChannel(version)

  return {
    packageName: desktopPackage.name,
    productName: desktopPackage.productName,
    version,
    rootPackageName: rootPackage.name,
    rootPackageVersion: rootPackage.version,
    channel,
    defaultRuntimeChannel: 'stable',
    distributionClass: channel === 'stable' ? 'signed-commercial' : 'unsigned-internal',
    tag: expectedTag(version),
    installerName: expectedInstallerName(version),
    updateMetadataName: expectedUpdateMetadataName(channel),
    electronVersion: electronPackage.version,
    electronBuilderVersion: electronBuilderPackage.version,
    builderConfig,
  }
}

function validateBuilderConfig(facts) {
  const config = facts.builderConfig
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n')
  if (!/artifactName:\s*["']?E-Shop-Desktop-Setup-\$\{version\}\.\$\{ext\}["']?/.test(config)) {
    throw new Error('electron-builder artifactName must include ${version}')
  }
  if (/publish:\s*null/.test(config)) {
    throw new Error('electron-builder publish must not be null for Phase 1 update metadata')
  }
  if (!/provider:\s*github/.test(config)) {
    throw new Error('electron-builder publish provider must be github')
  }
  if (!/owner:\s*jasonmino-ops/.test(config) || !/repo:\s*light-ops-assistant/.test(config)) {
    throw new Error('electron-builder GitHub publish owner/repo mismatch')
  }
  if (/signed-commercial/.test(config)) {
    throw new Error('electron-builder config must not mark unsigned Phase 1 as signed-commercial')
  }
}

/** Which Desktop versions this foundation may build or publish. Everything else fails closed. */
export function assertSupportedReleaseVersion(facts) {
  if (facts.channel === 'pilot') {
    if (facts.version !== PHASE1_DESKTOP_VERSION) {
      throw new Error(`Phase 1 must use ${PHASE1_DESKTOP_VERSION}, got ${facts.version}`)
    }
    return 'EP-MB3-07A-PHASE1-PILOT'
  }
  if (facts.channel === 'rc') {
    if (!P2_RC_VERSION_PATTERN.test(facts.version)) {
      throw new Error(`ES-RELEASE-MANAGEMENT-01 P2 rc must be 0.4.0-rc.N, got ${facts.version}`)
    }
    return 'ES-RELEASE-MANAGEMENT-01-P2-RC'
  }
  throw new Error(`stable channel release is not admitted before the Signed Distribution Gate (got ${facts.version})`)
}

/** P2 ⑩: desktop/compat-matrix.json must describe the Desktop version being built and agree with repository facts. */
export function validateCompatMatrix(matrix, facts) {
  if (!matrix || matrix.schemaVersion !== 1 || !matrix.entries || typeof matrix.entries !== 'object' || Array.isArray(matrix.entries)) {
    throw new Error('compat-matrix must be schemaVersion 1 with an entries object')
  }
  const versions = Object.keys(matrix.entries)
  if (versions.length === 0) throw new Error('compat-matrix has no entries')
  for (const version of versions) {
    const channel = inferReleaseChannel(version)
    const entry = matrix.entries[version]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`compat-matrix entry ${version} must be an object`)
    if (entry.channel !== channel) throw new Error(`compat-matrix entry ${version} channel must be ${channel}`)
    if (entry.cloudApiSchema !== 1) throw new Error(`compat-matrix entry ${version} cloudApiSchema must be 1 (GET /api/version schemaVersion)`)
    if (typeof entry.hrtContract !== 'string' || !SEMVER_PATTERN.test(entry.hrtContract)) {
      throw new Error(`compat-matrix entry ${version} hrtContract must be a semver string`)
    }
    if (typeof entry.providerCommit !== 'string' || !COMMIT_SHA_PATTERN.test(entry.providerCommit)) {
      throw new Error(`compat-matrix entry ${version} providerCommit must be a full commit SHA`)
    }
    if (typeof entry.addonVersion !== 'string' || !COMPONENT_VERSION_PATTERN.test(entry.addonVersion)) {
      throw new Error(`compat-matrix entry ${version} addonVersion is invalid`)
    }
    if (!['none', 'discover-download-only'].includes(entry.updater)) {
      throw new Error(`compat-matrix entry ${version} updater must be none or discover-download-only`)
    }
  }
  const current = matrix.entries[facts.desktopVersion]
  if (!current) throw new Error(`compat-matrix has no entry for Desktop ${facts.desktopVersion}`)
  if (current.hrtContract !== facts.hrtContractVersion) {
    throw new Error(`compat-matrix ${facts.desktopVersion} hrtContract ${current.hrtContract} does not match packages/hrt-contract ${facts.hrtContractVersion}`)
  }
  if (current.providerCommit !== facts.providerCommit) {
    throw new Error(`compat-matrix ${facts.desktopVersion} providerCommit ${current.providerCommit} does not match the pinned Provider commit ${facts.providerCommit}`)
  }
  if (current.addonVersion !== facts.addonVersion) {
    throw new Error(`compat-matrix ${facts.desktopVersion} addonVersion ${current.addonVersion} does not match single-installer-contract ${facts.addonVersion}`)
  }
  return {
    version: facts.desktopVersion,
    channel: current.channel,
    cloudApiSchema: 1,
    hrtContract: current.hrtContract,
    providerCommit: current.providerCommit,
    addonVersion: current.addonVersion,
    updater: current.updater,
    entries: [...versions].sort(),
    result: 'PASS',
  }
}

async function loadCompatFacts(options = {}) {
  const desktopPackage = await readJson(join(desktopDir, 'package.json'))
  const contractPackage = await readJson(join(repoRoot, 'packages/hrt-contract/package.json'))
  const providerCommit = options['provider-commit'] ?? process.env.EP_MB3_PROVIDER_COMMIT ?? DEFAULT_PROVIDER_COMMIT
  if (typeof providerCommit !== 'string' || !COMMIT_SHA_PATTERN.test(providerCommit)) {
    throw new Error('provider commit must be a full lowercase commit SHA')
  }
  return {
    desktopVersion: desktopPackage.version,
    hrtContractVersion: contractPackage.version,
    providerCommit,
    addonVersion: ADDON_VERSION,
  }
}

async function runCompat(options = {}) {
  const matrix = await readJson(join(repoRoot, COMPAT_MATRIX_PATH))
  return validateCompatMatrix(matrix, await loadCompatFacts(options))
}

/**
 * P2 ⑨: the rc line's frozen-boundary admission record. Pure validation; Git ancestry and drift are
 * checked where the snapshot is applied (inspectFrozenBoundary). PENDING keeps the Phase 1 fail-closed
 * behaviour; ADMITTED is a Founder RELEASE-stage decision recorded with admittedBy / admittedAt.
 */
export function evaluateRcAdmission(record) {
  if (!record || record.schemaVersion !== 1 || record.taskId !== 'ES-RELEASE-MANAGEMENT-01-P2' || record.releaseLine !== '0.4.0-rc') {
    throw new Error('rc admission record is not the ES-RELEASE-MANAGEMENT-01-P2 0.4.0-rc record')
  }
  if (!['PENDING_FOUNDER_ADMISSION', 'ADMITTED'].includes(record.status)) {
    throw new Error(`rc admission status is invalid: ${record.status}`)
  }
  if (!record.groups || typeof record.groups !== 'object' || Array.isArray(record.groups)) {
    throw new Error('rc admission record has no groups')
  }
  const labels = new Set(FROZEN_BOUNDARY_GROUPS.map((group) => group.label))
  for (const [label, commit] of Object.entries(record.groups)) {
    if (!labels.has(label)) throw new Error(`rc admission names an unknown frozen group: ${label}`)
    if (typeof commit !== 'string' || !COMMIT_SHA_PATTERN.test(commit)) {
      throw new Error(`rc admission commit for ${label} must be a full commit SHA`)
    }
  }
  if (record.status === 'ADMITTED' &&
    (typeof record.admittedBy !== 'string' || record.admittedBy.trim() === '' ||
      typeof record.admittedAt !== 'string' || Number.isNaN(Date.parse(record.admittedAt)))) {
    throw new Error('ADMITTED rc admission requires admittedBy and admittedAt')
  }
  return { status: record.status, groups: { ...record.groups } }
}

export function inspectFrozenBoundary(options = {}) {
  const baseline = options.baseline ?? BASELINE_FREEZE_TAG
  const allowAuthorizedSuccessors = options.baseline == null
  const usb = allowAuthorizedSuccessors ? readUsbFrontSuccessor(repoRoot) : null
  const unified = allowAuthorizedSuccessors && !usb ? readUnifiedPrintSuccessor(repoRoot) : null
  const directShift = allowAuthorizedSuccessors ? readDirectShiftSuccessor(repoRoot) : null
  const resourceEfficiency = allowAuthorizedSuccessors ? readLf01aPrintFrozenSuccessor(repoRoot) : null
  const frozenBoundary = []
  for (const group of FROZEN_BOUNDARY_GROUPS) {
    const changed = git(['diff', '--name-only', baseline, '--', ...group.paths])
      .split('\n')
      .filter(Boolean)
    const directSnapshot = directShift?.foundationSnapshot(group.label, group.paths)
    const softwareClosureSnapshot = (unified?.allowsFoundationHistory() || directSnapshot)
      ? SOFTWARE_CLOSURE_FOUNDATION_SUCCESSORS.get(group.label)
      : undefined
    // The current main already contains the exact shift-report Cashier
    // successor. Use that subtree only under the separately approved resumption.
    const resumedCashierSnapshot = group.label === 'cashier/customer/mobile business'
      ? unified?.resumedCashierSnapshot()
      : undefined
    const resourceSnapshot = resourceEfficiency?.foundationSnapshot?.(group.label, group.paths)
    // P2 rc line: an ADMITTED record names the exact admitted commit per group; ancestry and no-drift are
    // still enforced below exactly like every other successor snapshot.
    const rcSnapshot = allowAuthorizedSuccessors && options.rcAdmission?.status === 'ADMITTED'
      ? options.rcAdmission.groups[group.label]
      : undefined
    const successorSnapshot = rcSnapshot ?? resourceSnapshot ?? (allowAuthorizedSuccessors
      ? (group.label === 'cashier/customer/mobile business'
        ? (directSnapshot === '304c03695bf904b5e179da8e19de2275eec9ea13'
          ? '332137496dd3578a0a8eb3fcc83e5e835f52aae1' : directSnapshot) ?? resumedCashierSnapshot
        : undefined) ?? softwareClosureSnapshot ?? FROZEN_BOUNDARY_SUCCESSORS.get(group.label)
      : undefined)
    const matchesAuthorizedSuccessor =
      changed.length > 0 &&
      successorSnapshot != null &&
      gitIsAncestor(successorSnapshot, 'HEAD') &&
      git(['diff', '--name-only', successorSnapshot, '--', ...group.paths]) === ''
    const exactUsb = usb?.evaluateReleaseGroup(group.label, successorSnapshot ?? baseline, group.paths)
    const exactStartup = unified?.admitsStartup(group.label, successorSnapshot, group.paths) ||
      (group.label === 'main startup gate' && Boolean(directSnapshot))
    frozenBoundary.push({
      label: group.label,
      status: changed.length === 0 || matchesAuthorizedSuccessor || exactUsb?.admitted || exactStartup ? 'PASS' : 'FAIL',
      ...(exactStartup ? { unifiedPrintSuccessor: 'EXACT_STARTUP_GATE' } : {}),
      ...(exactUsb ? { usbFrontHistoricalPaths: exactUsb.paths } : {}),
      changed,
      ...(matchesAuthorizedSuccessor ? { authorizedSuccessorSnapshot: successorSnapshot } : {}),
      ...(rcSnapshot ? { rcAdmissionSnapshot: rcSnapshot } : {}),
    })
  }
  return frozenBoundary
}

async function runPolicy(options) {
  // This exact internal successor does not alter Phase 1 or write/verify.
  const requestedVersion = (await readJson(join(desktopDir, 'package.json'))).version
  if (requestedVersion === '0.3.0-rc.1') {
    const { runRc1FoundationPolicy } = await import('./rc1-foundation-policy.mjs')
    return runRc1FoundationPolicy(repoRoot, options)
  }
  if (requestedVersion === '0.3.0-rc.2') {
    const { runRc2FoundationPolicy } = await import('./rc2-foundation-policy.mjs')
    return runRc2FoundationPolicy(repoRoot, options)
  }
  if (requestedVersion === '0.3.0-rc.3') {
    const { runRc3FoundationPolicy } = await import('./rc3-foundation-policy.mjs')
    return runRc3FoundationPolicy(repoRoot, options)
  }
  if (requestedVersion === '0.3.0-rc.4') {
    const { runRc4FoundationPolicy } = await import('./rc4-foundation-policy.mjs')
    return runRc4FoundationPolicy(repoRoot, options)
  }
  if (requestedVersion === '0.3.0-rc.6') {
    const { runRc6FoundationPolicy } = await import('./rc6-foundation-policy.mjs')
    return runRc6FoundationPolicy(repoRoot, options)
  }
  if (requestedVersion === '0.3.0-rc.5') {
    const { runRc5FoundationPolicy } = await import('./rc5-foundation-policy.mjs')
    return runRc5FoundationPolicy(repoRoot, options)
  }
  const riskRegister = await readJson(join(repoRoot, RISK_REGISTER_PATH))
  validateRegister(riskRegister)
  const facts = await loadReleaseFacts()
  if (facts.packageName !== 'eshop-desktop') {
    throw new Error(`unexpected Desktop package name: ${facts.packageName}`)
  }
  if (facts.rootPackageName === facts.packageName) {
    throw new Error('root package cannot be the Desktop version source')
  }
  const releaseLine = assertSupportedReleaseVersion(facts)
  validateBuilderConfig(facts)
  const compatMatrix = await runCompat(options)

  const desktopBuildWorkflow = await readFile(join(repoRoot, '.github/workflows/desktop-windows-build.yml'), 'utf8')
  if (/gh\s+release\s+create|gh\s+release\s+upload|contents:\s*write/.test(desktopBuildWorkflow)) {
    throw new Error('ordinary desktop-windows-build workflow must not publish GitHub Releases')
  }

  const pilotWorkflowPath = join(repoRoot, '.github/workflows/desktop-release-pilot.yml')
  let pilotWorkflow = ''
  try {
    pilotWorkflow = await readFile(pilotWorkflowPath, 'utf8')
  } catch {
    if (options['allow-missing-pilot-workflow'] !== true) {
      throw new Error('missing pilot release workflow')
    }
  }
  if (pilotWorkflow) {
    if (!/workflow_dispatch:/.test(pilotWorkflow)) {
      throw new Error('pilot workflow must be manually dispatched')
    }
    if (/\n\s+push:/.test(pilotWorkflow)) {
      throw new Error('pilot workflow must not run on push')
    }
    if (!/environment:\s*pilot-release/.test(pilotWorkflow)) {
      throw new Error('pilot workflow must reference pilot-release environment')
    }
    if (!/contents:\s*write/.test(pilotWorkflow)) {
      throw new Error('pilot release job must explicitly request contents: write')
    }
    if (!/--prerelease/.test(pilotWorkflow)) {
      throw new Error('pilot release must create a GitHub prerelease')
    }
    if (/builder-debug\.yml/.test(pilotWorkflow)) {
      throw new Error('pilot workflow must not publish builder-debug.yml')
    }
    if (/pilot-release\/\*\.yml|desktop\/release\/\*\.yml|desktop\/release\/\*/.test(pilotWorkflow)) {
      throw new Error('pilot workflow must not publish broad release directory globs')
    }
    if (!/Stage allowlisted pilot release assets/.test(pilotWorkflow)) {
      throw new Error('pilot workflow must stage an explicit release asset allowlist')
    }
    if (!/pilot-release-bundle\/latest\.yml/.test(pilotWorkflow) || !/pilot-release\/latest\.yml/.test(pilotWorkflow)) {
      throw new Error('pilot workflow must upload and publish latest.yml through the explicit allowlist')
    }
    // P2 ⑨: the controlled workflow accepts exactly the pilot and rc prerelease channels, keeps the build
    // step at --publish never (assets reach GitHub only through the allowlisted publish job) and validates
    // the compatibility matrix before packaging.
    if (!pilotWorkflow.includes("-notmatch '-(pilot|rc)\\.'")) {
      throw new Error('pilot workflow must accept exactly the pilot and rc prerelease channels')
    }
    if (!/electron-builder --win --x64 --publish never/.test(pilotWorkflow)) {
      throw new Error('pilot workflow build must keep --publish never; release assets go only through the allowlisted publish job')
    }
    if (!/release-foundation\.mjs compat/.test(pilotWorkflow)) {
      throw new Error('pilot workflow must validate desktop/compat-matrix.json')
    }
  }

  const rcAdmission = facts.channel === 'rc'
    ? evaluateRcAdmission(await readJson(join(repoRoot, P2_RC_ADMISSION_PATH)))
    : null
  const frozenBoundary = inspectFrozenBoundary({ ...options, rcAdmission })
  const failed = frozenBoundary.filter((group) => group.status !== 'PASS')
  if (failed.length > 0) {
    const details = frozenBoundary.flatMap(group => (group.usbFrontHistoricalPaths ?? [])
      .map(({ path, status }) => `ES-PRINT-USB-BASELINE-01 ${status} ${path}`))
    if (rcAdmission?.status === 'PENDING_FOUNDER_ADMISSION') {
      details.push(`P2 rc frozen-boundary admission ${P2_RC_ADMISSION_PATH} is PENDING_FOUNDER_ADMISSION`)
    }
    throw new Error([`frozen boundary changed: ${failed.map((group) => group.label).join(', ')}`, ...details].join('\n'))
  }

  return {
    versionSource: 'desktop/package.json',
    rootPackageVersion: facts.rootPackageVersion,
    desktopVersion: facts.version,
    releaseLine,
    releaseChannel: facts.channel,
    defaultRuntimeChannel: facts.defaultRuntimeChannel,
    distributionClass: facts.distributionClass,
    tag: facts.tag,
    installerName: facts.installerName,
    updateMetadataName: facts.updateMetadataName,
    compatMatrix,
    rcAdmission: rcAdmission ? { status: rcAdmission.status, groups: Object.keys(rcAdmission.groups).sort() } : null,
    frozenBoundary,
  }
}

function assertExactPathHashes(sourceCommit, paths, hashes, label) {
  if (!Array.isArray(paths) || paths.length === 0) {
    throw new Error(`${label}.boundaryPaths must be a non-empty array`)
  }
  if (!hashes || typeof hashes !== 'object' || Array.isArray(hashes)) {
    throw new Error(`${label}.authorizedPathSha256 must be an object`)
  }
  const hashPaths = Object.keys(hashes).sort()
  const expectedPaths = [...paths].sort()
  if (hashPaths.length !== expectedPaths.length || hashPaths.some((path, index) => path !== expectedPaths[index])) {
    throw new Error(`${label}.authorizedPathSha256 must exactly cover boundaryPaths`)
  }
  for (const filePath of paths) {
    if (!/^[a-zA-Z0-9._/-]+$/.test(filePath) || filePath.startsWith('/') || filePath.includes('..')) {
      throw new Error(`${label} contains an invalid exact path: ${filePath}`)
    }
    if (!/^[a-f0-9]{64}$/.test(hashes[filePath])) {
      throw new Error(`${label} has an invalid SHA-256 for ${filePath}`)
    }
    if (gitBlobSha256(sourceCommit, filePath) !== hashes[filePath]) {
      throw new Error(`${label} SHA-256 mismatch for ${filePath}`)
    }
  }
}

async function runSourceAcceptance(options) {
  const taskId = options['task-id']
  const sourceCommit = options['source-commit']
  const productionSha = options['production-sha']
  if (typeof taskId !== 'string' || taskId.trim() === '') throw new Error('source-policy requires --task-id')
  assertCommitSha(sourceCommit, 'source-policy --source-commit')
  assertCommitSha(productionSha, 'source-policy --production-sha')

  const register = await readJson(join(repoRoot, RISK_REGISTER_PATH))
  validateRegister(register)
  if (register.schemaVersion !== 'es-risk-based-delivery.register.v1' || register.status !== 'ACTIVE_AFTER_MAIN_MERGE') {
    throw new Error('risk-based delivery register is not active and valid')
  }
  const pilot = register.sourceAcceptancePilots?.find((entry) => entry.taskId === taskId)
  if (!pilot) throw new Error(`unregistered source acceptance task: ${taskId}`)
  validatePilot(pilot)
  if (pilot.sourceCommit !== sourceCommit) {
    throw new Error(`source commit does not match registered task ${taskId}`)
  }
  assertCommitSha(pilot.baselineOriginMain, `${taskId}.baselineOriginMain`)
  if (!gitObjectExists(sourceCommit)) throw new Error(`source commit is unavailable: ${sourceCommit}`)

  const currentOriginMain = git(['rev-parse', 'origin/main'])
  let trustedRegister
  try {
    trustedRegister = JSON.parse(gitBytes(['show', `origin/main:${RISK_REGISTER_PATH}`]).toString('utf8'))
  } catch {
    throw new Error('risk-based delivery Addendum/register is not active in trusted origin/main')
  }
  if (JSON.stringify(trustedRegister) !== JSON.stringify(register)) {
    throw new Error('working-tree risk-based delivery register differs from trusted origin/main')
  }
  if (!gitIsAncestor(pilot.baselineOriginMain, currentOriginMain)) {
    throw new Error(`registered origin/main baseline is not an ancestor of current origin/main: ${pilot.baselineOriginMain}`)
  }
  if (git(['status', '--porcelain']) !== '') throw new Error('source-policy requires a clean worktree')
  if (!gitIsAncestor(productionSha, currentOriginMain)) {
    throw new Error(`Production SHA is not an ancestor of origin/main: ${productionSha}`)
  }
  if (!gitIsAncestor(pilot.baselineOriginMain, sourceCommit)) {
    throw new Error(`source commit is not a descendant of the registered origin/main: ${sourceCommit}`)
  }

  const exception = await readJson(join(repoRoot, pilot.scopeExceptionPath))
  let validatedException
  try {
    const trustedExceptionText = gitBytes(['show', `origin/main:${pilot.scopeExceptionPath}`])
    const trustedException = JSON.parse(trustedExceptionText.toString('utf8'))
    if (JSON.stringify(trustedException) !== JSON.stringify(exception)) {
      throw new Error('working-tree exception differs from trusted origin/main')
    }
    validatedException = validateException(trustedException, repoRoot)
  } catch (error) {
    throw new Error(`scope exception failed trusted validation: ${error.message}`)
  }
  if (
    validatedException.taskId !== taskId ||
    validatedException.status !== 'ACTIVE' ||
    validatedException.lineageMode !== 'PRE_COMMIT_CONTENT_SHA256' ||
    validatedException.baseOriginMainSha !== pilot.baselineOriginMain ||
    validatedException.featureBranch !== pilot.sourceBranch
  ) {
    throw new Error(`scope exception is not the exact active authorization for ${taskId}`)
  }
  if (
    JSON.stringify([...exception.authorizedPaths].sort()) !== JSON.stringify([...pilot.boundaryPaths].sort()) ||
    JSON.stringify(exception.authorizedPathSha256) !== JSON.stringify(pilot.authorizedPathSha256)
  ) {
    throw new Error(`scope exception does not exactly match registered source acceptance for ${taskId}`)
  }

  const targetGroup = FROZEN_BOUNDARY_GROUPS.find((group) => group.label === pilot.boundaryGroup)
  if (!targetGroup) throw new Error(`unknown frozen boundary group: ${pilot.boundaryGroup}`)
  const changedSourcePaths = git(['diff', '--name-only', pilot.baselineOriginMain, sourceCommit, '--'])
    .split('\n')
    .filter(Boolean)
  validatePilotSourcePaths(changedSourcePaths, pilot)
  const frozenBoundary = []
  for (const group of FROZEN_BOUNDARY_GROUPS) {
    const changed = git(['diff', '--name-only', pilot.baselineOriginMain, sourceCommit, '--', ...group.paths])
      .split('\n')
      .filter(Boolean)
    if (group.label !== targetGroup.label && changed.length > 0) {
      throw new Error(`unregistered frozen boundary change: ${group.label}`)
    }
    frozenBoundary.push({ label: group.label, changed, status: changed.length === 0 ? 'PASS' : 'REGISTERED_SUCCESSOR' })
  }
  const changedTarget = frozenBoundary.find((group) => group.label === targetGroup.label)
  if (JSON.stringify(changedTarget.changed) !== JSON.stringify([...pilot.boundaryPaths].sort())) {
    throw new Error(`registered boundary paths do not match source diff for ${taskId}`)
  }
  assertExactPathHashes(sourceCommit, pilot.boundaryPaths, pilot.authorizedPathSha256, taskId)

  const trustedConfig = JSON.parse(
    gitBytes(['show', 'origin/main:docs/change-gates/gate-config.json']).toString('utf8'),
  )
  const scopeResults = changedSourcePaths.map((filePath) => evaluateFile({
    filePath,
    repoRoot,
    config: trustedConfig,
    taskId,
    currentBranch: pilot.sourceBranch,
    exception: validatedException,
    contentHashResolver: (candidate) => gitBlobSha256(sourceCommit, candidate),
  }))
  const scopeFailures = scopeResults.filter((result) => !result.allowed)
  if (scopeFailures.length > 0) {
    throw new Error(`Scope Guard failed for source commit: ${scopeFailures.map((result) => `${result.filePath} (${result.reason})`).join(', ')}`)
  }

  if (!['L1', 'L2'].includes(pilot.riskClass)) throw new Error(`${taskId} source acceptance pilot must be L1 or L2`)
  if (pilot.fieldStatus !== 'MILESTONE_FIELD_PENDING' || typeof pilot.milestoneTarget !== 'string' || pilot.milestoneTarget.trim() === '') {
    throw new Error(`${taskId} must record FIELD status MILESTONE_FIELD_PENDING and a Milestone target`)
  }
  const fieldDebt = register.fieldDebt?.filter((entry) => entry.task === 'ES-DESKTOP-UX-01 / P1B') ?? []
  if (fieldDebt.some((entry) => entry.status === 'PASS')) throw new Error('FIELD debt register cannot record deferred debt as PASS')

  return {
    mode: 'SOURCE_ACCEPTANCE',
    result: 'PASS',
    taskId,
    riskClass: pilot.riskClass,
    sourceCommit,
    baselineOriginMain: pilot.baselineOriginMain,
    productionSha,
    scopeException: pilot.scopeExceptionPath,
    scopeGuard: 'PASS',
    frozenBoundary,
    fieldStatus: pilot.fieldStatus,
    milestoneTarget: pilot.milestoneTarget,
    fieldDebtCount: fieldDebt.length,
    installerRequired: false,
    fieldVerified: false,
    productionReady: false,
  }
}

async function listReleaseFiles(releaseDir, facts) {
  const installer = join(releaseDir, facts.installerName)
  const blockmap = `${installer}.blockmap`
  const metadata = join(releaseDir, facts.updateMetadataName)

  await assertExists(installer, 'versioned installer')
  await assertExists(blockmap, 'installer blockmap')
  await assertExists(metadata, `update metadata ${facts.updateMetadataName}`)

  return {
    installer,
    blockmap,
    metadataFiles: [metadata],
  }
}

async function writeReleaseNotes(releaseDir, facts) {
  const fileName = expectedReleaseNotesName(facts.version)
  const filePath = join(releaseDir, fileName)
  const content = facts.channel === 'rc'
    ? [
      `# E-Shop Desktop ${facts.version}`,
      '',
      'ES-RELEASE-MANAGEMENT-01 P2 unsigned internal release candidate (GitHub pre-release).',
      '',
      '- Distribution class: unsigned-internal',
      '- Channel: rc',
      '- Updater: discovery + background download only; no automatic install (P3 scope)',
      '- Store pilot / commercial release: not ready until Signed Distribution Gate passes',
      '',
    ].join('\n')
    : [
      `# E-Shop Desktop ${facts.version}`,
      '',
      'EP-MB3-07A Phase 1 unsigned internal pilot release foundation.',
      '',
      '- Distribution class: unsigned-internal',
      '- Channel: pilot',
      '- Store pilot / commercial release: not ready until Signed Distribution Gate passes',
      '',
    ].join('\n')
  await writeFile(filePath, content, 'utf8')
  return filePath
}

async function writeManifests(options) {
  const facts = await loadReleaseFacts()
  validateBuilderConfig(facts)
  assertSupportedReleaseVersion(facts)

  const distributionClass = options['distribution-class'] ?? 'unsigned-internal'
  if (distributionClass !== 'unsigned-internal') {
    throw new Error(`Phase 1 distributionClass must be unsigned-internal, got ${distributionClass}`)
  }
  const signingStatus = options['signing-status'] ?? 'unsigned-internal'
  if (signingStatus !== 'unsigned-internal') {
    throw new Error(`Phase 1 signingStatus must be unsigned-internal, got ${signingStatus}`)
  }

  const releaseDir = resolve(desktopDir, options['release-dir'] ?? 'release')
  await mkdir(releaseDir, { recursive: true })
  const releaseFiles = await listReleaseFiles(releaseDir, facts)
  const releaseNotes = await writeReleaseNotes(releaseDir, facts)
  const tag = options.tag ?? facts.tag
  if (tag !== facts.tag) throw new Error(`release tag must be ${facts.tag}, got ${tag}`)

  const baseAssetFiles = [
    releaseFiles.installer,
    releaseFiles.blockmap,
    ...releaseFiles.metadataFiles,
    releaseNotes,
  ]
  assertNoDuplicateNames(baseAssetFiles)
  const artifacts = []
  for (const file of baseAssetFiles) artifacts.push(await fileDescriptor(file))

  const provenanceFileName = expectedProvenanceName(facts.version)
  const provenancePath = join(releaseDir, provenanceFileName)
  const provenance = {
    schemaVersion: PROVENANCE_SCHEMA,
    packageName: facts.packageName,
    desktopVersion: facts.version,
    releaseChannel: facts.channel,
    defaultRuntimeChannel: facts.defaultRuntimeChannel,
    distributionClass,
    gitCommitSha: options.commit ?? process.env.GITHUB_SHA ?? git(['rev-parse', 'HEAD']),
    gitTag: tag,
    workflowName: options['workflow-name'] ?? process.env.GITHUB_WORKFLOW ?? 'local-dry-run',
    workflowRunId: String(options['workflow-run-id'] ?? process.env.GITHUB_RUN_ID ?? 'local-dry-run'),
    buildTimestamp: options['build-timestamp'] ?? process.env.BUILD_TIMESTAMP ?? new Date().toISOString(),
    nodeVersion: process.version,
    electronVersion: facts.electronVersion,
    electronBuilderVersion: facts.electronBuilderVersion,
    artifactFilenames: artifacts.map((artifact) => artifact.fileName),
    artifacts,
    signingStatus,
    providerPinnedCommit: options['provider-commit'] ?? process.env.EP_MB3_PROVIDER_COMMIT ?? DEFAULT_PROVIDER_COMMIT,
    baselineFreezeTag: options['baseline-freeze-tag'] ?? BASELINE_FREEZE_TAG,
  }

  const provenanceText = `${JSON.stringify(provenance, null, 2)}\n`
  assertNoSecrets(provenanceText, provenanceFileName)
  await writeFile(provenancePath, provenanceText, 'utf8')

  const shaFiles = [...baseAssetFiles, provenancePath]
  assertNoDuplicateNames(shaFiles)
  const shaLines = []
  for (const file of shaFiles.sort((a, b) => basename(a).localeCompare(basename(b)))) {
    shaLines.push(`${await sha256(file)}  ${basename(file)}`)
  }
  const shaManifestPath = join(releaseDir, SHA_MANIFEST_NAME)
  await writeFile(shaManifestPath, `${shaLines.join('\n')}\n`, 'utf8')

  return verifyManifests({ ...options, 'release-dir': releaseDir, 'allow-build-output-extras': true })
}

async function parseShaManifest(path) {
  const text = await readFile(path, 'utf8')
  assertNoSecrets(text, basename(path))
  const entries = []
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '') continue
    const match = line.match(HASH_LINE_PATTERN)
    if (!match) throw new Error(`invalid SHA256SUMS line ${index + 1}: ${line}`)
    entries.push({ sha256: match[1].toLowerCase(), fileName: match[2] })
  }
  assertNoDuplicateNames(entries.map((entry) => entry.fileName))
  return entries
}

async function listPublishedReleaseAssetNames(releaseDir, facts) {
  const entries = await readdir(releaseDir, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((fileName) => !isGitHubGeneratedSourceArchive(fileName, facts))
    .sort()
}

async function verifyManifests(options) {
  const facts = await loadReleaseFacts()
  // Same admission as writeManifests/policy: verify must fail closed for any version outside the controlled lines.
  assertSupportedReleaseVersion(facts)
  const releaseDir = resolve(desktopDir, options['release-dir'] ?? 'release')
  const shaManifestPath = join(releaseDir, SHA_MANIFEST_NAME)
  const provenancePath = join(releaseDir, expectedProvenanceName(facts.version))

  await assertExists(shaManifestPath, 'SHA256SUMS.txt')
  await assertExists(provenancePath, 'release provenance manifest')

  const expectedAssetNames = expectedReleaseAssetNames(facts)
  const publishedAssetNames = await listPublishedReleaseAssetNames(releaseDir, facts)
  if (options['allow-build-output-extras'] === true) {
    assertContainsNames(publishedAssetNames, expectedAssetNames, 'release directory')
  } else {
    assertSameNames(publishedAssetNames, expectedAssetNames, 'release asset allowlist')
  }

  const entries = await parseShaManifest(shaManifestPath)
  assertSameNames(
    entries.map((entry) => entry.fileName),
    expectedShaAssetNames(facts),
    'SHA manifest assets',
  )
  for (const entry of entries) {
    const filePath = join(releaseDir, entry.fileName)
    await assertExists(filePath, `SHA asset ${entry.fileName}`)
    const actual = await sha256(filePath)
    if (actual !== entry.sha256) {
      throw new Error(`SHA mismatch for ${entry.fileName}: expected ${entry.sha256}, got ${actual}`)
    }
  }

  const provenanceText = await readFile(provenancePath, 'utf8')
  assertNoSecrets(provenanceText, basename(provenancePath))
  const provenance = JSON.parse(provenanceText)
  const requiredFields = [
    'schemaVersion',
    'packageName',
    'desktopVersion',
    'releaseChannel',
    'defaultRuntimeChannel',
    'distributionClass',
    'gitCommitSha',
    'gitTag',
    'workflowName',
    'workflowRunId',
    'buildTimestamp',
    'nodeVersion',
    'electronVersion',
    'electronBuilderVersion',
    'artifactFilenames',
    'artifacts',
    'signingStatus',
    'providerPinnedCommit',
    'baselineFreezeTag',
  ]
  for (const field of requiredFields) {
    if (provenance[field] == null) throw new Error(`provenance missing field: ${field}`)
  }
  if (provenance.schemaVersion !== PROVENANCE_SCHEMA) throw new Error('provenance schema mismatch')
  if (provenance.desktopVersion !== facts.version) throw new Error('provenance version mismatch')
  if (provenance.releaseChannel !== facts.channel) throw new Error('provenance channel mismatch')
  if (provenance.gitTag !== facts.tag) throw new Error(`provenance tag must be ${facts.tag}`)
  if (provenance.distributionClass !== 'unsigned-internal') {
    throw new Error(`Phase 1 provenance must be unsigned-internal, got ${provenance.distributionClass}`)
  }
  if (provenance.signingStatus !== 'unsigned-internal') {
    throw new Error(`Phase 1 signingStatus must be unsigned-internal, got ${provenance.signingStatus}`)
  }

  assertSameNames(provenance.artifactFilenames, expectedProvenanceArtifactNames(facts), 'provenance artifactFilenames')
  assertSameNames(
    provenance.artifacts.map((artifact) => artifact.fileName),
    expectedProvenanceArtifactNames(facts),
    'provenance artifacts',
  )

  return {
    version: facts.version,
    releaseChannel: facts.channel,
    distributionClass: provenance.distributionClass,
    tag: facts.tag,
    installerName: facts.installerName,
    updateMetadataName: facts.updateMetadataName,
    shaManifest: basename(shaManifestPath),
    provenance: basename(provenancePath),
    shaEntries: entries.length,
    result: 'PASS',
  }
}

function runNativeInventoryM1SourcePolicy(args) {
  const rehearsal = args.length === 1 && args[0] === '--rehearsal'
  if (args.length && !rehearsal) throw new Error('usage: m1-source-policy [--rehearsal]')
  const { readNativeInventoryM1Successor, verifyNativeInventoryM1Remote } =
    require('../../scripts/governance/es-native-inventory-m1-successor.cjs')
  const successor = readNativeInventoryM1Successor(repoRoot)
  if (!successor) throw new Error('M1 exact frozen successor is not active on this checkout')
  const frozenGroups = FROZEN_BOUNDARY_GROUPS.map(({ label, paths }) => ({
    label,
    changed: [...successor.corePaths].filter(path =>
      paths.some(prefix => path === prefix || path.startsWith(prefix + '/'))).sort(),
  })).filter(group => group.changed.length)
  const labels = frozenGroups.map(group => group.label).sort()
  const expected = ['Prisma', 'Payment', 'Scanner', 'cashier/customer/mobile business'].sort()
  if (JSON.stringify(labels) !== JSON.stringify(expected)) throw new Error('M1 exact frozen groups do not match')
  if (!rehearsal) verifyNativeInventoryM1Remote(repoRoot, successor)
  return {
    mode: rehearsal ? 'NON_PRODUCTION_M1_REHEARSAL' : 'NON_PRODUCTION_M1_SOURCE_POLICY',
    result: 'PASS',
    registrationSha: successor.registrationSha,
    cashierHash: successor.cashierHash,
    frozenGroups,
  }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (command === 'm1-source-policy') {
    console.log(JSON.stringify(runNativeInventoryM1SourcePolicy(rest), null, 2))
    return
  }
  const options = parseArgs(rest)
  let result
  if (command === 'policy') {
    result = await runPolicy(options)
  } else if (command === 'source-policy') {
    result = await runSourceAcceptance(options)
  } else if (command === 'write') {
    result = await writeManifests(options)
  } else if (command === 'verify') {
    result = await verifyManifests(options)
  } else if (command === 'compat') {
    result = await runCompat(options)
  } else {
    throw new Error(`usage: release-foundation.mjs <policy|source-policy|m1-source-policy|write|verify|compat> [options]`)
  }
  console.log(JSON.stringify(result, null, 2))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  })
}

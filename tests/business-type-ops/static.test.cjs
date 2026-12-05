// ES-INDUSTRY-GOVERNANCE-001 P1 — 商户类别由运营管理：源码级保护（不依赖数据库）。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const read = (file) => fs.readFileSync(file, 'utf8')

// 商户端：两个老板入口都不再提供类别设置，也不再向后端提交类别。
const settings = read('app/settings/page.tsx')
assert.doesNotMatch(settings, /businessType:\s*draft\.businessType/, 'Settings must not send businessType')
assert.doesNotMatch(settings, /<select[^>]*businessType/, 'Settings must not render a category selector')
assert.doesNotMatch(settings, /const BUSINESS_TYPES/, 'Settings must not keep its own category list')
assert.match(settings, /name: draft\.storeName/, 'Other store settings stay editable')

// 商户端没有其他写入口：除运营接口外，任何 API 都不得更新 Store.businessType。
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = `${dir}/${entry.name}`
  return entry.isDirectory() ? walk(path) : /\.tsx?$/.test(entry.name) ? [path] : []
})
const writers = [...walk('app/api'), ...walk('lib')].filter((file) =>
  /store\.(update|updateMany|upsert)\(\{[\s\S]{0,200}?data:\s*\{[^}]*businessType/.test(read(file))
  || /data\.businessType\s*=/.test(read(file)))
assert.deepEqual(writers, ['lib/ops-business-type.ts'], 'Only the ops change function may update Store.businessType')

const merchantApi = read('app/api/store/settings/route.ts')
assert.match(merchantApi, /BUSINESS_TYPE_OPS_MANAGED/)
assert.match(merchantApi, /requestedBusinessType !== store\.businessType[\s\S]{0,200}status: 403/, 'A different category must be rejected')
assert.ok(
  merchantApi.indexOf('BUSINESS_TYPE_OPS_MANAGED') < merchantApi.indexOf('prisma.store.update'),
  'The category check must run before any store write',
)

// 运营开通：两个入口都要求明确选择类别，并且前端确实把它发给后端。
for (const file of ['app/api/ops/tenants/route.ts', 'app/api/ops/applications/[id]/approve/route.ts']) {
  const source = read(file)
  assert.match(source, /if \(!isBusinessType\(businessType\)\)[\s\S]{0,160}MISSING_BUSINESS_TYPE/, `${file} must require a category`)
  assert.match(source, /store\.create\(\{\s*data: \{[^}]*businessType\b/, `${file} must store the chosen category`)
  assert.match(source, /businessTypeSetAudit\(/, `${file} must audit the chosen category`)
  assert.doesNotMatch(source, /businessType\s*(=|\?\?|\|\|)\s*'GENERAL'/, `${file} must not default to GENERAL`)
}
const ops = read('app/ops/page.tsx')
assert.match(ops, /businessType: ''/, 'Create form must start without a preselected category')
assert.match(ops, /if \(!form\.businessType\)/, 'Create form must refuse to submit without a category')
assert.match(ops, /applications\/\$\{id\}\/approve`, \{\s*method: 'POST', body: JSON\.stringify\(\{ businessType \}\)/, 'Approve must send the chosen category')
assert.match(ops, /disabled=\{approving === app\.id \|\| rejecting === app\.id \|\| !bizById\[app\.id\]\}/, 'Approve stays disabled until a category is chosen')

// 运营变更：强身份、行锁、二次确认、并发校验、预检、同事务审计；没有时间窗口或强制放行。
const route = read('app/api/ops/stores/[storeId]/business-type/route.ts')
assert.match(route, /export async function POST[\s\S]*getFkBackedOpsAdminIdentity\(req, 'OPS_ADMIN'\)/, 'Change requires a real OpsAdmin row')
assert.match(route, /export async function GET[\s\S]*hasOpsRole\(ops\.role, 'OPS_ADMIN'\)/, 'Preflight requires OPS_ADMIN')
assert.match(route, /prisma\.\$transaction\(\(tx\) => changeStoreBusinessType\(tx,/, 'Change runs inside one transaction')
assert.match(route, /allowed: false, blockers: \['CHECK_FAILED_UNKNOWN'\]/, 'A failed preflight reports not-allowed')

const logic = read('lib/ops-business-type.ts')
assert.match(logic, /FOR UPDATE NOWAIT/, 'Store row must be locked without waiting')
assert.doesNotMatch(logic, /LOCK\s+TABLE|IN\s+(ACCESS\s+)?(SHARE|EXCLUSIVE)[\w\s]*MODE/i, 'The change must never lock a shared business table')
assert.doesNotMatch(logic, /FOR UPDATE(?! NOWAIT)\s*`|lock_timeout/, 'The change must never queue behind other writers')
assert.ok(
  logic.indexOf('preflightBusinessTypeChange(db, { tenantId: seen.tenantId') < logic.indexOf('await lockStoreRowForBusinessTypeChange(db, seen.id)'),
  'Trading stores must be rejected before any lock is requested',
)
assert.ok(
  logic.indexOf('await lockStoreRowForBusinessTypeChange(db, seen.id)') < logic.indexOf('await recheckBusinessActivityUnderLock(db,')
    && logic.indexOf('await recheckBusinessActivityUnderLock(db,') < logic.indexOf('db.store.update('),
  'The authoritative recheck must run under the locks and before the update',
)
for (const model of ['saleRecord', 'cashierSaleIdempotency', 'offlineSaleSyncMap', 'paymentIntent', 'customerOrder', 'diningMeal', 'tabletSubmission', 'tabletDevice', 'posSession', 'desktopDevice', 'browserPosDevice']) {
  assert.match(logic, new RegExp(`db\\.${model}\\.findFirst`), `Preflight must check ${model}`)
}
assert.match(logic, /data: \{ businessType: to \}/, 'Only businessType is updated')
assert.equal((logic.match(/db\.\w+\.(update|updateMany|delete|deleteMany|upsert)\(/g) || []).length, 1, 'No other row is modified')
assert.doesNotMatch(logic, /Date\.now\(\)|lastSeenAt|createdAt:\s*\{\s*(gt|gte|lt|lte)|force|acknowledge/i, 'No time-window or override path')

const ui = read('app/ops/[tenantId]/page.tsx')
assert.match(ui, /confirmCode\.trim\(\) !== st\.code/, 'Ops UI requires typing the store code')
assert.match(ui, /expectedFrom: preflight\.businessType/, 'Ops UI sends the value it displayed')
assert.match(ui, /!preflight\?\.allowed \|\| !to \|\| !reason\.trim\(\)/, 'Ops UI requires preflight, target and reason')

// 现场验收补缺：类别在商户详情“产品档次”下方可见，调整入口唯一，预检只在点击时发起。
const sectionAt = (title) => ui.indexOf(`<Section title="${title}">`)
assert.ok(sectionAt('产品档次') > 0 && sectionAt('产品档次') < sectionAt('商户类别') && sectionAt('商户类别') < sectionAt('订阅'),
  'Business type card sits between the tier and subscription cards')
assert.ok(!ui.slice(sectionAt('产品档次') + 1, sectionAt('商户类别')).includes('<Section'), 'Business type card sits directly below the tier card')
assert.match(ui, /<Section title="商户类别">\s*<BusinessTypeSection stores=\{detail\.stores\} onChanged=\{load\} \/>/, 'The card lists every store of the merchant')
const card = ui.slice(ui.indexOf('function BusinessTypeSection('), ui.indexOf('function StoreRow('))
assert.match(card, /stores\.length === 1\) return <BusinessTypePanel st=\{stores\[0\]\}/, 'A single store is shown compactly')
assert.match(card, /stores\.map\(\(st\) => \([\s\S]*<BusinessTypePanel st=\{st\}/, 'Multiple stores each show their own category')
assert.equal((ui.match(/<BusinessTypePanel /g) || []).length, 2, 'The adjust entry exists only in the business type card')
const storeRow = ui.slice(ui.indexOf('function StoreRow('), ui.indexOf('function PrintModePanel('))
assert.ok(storeRow.length > 0 && !/<BusinessTypePanel/.test(storeRow), 'The store list no longer repeats the adjust entry')
assert.match(storeRow, /\{BIZ_LABELS\[st\.businessType\] \?\? st\.businessType\}/, 'The store list keeps the category label')
const panel = ui.slice(ui.indexOf('function BusinessTypePanel('), ui.indexOf('function BusinessTypeSection('))
assert.equal((ui.match(/\/business-type`, \{ cache: 'no-store' \}/g) || []).length, 1, 'Exactly one preflight request in the whole page')
assert.equal((ui.match(/\/business-type`/g) || []).length, 2, 'Only the existing preflight GET and change POST call the category API')
assert.doesNotMatch(card, /useEffect|setInterval|setTimeout|apiFetch/, 'The section never preflights on its own')
assert.ok(panel.indexOf('async function openPanel()') < panel.indexOf("business-type`, { cache: 'no-store' }")
  && panel.indexOf("business-type`, { cache: 'no-store' }") < panel.indexOf('async function submit()'), 'Preflight runs only when the operator opens the panel')
assert.doesNotMatch(panel, /useEffect|setInterval|setTimeout/, 'No automatic or polling preflight')
assert.match(panel, /data-testid="business-type-blocked"[\s\S]*preflight\.blockers\.map/, 'A blocked store shows its reasons')

// 运营商户列表：只读显示营业门店的实际类别，门店数口径不变。
const tenantsRoute = read('app/api/ops/tenants/route.ts')
const listGet = tenantsRoute.slice(tenantsRoute.indexOf('export async function GET'), tenantsRoute.indexOf('export async function POST'))
assert.match(listGet, /store\.groupBy\(\{\s*(\/\/[^\n]*\n\s*)?by: \['tenantId', 'businessType'\],\s*where: \{ tenantId: \{ in: ids \}, status: 'ACTIVE' \}/, 'List groups active stores by category')
assert.match(listGet, /storeCountMap\.set\(g\.tenantId, \(storeCountMap\.get\(g\.tenantId\) \?\? 0\) \+ g\._count\.id\)/, 'Store count still totals all active stores')
assert.match(listGet, /businessTypes: businessTypesMap\.get\(t\.id\) \?\? \[\]/, 'List returns each merchant’s categories')
assert.doesNotMatch(listGet, /\.(update|updateMany|create|upsert|delete)\(/, 'List stays read-only')
const tenantCard = ops.slice(ops.indexOf('function TenantCard('), ops.indexOf('function StatPill('))
assert.match(tenantCard, /\(t\.businessTypes \?\? \[\]\)\.map\(\(bt\) =>[\s\S]*OPS_BUSINESS_TYPE_OPTIONS\.find\(\(o\) => o\.value === bt\)\?\.label \?\? bt/, 'Merchant list shows a label per category')

// 标杆门店只作验收样板，不得写进产品逻辑。
for (const file of ['lib/business-type.ts', 'lib/ops-business-type.ts', 'app/api/ops/stores/[storeId]/business-type/route.ts', 'app/api/store/settings/route.ts']) {
  assert.doesNotMatch(read(file), /ST883DC00C|STD9E5497D|Diamond|大东北/, `${file} must not hardcode a benchmark store`)
}
console.log('business-type-ops-static: OK')

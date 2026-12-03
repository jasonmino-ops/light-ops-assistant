// ES-INDUSTRY-GOVERNANCE-001 P1 — 老板端总览不再显示店铺类别卡片（app/dashboard 为禁区路径，随例外批准一并提交）。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const read = (file) => fs.readFileSync(file, 'utf8')

const dashboard = read('app/dashboard/page.tsx')
assert.doesNotMatch(dashboard, /BusinessTypeCard/, 'Owner overview must not render the category card')
assert.doesNotMatch(dashboard, /JSON\.stringify\(\{\s*businessType/, 'Owner overview must not write businessType')
assert.match(dashboard, /<PrintSettingsCard t=\{t\} \/>/, 'Print settings stay on the owner overview')
assert.match(dashboard, /<StoreConfigPanel t=\{t\} \/>/, 'Store config stays on the owner overview')

console.log('business-type-ops dashboard-hidden: OK')

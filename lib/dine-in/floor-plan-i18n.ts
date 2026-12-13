/**
 * ES-DINE-IN-FLOORPLAN-01 wording. Kept apart from the dine-in dictionary so the
 * floor plan adds words without touching the business wording. Every language
 * has every key (checked by tests/dine-in-floor-layout.test.ts).
 */
import type { FloorElementKind, FloorShape } from './floor-layout'

type Words = {
  viewFloor: string
  viewCards: string
  editLayout: string
  setupLayout: string
  save: string
  saving: string
  cancel: string
  restoreDefault: string
  restoreConfirm: string
  snap: string
  canvasWidth: string
  canvasHeight: string
  addElement: string
  unplaced: string
  unplacedHint: string
  placeAll: string
  noneUnplaced: string
  selectHint: string
  shape: string
  width: string
  height: string
  rotate: string
  move: string
  removeFromPlan: string
  deleteElement: string
  label: string
  legend: string
  editingBanner: string
  saved: string
  conflict: string
  reloadLatest: string
  saveUnknown: string
  loadFailed: string
  saveRefused: string
  storageUnavailable: string
  needOnline: string
  discardConfirm: string
  unplacedTray: string
  overlapWarning: string
  discardChanges: string
  countFree: string
  countDining: string
  countAwaiting: string
  disabledOnPlan: string
  shapes: Record<FloorShape, string>
  elements: Record<FloorElementKind, string>
}

const zh: Words = {
  viewFloor: '平面图',
  viewCards: '卡片视图',
  editLayout: '编辑布局',
  setupLayout: '设置平面图',
  save: '保存布局',
  saving: '保存中…',
  cancel: '取消',
  restoreDefault: '恢复默认',
  restoreConfirm: '确认恢复默认？',
  snap: '网格吸附',
  canvasWidth: '画布宽',
  canvasHeight: '画布高',
  addElement: '添加',
  unplaced: '未摆放桌台',
  unplacedHint: '点击桌台放到平面图上',
  placeAll: '全部摆放',
  noneUnplaced: '所有桌台都已摆放',
  selectHint: '拖动桌台或辅助元素调整位置；点选后可改形状、尺寸。',
  shape: '形状',
  width: '宽',
  height: '高',
  rotate: '旋转 90°',
  move: '微调',
  removeFromPlan: '移出平面图',
  deleteElement: '删除元素',
  label: '名称',
  legend: '图例',
  editingBanner: '布局编辑中：只改摆放位置，不影响任何订单、账单和营业状态。',
  saved: '布局已保存，同店其他终端刷新后可见。',
  conflict: '布局已在其他终端更新。请加载最新布局后再编辑。',
  reloadLatest: '加载最新布局',
  saveUnknown: '保存结果未确认，请检查网络后再点保存。',
  loadFailed: '布局读取失败，请检查网络后重试。',
  saveRefused: '布局未保存：',
  storageUnavailable: '平面图存储尚未开通（需要数据库升级），可继续使用卡片视图。',
  needOnline: '需要联网才能编辑布局',
  discardConfirm: '放弃未保存的布局修改？',
  unplacedTray: '平面图外或被遮挡的桌台',
  overlapWarning: '以下桌台互相重叠，营业时会同时显示在平面图下方的列表中：',
  discardChanges: '放弃修改？',
  countFree: '空闲',
  countDining: '用餐中',
  countAwaiting: '待清台',
  disabledOnPlan: '已停用',
  shapes: { SQUARE: '方桌', ROUND: '圆桌', RECT: '长桌' },
  elements: { WALL: '墙体', PARTITION: '隔断', ENTRANCE: '入口', AISLE: '走道', CASHIER: '收银台' },
}

const en: Words = {
  viewFloor: 'Floor plan',
  viewCards: 'Cards',
  editLayout: 'Edit layout',
  setupLayout: 'Set up floor plan',
  save: 'Save layout',
  saving: 'Saving…',
  cancel: 'Cancel',
  restoreDefault: 'Restore default',
  restoreConfirm: 'Confirm restore?',
  snap: 'Snap to grid',
  canvasWidth: 'Width',
  canvasHeight: 'Height',
  addElement: 'Add',
  unplaced: 'Unplaced tables',
  unplacedHint: 'Tap a table to put it on the plan',
  placeAll: 'Place all',
  noneUnplaced: 'Every table is on the plan',
  selectHint: 'Drag tables and fixtures to move them; select one to change its shape or size.',
  shape: 'Shape',
  width: 'W',
  height: 'H',
  rotate: 'Rotate 90°',
  move: 'Nudge',
  removeFromPlan: 'Remove from plan',
  deleteElement: 'Delete',
  label: 'Label',
  legend: 'Legend',
  editingBanner: 'Editing the layout only moves tables on the plan. Orders, bills and table status are not affected.',
  saved: 'Layout saved. Other terminals of this store see it after a refresh.',
  conflict: 'The layout was changed on another terminal. Load the latest layout and edit again.',
  reloadLatest: 'Load latest layout',
  saveUnknown: 'The save could not be confirmed. Check the network and press Save again.',
  loadFailed: 'The layout could not be loaded. Check the network and try again.',
  saveRefused: 'Layout not saved: ',
  storageUnavailable: 'Floor plan storage is not enabled yet (database upgrade pending). The card view keeps working.',
  needOnline: 'Editing the layout needs a network connection',
  discardConfirm: 'Discard unsaved layout changes?',
  unplacedTray: 'Tables off the plan or covered',
  overlapWarning: 'These tables overlap; in business mode they are also listed below the plan: ',
  discardChanges: 'Discard changes?',
  countFree: 'Free',
  countDining: 'Dining',
  countAwaiting: 'To clear',
  disabledOnPlan: 'Disabled',
  shapes: { SQUARE: 'Square', ROUND: 'Round', RECT: 'Long' },
  elements: { WALL: 'Wall', PARTITION: 'Partition', ENTRANCE: 'Entrance', AISLE: 'Aisle', CASHIER: 'Cashier' },
}

const km: Words = {
  viewFloor: 'ប្លង់តុ',
  viewCards: 'កាត',
  editLayout: 'កែប្លង់',
  setupLayout: 'រៀបចំប្លង់តុ',
  save: 'រក្សាទុកប្លង់',
  saving: 'កំពុងរក្សាទុក…',
  cancel: 'បោះបង់',
  restoreDefault: 'ស្ដារលំនាំដើម',
  restoreConfirm: 'បញ្ជាក់ការស្ដារ?',
  snap: 'តម្រឹមក្រឡា',
  canvasWidth: 'ទទឹង',
  canvasHeight: 'កម្ពស់',
  addElement: 'បន្ថែម',
  unplaced: 'តុមិនទាន់ដាក់',
  unplacedHint: 'ចុចតុដើម្បីដាក់លើប្លង់',
  placeAll: 'ដាក់ទាំងអស់',
  noneUnplaced: 'តុទាំងអស់នៅលើប្លង់ហើយ',
  selectHint: 'អូសតុ ឬធាតុជំនួយដើម្បីផ្លាស់ទី; ជ្រើសដើម្បីប្ដូររាង ឬទំហំ។',
  shape: 'រាង',
  width: 'ទទឹង',
  height: 'កម្ពស់',
  rotate: 'បង្វិល 90°',
  move: 'រំកិល',
  removeFromPlan: 'ដកចេញពីប្លង់',
  deleteElement: 'លុប',
  label: 'ឈ្មោះ',
  legend: 'សញ្ញា',
  editingBanner: 'កំពុងកែប្លង់៖ ផ្លាស់ទីតែទីតាំងតុ មិនប៉ះពាល់ការកុម្ម៉ង់ វិក្កយបត្រ ឬស្ថានភាពតុទេ។',
  saved: 'បានរក្សាទុកប្លង់។ ម៉ាស៊ីនផ្សេងទៀតនៃហាងនេះឃើញបន្ទាប់ពីផ្ទុកឡើងវិញ។',
  conflict: 'ប្លង់ត្រូវបានកែនៅម៉ាស៊ីនផ្សេង។ សូមផ្ទុកប្លង់ថ្មីបំផុត រួចកែម្ដងទៀត។',
  reloadLatest: 'ផ្ទុកប្លង់ថ្មីបំផុត',
  saveUnknown: 'មិនអាចបញ្ជាក់ការរក្សាទុកបានទេ។ សូមពិនិត្យបណ្ដាញ ហើយចុចរក្សាទុកម្ដងទៀត។',
  loadFailed: 'មិនអាចផ្ទុកប្លង់បានទេ។ សូមពិនិត្យបណ្ដាញ ហើយព្យាយាមម្ដងទៀត។',
  saveRefused: 'មិនបានរក្សាទុកប្លង់៖ ',
  storageUnavailable: 'ការរក្សាទុកប្លង់មិនទាន់បើក (រង់ចាំធ្វើបច្ចុប្បន្នភាពមូលដ្ឋានទិន្នន័យ)។ អាចប្រើទិដ្ឋភាពកាតបានធម្មតា។',
  needOnline: 'ត្រូវការអ៊ីនធឺណិតដើម្បីកែប្លង់',
  discardConfirm: 'បោះបង់ការកែប្លង់ដែលមិនទាន់រក្សាទុក?',
  unplacedTray: 'តុនៅក្រៅប្លង់ ឬត្រូវបានបាំង',
  overlapWarning: 'តុទាំងនេះជាន់គ្នា; ពេលលក់ វានឹងបង្ហាញក្នុងបញ្ជីខាងក្រោមប្លង់ផងដែរ៖ ',
  discardChanges: 'បោះបង់ការកែ?',
  countFree: 'ទំនេរ',
  countDining: 'កំពុងញ៉ាំ',
  countAwaiting: 'រង់ចាំសម្អាត',
  disabledOnPlan: 'បានបិទ',
  shapes: { SQUARE: 'តុការ៉េ', ROUND: 'តុមូល', RECT: 'តុវែង' },
  elements: { WALL: 'ជញ្ជាំង', PARTITION: 'ជញ្ជាំងខណ្ឌ', ENTRANCE: 'ច្រកចូល', AISLE: 'ផ្លូវដើរ', CASHIER: 'កន្លែងគិតលុយ' },
}

export const FLOOR_PLAN_WORDS = { zh, en, km } as const
export type FloorPlanWords = Words

export function floorPlanText(lang: string | null | undefined): FloorPlanWords {
  return lang === 'en' ? en : lang === 'km' ? km : zh
}

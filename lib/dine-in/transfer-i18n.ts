/**
 * ES-DINE-IN-TABLE-TRANSFER-01 wording. Kept apart from the dine-in dictionary so
 * the transfer adds words without touching the business wording. Every language
 * has every key (checked by tests/dine-in-m1-contract.test.ts).
 */
import { diningErrorText } from './i18n'

export type TransferWords = {
  transfer: string
  title: string
  pickTarget: string
  hall: string
  room: string
  noFreeTable: string
  loadingTables: string
  from: string
  to: string
  guests: string
  confirm: string
  submitting: string
  cancel: string
  sentHint: string
  unknownHint: string
  unknownAck: string
  tabletHint: string
  checkoutLockedHint: string
  done: string
  doneSentWarn: string
}

const zh: TransferWords = {
  transfer: '转台',
  title: '转台',
  pickTarget: '选择要转到的空桌',
  hall: '大厅',
  room: '包厢',
  noFreeTable: '当前没有可用的空桌。',
  loadingTables: '正在读取桌台…',
  from: '原桌',
  to: '转到',
  guests: '{count} 人',
  confirm: '确认转台',
  submitting: '正在转台…',
  cancel: '取消',
  sentHint: '已有 {count} 张厨房单按原桌“{from}”出单。转台后新出的单子会印新桌名，请口头通知后厨和传菜。',
  unknownHint: '有 {count} 张厨房单无法确认是否已送到打印机（单号 {seqs}）。',
  unknownAck: '我已通知后厨和传菜：这桌客人改到“{to}”。',
  tabletHint: '如果原桌固定了点餐平板，平板仍留在原桌，不会跟着转。',
  checkoutLockedHint: '正在结账，不能转台。请先完成或取消结账。',
  done: '已从“{from}”转到“{to}”。',
  doneSentWarn: '已出的厨房单仍印原桌名“{from}”，请提醒传菜按新桌“{to}”上菜。',
}

const en: TransferWords = {
  transfer: 'Move table',
  title: 'Move table',
  pickTarget: 'Choose a free table to move to',
  hall: 'Hall',
  room: 'Room',
  noFreeTable: 'No free table right now.',
  loadingTables: 'Loading tables…',
  from: 'From',
  to: 'To',
  guests: '{count} guests',
  confirm: 'Move table',
  submitting: 'Moving…',
  cancel: 'Cancel',
  sentHint: '{count} kitchen ticket(s) were printed for "{from}". Tickets printed from now on show the new table. Please tell the kitchen and runners.',
  unknownHint: '{count} kitchen ticket(s) may or may not have reached the printer (no. {seqs}).',
  unknownAck: 'I have told the kitchen and runners that these guests moved to "{to}".',
  tabletHint: 'A tablet fixed to the old table stays there; it does not move with the guests.',
  checkoutLockedHint: 'Checkout is in progress. Finish or cancel it before moving the table.',
  done: 'Moved from "{from}" to "{to}".',
  doneSentWarn: 'Kitchen tickets already printed still show "{from}". Remind runners to serve "{to}".',
}

const km: TransferWords = {
  transfer: 'ប្ដូរតុ',
  title: 'ប្ដូរតុ',
  pickTarget: 'ជ្រើសរើសតុទំនេរដែលត្រូវប្ដូរទៅ',
  hall: 'សាល',
  room: 'បន្ទប់',
  noFreeTable: 'ពេលនេះមិនមានតុទំនេរទេ។',
  loadingTables: 'កំពុងអានតុ…',
  from: 'តុដើម',
  to: 'ប្ដូរទៅ',
  guests: '{count} នាក់',
  confirm: 'បញ្ជាក់ការប្ដូរតុ',
  submitting: 'កំពុងប្ដូរតុ…',
  cancel: 'បោះបង់',
  sentHint: 'មានសំបុត្រផ្ទះបាយ {count} សន្លឹកបានបោះពុម្ពតាមតុដើម "{from}"។ សំបុត្រថ្មីបន្ទាប់ពីប្ដូរនឹងបង្ហាញតុថ្មី។ សូមប្រាប់ផ្ទះបាយ និងអ្នកលើកម្ហូប។',
  unknownHint: 'មានសំបុត្រផ្ទះបាយ {count} សន្លឹកមិនអាចបញ្ជាក់ថាបានទៅដល់ម៉ាស៊ីនបោះពុម្ពឬអត់ (លេខ {seqs})។',
  unknownAck: 'ខ្ញុំបានប្រាប់ផ្ទះបាយ និងអ្នកលើកម្ហូបថា ភ្ញៀវតុនេះបានប្ដូរទៅ "{to}"។',
  tabletHint: 'ប្រសិនបើតុដើមមានថេប្លេតកុម្ម៉ង់ភ្ជាប់ ថេប្លេតនៅតុដើមដដែល មិនប្ដូរតាមទេ។',
  checkoutLockedHint: 'កំពុងគិតលុយ មិនអាចប្ដូរតុបានទេ។ សូមបញ្ចប់ ឬបោះបង់ការគិតលុយជាមុន។',
  done: 'បានប្ដូរពី "{from}" ទៅ "{to}"។',
  doneSentWarn: 'សំបុត្រផ្ទះបាយដែលបានបោះពុម្ពរួច នៅតែបង្ហាញ "{from}"។ សូមរំលឹកអ្នកលើកម្ហូបឱ្យលើកទៅ "{to}"។',
}

export const TRANSFER_WORDS: Record<'zh' | 'en' | 'km', TransferWords> = { zh, en, km }

export function transferText(lang: string | null | undefined): TransferWords {
  return TRANSFER_WORDS[lang === 'en' || lang === 'km' ? lang : 'zh']
}

const ERRORS: Record<'zh' | 'en' | 'km', Record<string, string>> = {
  zh: {
    TABLE_TRANSFER_SAME: '已经在这张桌上，请选择另一张空桌。',
    TABLET_SUBMISSION_PENDING: '原桌或目标桌有待处理的平板订单。请先接单或拒单，再转台。',
    TRANSFER_KITCHEN_CONFIRM_REQUIRED: '有厨房单状态不明。请先通知后厨和传菜，勾选确认后再转台。',
  },
  en: {
    TABLE_TRANSFER_SAME: 'The meal is already at this table. Choose another free table.',
    TABLET_SUBMISSION_PENDING: 'A tablet order for one of these tables is waiting. Accept or reject it first.',
    TRANSFER_KITCHEN_CONFIRM_REQUIRED: 'A kitchen ticket has an unknown state. Tell the kitchen and runners, tick the confirmation, then move.',
  },
  km: {
    TABLE_TRANSFER_SAME: 'ម្ហូបនៅតុនេះរួចហើយ។ សូមជ្រើសរើសតុទំនេរផ្សេង។',
    TABLET_SUBMISSION_PENDING: 'មានការកុម្ម៉ង់ពីថេប្លេតកំពុងរង់ចាំសម្រាប់តុណាមួយ។ សូមទទួល ឬបដិសេធវាជាមុន។',
    TRANSFER_KITCHEN_CONFIRM_REQUIRED: 'មានសំបុត្រផ្ទះបាយមិនច្បាស់ស្ថានភាព។ សូមប្រាប់ផ្ទះបាយ គូសបញ្ជាក់ រួចប្ដូរតុ។',
  },
}

/** Transfer refusals first; everything else keeps the dine-in wording. */
export function transferErrorText(lang: string | null | undefined, code: string): string {
  const key = lang === 'en' || lang === 'km' ? lang : 'zh'
  return ERRORS[key][code] ?? diningErrorText(lang, code)
}

export const TRANSFER_ERROR_CODES = Object.keys(ERRORS.zh)

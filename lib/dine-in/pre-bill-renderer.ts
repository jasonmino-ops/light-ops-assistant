import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { formatMoney } from '@/lib/currency'
import { encodeRgbaToEscPosEscStar24 } from '@/lib/qzEscPosBitImage'
import { diningPreBillText, diningSettlementText, diningText, type DiningLang } from './i18n'
import { DINING_PRE_BILL_MAX_LINES, type PreBillTicket } from './pre-bill'

// These upstream OFL-1.1 fonts match the project H5 renderer's pinned assets.
const fonts = {
  cjk: {
    url: 'https://raw.githubusercontent.com/notofonts/noto-cjk/523d033d6cb47f4a80c58a35753646f5c3608a78/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf',
    file: 'NotoSansCJKsc-Regular.otf',
    byteLength: 16_437_364,
    sha256: '2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b',
  },
  khmer: {
    url: 'https://raw.githubusercontent.com/google/fonts/97b86ff6f36da243cc5de16185f9e82eebec2970/ofl/notosanskhmer/NotoSansKhmer%5Bwdth%2Cwght%5D.ttf',
    file: 'NotoSansKhmer-variable.ttf',
    byteLength: 359_788,
    sha256: 'f37a8431a0c5d5ed2f81a767417546aca576a81fb7eff9c924d46aecf828f2ca',
  },
}
const MAX_TICKET_HEIGHT = 16_384
const MAX_TICKET_TEXT = 12_000
const FONT_TIMEOUT_MS = 12_000
const PRINT_WIDTH = 576 // Existing FRONT printable width in dots.
const MARGIN = 24
let loadedFonts: Promise<string> | undefined
let activeRenders = 0

async function downloadFont(font: typeof fonts.cjk) {
  const response = await fetch(font.url, {
    signal: AbortSignal.timeout(FONT_TIMEOUT_MS), redirect: 'error', cache: 'no-store',
  })
  if (!response.ok || !response.body) throw new Error('PRE_BILL_FONT_UNAVAILABLE')
  const bytes = Buffer.allocUnsafe(font.byteLength)
  const reader = response.body.getReader()
  let offset = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      if (offset + chunk.value.length > bytes.length) {
        await reader.cancel()
        throw new Error('PRE_BILL_FONT_SIZE_MISMATCH')
      }
      bytes.set(chunk.value, offset)
      offset += chunk.value.length
    }
  } finally {
    reader.releaseLock()
  }
  if (offset !== bytes.length || createHash('sha256').update(bytes).digest('hex') !== font.sha256) {
    throw new Error('PRE_BILL_FONT_INTEGRITY_MISMATCH')
  }
  return bytes
}

function loadFonts() {
  loadedFonts ??= (async () => {
    // Keep the shared operation open until both downloads have finished.
    const [cjk, khmer] = await Promise.allSettled([downloadFont(fonts.cjk), downloadFont(fonts.khmer)])
    if (cjk.status === 'rejected') throw cjk.reason
    if (khmer.status === 'rejected') throw khmer.reason
    const directory = await mkdtemp(join(tmpdir(), 'eshop-pre-bill-fonts-'))
    try {
      const cjkPath = join(directory, fonts.cjk.file)
      const khmerPath = join(directory, fonts.khmer.file)
      await writeFile(cjkPath, cjk.value, { mode: 0o600 })
      await writeFile(khmerPath, khmer.value, { mode: 0o600 })
      // Register Khmer alongside the primary CJK face in the same Pango font map.
      await sharp({ text: { text: 'ក', font: 'Noto Sans Khmer 22', fontfile: khmerPath } }).metadata()
      return cjkPath
    } catch (error) {
      await rm(directory, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  })().catch(error => { loadedFonts = undefined; throw error })
  return loadedFonts
}

function ticketText(value: string) {
  const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }
  return value.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/[&<>"']/g, character => entities[character])
    .replace(/[\p{Script=Khmer}\u200b-\u200d]+/gu, run => `<span font_family="Noto Sans Khmer" lang="km">${run}</span>`)
}

export function diningPreBillMarkup(ticket: PreBillTicket, lang: DiningLang) {
  const t = diningText(lang)
  const labels = diningPreBillText(lang)
  const st = diningSettlementText(lang)
  const { quote, offer } = ticket
  if (!ticket.lines.length || ticket.lines.length > DINING_PRE_BILL_MAX_LINES) throw new Error('PRE_BILL_TICKET_LIMIT')
  const price = (value: number | string) => formatMoney(Number(value), ticket.currencyCode)
  const snapshot = new Intl.DateTimeFormat({ zh: 'zh-CN', en: 'en', km: 'km-KH' }[lang], {
    dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Phnom_Penh',
  }).format(new Date(ticket.capturedAt))
  const plain = [
    ticket.storeName, labels.title, labels.unpaid, `${t.ticketTable} · ${ticket.tableName}`, `${t.billNo} · ${ticket.billNo}`,
    `${labels.snapshot} · ${snapshot} (UTC+7)`,
    ...ticket.lines.flatMap(line => [
      `${line.name}${line.spec ? ` · ${line.spec}` : ''}`,
      `${t.ticketQty} ${line.quantity} · ${labels.unitPrice} ${price(line.unitPrice)} · ${labels.lineAmount} ${price(line.lineAmount)}`,
    ]),
    `${labels.gross} · ${price(quote.grossCents / 100)}`,
    ...(offer ? [`${offer.mode === 'AMOUNT' ? labels.amountOffer : st.discount} · ${price(-quote.discountCents / 100)}`] : []),
    `${labels.due} · ${price(quote.dueCents / 100)}`,
    labels.unpaid,
  ]
  if (plain.join('\n').length > MAX_TICKET_TEXT) throw new Error('PRE_BILL_TICKET_LIMIT')
  return plain.map((line, index) => {
    const escaped = ticketText(line)
    if (index === 1) return `<span size="large" weight="bold">${escaped}</span>`
    if (index === 2 || index >= plain.length - 2) return `<b>${escaped}</b>`
    return escaped
  }).join('\n')
}

export async function renderDiningPreBill(ticket: PreBillTicket, lang: DiningLang) {
  if (activeRenders >= 2) throw new Error('PRE_BILL_RENDER_BUSY')
  activeRenders += 1
  try {
    const text = diningPreBillMarkup(ticket, lang)
    const fontfile = await loadFonts()
    const image = sharp({ text: {
      text, font: 'Noto Sans CJK SC 22', fontfile, width: PRINT_WIDTH - 2 * MARGIN, spacing: 4, wrap: 'word-char', rgba: true,
    } })
    const { width, height } = await image.metadata()
    if (!width || !height || width > PRINT_WIDTH - 2 * MARGIN || height + 2 * MARGIN > MAX_TICKET_HEIGHT) {
      throw new Error('PRE_BILL_TICKET_LIMIT')
    }
    const { data, info } = await image.extend({
      top: MARGIN, bottom: MARGIN, left: MARGIN, right: PRINT_WIDTH - MARGIN - width, background: '#ffffff',
    }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    return encodeRgbaToEscPosEscStar24({
      width: info.width, height: info.height, rgba: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
    })
  } finally {
    activeRenders -= 1
  }
}

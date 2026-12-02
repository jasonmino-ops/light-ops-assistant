import { renderDiningKitchenNoticeHtml, type DiningNoticeContent } from './ticket-renderer'
import type { DiningLang } from './i18n'

const LIMIT = 3 * 1024 * 1024

/** One V3 effect identity; every ticket keeps its existing cut. */
export async function renderDiningTicketBundle(
  content: DiningNoticeContent, storeName: string, lang: DiningLang,
  render: (html: string) => Promise<Uint8Array>,
): Promise<{ bytes: Uint8Array; incomplete: boolean; omitted: number; missingCopies: number; missingLineIds: string[] }> {
  const copies = content.kind === 'ORDER' ? content.kitchenTicketCopies ?? 1 : 1
  if (!Number.isInteger(copies) || copies < 1 || copies > 5) throw new Error('DINING_PRINT_POLICY_INVALID')
  const singles = content.kind === 'ORDER' && content.kitchenSingleItemEnabled ? content.lines.length : 0
  const parts: Uint8Array[] = []
  let total = 0
  const append = (bytes: Uint8Array) => {
    if (!bytes.byteLength) throw new Error('DINING_TICKET_RENDER_EMPTY')
    if (total + bytes.byteLength > LIMIT) return false
    total += bytes.byteLength
    parts.push(bytes)
    return true
  }
  // Render once: all total copies are byte-identical. Do not print a single
  // ticket until every requested total has been included.
  const totalTicket = await render(renderDiningKitchenNoticeHtml({ ...content, ticketMode: 'TOTAL' }, storeName, lang))
  if (!append(totalTicket)) throw new Error('DINING_TICKET_BUNDLE_TOO_LARGE')
  let missingCopies = 0
  let missingLineIds: string[] = []
  for (let i = 1; i < copies; i += 1) {
    if (!append(totalTicket)) { missingCopies = copies - i; missingLineIds = content.lines.slice(0, singles).map((line) => line.saleRecordId); break }
  }
  if (!missingCopies && singles) {
    for (let i = 0; i < content.lines.length; i += 1) {
      const line = content.lines[i]
      let bytes: Uint8Array
      try { bytes = await render(renderDiningKitchenNoticeHtml({ ...content, ticketMode: 'SINGLE', lines: [line] }, storeName, lang)) }
      catch { missingLineIds = content.lines.slice(i).map((entry) => entry.saleRecordId); break }
      if (!bytes.byteLength || !append(bytes)) { missingLineIds = content.lines.slice(i).map((entry) => entry.saleRecordId); break }
    }
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const part of parts) { bytes.set(part, offset); offset += part.byteLength }
  const omitted = missingCopies + missingLineIds.length
  return { bytes, incomplete: omitted > 0, omitted, missingCopies, missingLineIds }
}

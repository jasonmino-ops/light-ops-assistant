import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from '@playwright/test'

async function main() {
  const bundled = await build({
    stdin: {
      contents: `import { buildPrintHTML } from './app/components/OrderShareCard';
        import { renderTicketHtmlToEscPosRaw } from './lib/qzHtmlBitmapRenderer';
        Object.assign(window, { buildPrintHTML, renderTicketHtmlToEscPosRaw });`,
      resolveDir: process.cwd(), loader: 'tsx',
    }, bundle: true, write: false, platform: 'browser', format: 'iife',
  })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.setContent('<!doctype html><html><body></body></html>')
    await page.addScriptTag({ content: bundled.outputFiles[0].text })
    const result = await page.evaluate(async () => {
      const api = window as unknown as {
        buildPrintHTML(data: unknown, labels: unknown): string
        renderTicketHtmlToEscPosRaw(html: string): Promise<Uint8Array>
      }
      // Synthetic lines use only the incident's public reference number/count/total.
      const data = {
        orderNo: 'S-20261130-STD9E5497D-0001', storeName: 'Synthetic Store <&>',
        operatorDisplayName: 'Synthetic Operator', createdAt: '2026-11-30T13:30:00Z',
        saleStatus: 'COMPLETED', paymentMethod: 'CASH', paymentStatus: 'PAID', paidAt: null,
        items: Array.from({ length: 21 }, (_, index) => ({ id: String(index),
          productNameSnapshot: `Historical item ${index} <&>`, specSnapshot: index === 20 ? 'large <&>' : null,
          quantity: index === 20 ? 3 : 1, unitPrice: index === 20 ? 33.1666666667 : 10,
          lineAmount: index === 20 ? 99.50 : 10 })), totalAmount: 299.50,
      }
      const before = JSON.stringify(data)
      const labels = Object.fromEntries(['orderNo', 'time', 'operator', 'products', 'qty', 'unitPrice',
        'subtotal', 'total', 'payMethod', 'payStatus', 'cash', 'khqr', 'noPayment', 'completed',
        'pending', 'cancelled', 'paid', 'unpaidHint'].map(key => [key, key]))
      const html = api.buildPrintHTML(data, labels)
      const doc = new DOMParser().parseFromString(html, 'text/html')
      const root = doc.body.firstElementChild!
      const bytes = await api.renderTicketHtmlToEscPosRaw(html)
      return { root: root.getAttribute('data-receipt-root'), children: doc.body.children.length,
        rows: Array.from(root.querySelectorAll('tbody tr')).map(row => row.textContent),
        text: root.textContent, unchanged: before === JSON.stringify(data), byteLength: bytes.length,
        bands: Array.from(bytes).filter((value, i) => value === 0x1b && bytes[i + 1] === 0x2a && bytes[i + 2] === 0x21).length,
      }
    })
    assert.equal(result.root, '')
    assert.equal(result.children, 1)
    assert.equal(result.rows.length, 21)
    for (let i = 0; i < 21; i++) assert.ok(result.rows[i]?.includes(`Historical item ${i} <&>`))
    assert.ok(result.rows[20]?.includes('×3'))
    assert.ok(result.rows[20]?.includes('$99.50'))
    assert.ok(result.text?.includes('S-20261130-STD9E5497D-0001'))
    assert.ok(result.text?.includes('$299.50'))
    assert.ok(result.text?.includes('large <&>'))
    assert.equal(result.unchanged, true)
    assert.ok(result.byteLength > 3481 && result.bands > 2, 'full content must produce more than the truncated heading')
    const detail = readFileSync(resolve('app/components/OrderDetailSheet.tsx'), 'utf8')
    assert.match(detail, /status\.state === 'PRINTED'.*label: '已提交打印，出纸待确认'/)
    assert.doesNotMatch(detail, /label: '已打印'/)
    console.log('PASS complete historical receipt: 21 lines, quantities, $299.50, escaped text, unchanged input, real bitmap rendering; truthful status label', result.byteLength)
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })

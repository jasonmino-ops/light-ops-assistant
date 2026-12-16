import { expect, test, type Page } from '@playwright/test'
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// Real settings component and print renderer, no network or physical print bridge.
const origin = 'http://127.0.0.1:55474'
let script: string
test.beforeAll(async () => {
  const output = await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import React from 'react'
      import { createRoot } from 'react-dom/client'
      import { ReceiptSettings } from './app/settings/ReceiptSettings'
      import { renderDesktopReceiptHtml as render, printDesktopReceipt as legacy } from './app/components/DesktopReceipt'
      import { getKitchenTicketHtmlForTest as kitchen } from './app/components/KitchenTicket'
      import { renderDiningKitchenNoticeHtml as notice } from './lib/dine-in/ticket-renderer'
      import { saveReceiptProfile as save } from './lib/receipt-profile'
      import { prepareReceiptLogo } from './lib/receipt-logo'
      import { renderTicketHtmlToEscPosRaw as raw } from './lib/qzHtmlBitmapRenderer'
      const store = {storeId:'one',storeCode:'SHOP-1',storeName:'Store A',currencyCode:'USD',
        contactPhone:'test-only',storeLat:1,businessType:'FOOD'}
      const data = {storeName:store.storeName,orderNo:'S-20261216-SHOP-1-0001',createdAt:'sample',
        paymentMethod:'CASH',currencyCode:'USD',totalAmount:36.5,items:[{name:'Item',qty:1,price:36.5,lineAmount:36.5}]}
      const profile = {gapMm:50,adjustmentMm:0,largeTotal:true,showKhr:true,logo:null}
      localStorage.setItem('cashier:deviceId','desktop-example')
      Object.assign(window,{store,data,profile,save,render,legacy,raw,prepareReceiptLogo,kitchen,notice,
        eshopDesktopRuntime:{isDesktop:true,windowRole:'employee'},eshopV3Printing:{submit(){throw Error('unexpected print')}}})
      createRoot(document.getElementById('root')).render(<ReceiptSettings store={store} lang="en"/>)
    ` },
    bundle: true, write: false, platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_QZ_PRINT_PREVIEW_LABEL': 'undefined' },
  })
  script = output.outputFiles[0].text
})

async function open(page: Page) {
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' }))
  await page.goto(origin + '/desktop/pos?storeCode=SHOP-1')
  await page.addScriptTag({ content: script })
}

test('default HTML remains byte-identical and a saved draft is restricted to its own store, device and paid receipt', async ({ page }) => {
  await open(page)
  const result = await page.evaluate(() => {
    const { store, data, save, render, profile } = window as any
    const ticket = () => render({ ...data }, 'zh')
    const original = ticket()
    save(store, profile)
    const enabled = render(data, 'zh')
    const mismatches = [
      render({ ...data, storeName: 'Another' }, 'zh'),
      render({ ...data, orderNo: 'S-20261216-SHOP-2-0001' }, 'zh'),
      render({ ...data, orderNo: undefined }, 'zh'),
    ]
    for (const url of ['/desktop/dine-in?storeCode=SHOP-2','/desktop/pos?storeCode=SHOP-1&storeCode=SHOP-1',
      '/desktop/pos', '/records?storeCode=SHOP-1', '/cashier?storeCode=SHOP-1']) {
      history.replaceState(null, '', url)
      mismatches.push(ticket())
    }
    history.replaceState(null, '', '/desktop/dine-in?storeCode=SHOP-1')
    const dining = ticket()
    localStorage.setItem('cashier:deviceId', 'desktop-other')
    mismatches.push(ticket(), render(data, 'zh'))
    localStorage.setItem('cashier:deviceId', 'desktop-example')
    save(store, null)
    const unchanged = render(data, 'zh')
    const reset = ticket()
    save(store, { ...profile, adjustmentMm: -31 })
    mismatches.push(ticket())
    save(store, { ...profile, gapMm: '0; background: url(https://invalid)' })
    const bad = ticket()
    save(store, { ...profile, logo: { width: 100, height: 100, bits: 'broken' } })
    const badLogo = ticket()
    Storage.prototype.getItem = () => { throw Error('blocked') }
    return { original, enabled, mismatches, dining, unchanged, reset, bad, badLogo, blocked: ticket() }
  })
  // Captured from the unmodified renderer at ce82913d3. 'sample' avoids locale/date dependencies.
  expect(createHash('sha256').update(result.original).digest('hex')).toBe('594aae53c07601b6663f97b1ce0d00fb861431923141faa07c298d96370c7940')
  expect(result.enabled).toContain('KHR 149,650')
  expect(result.dining).toBe(result.enabled)
  expect(result.unchanged).toBe(result.enabled)
  for (const html of result.mismatches) expect(html).not.toContain('KHR')
  for (const html of [result.reset, result.bad, result.blocked]) expect(html).toBe(result.original)
  expect(result.badLogo).toBe(result.enabled)
})

test('the same sale keeps the original document on legacy window and configured QZ fallback', async ({ page }) => {
  await open(page)
  const result = await page.evaluate(async () => {
    const { store, data, profile, render, save, legacy, raw } = window as any
    const original = render({ ...data }, 'zh')
    save(store, profile)
    const v3 = render(data, 'zh')
    let written = ''
    // Simulate the existing V2_FALLBACK_REQUIRED handoff. Never open or print a real window.
    window.open = () => ({
      document: { open() {}, write(html: string) { written = html }, close() {} },
      focus() {}, addEventListener() {}, removeEventListener() {}, closed: true, print() {},
    } as unknown as Window)
    legacy(data, 'zh')
    localStorage.setItem('cashier:qzPrintEnabled:SHOP-1', '1')
    const qz = render(data, 'zh')
    const expected = await raw(original)
    const actual = await raw(qz)
    return { v3: v3.includes('KHR'), windowOriginal: written === original, qzOriginal: qz === original &&
      actual.length === expected.length && actual.every((byte: number, i: number) => byte === expected[i]) }
  })
  expect(result).toEqual({ v3: true, windowOriginal: true, qzOriginal: true })
})

test('owner can preview, export a non-sale test receipt, save and reset without issuing a job', async ({ page }) => {
  await open(page)
  const entry = page.getByRole('button', { name: /Checkout receipt style/ })
  await entry.click()
  const enable = page.getByRole('checkbox', { name: /Customize/ })
  await enable.check()
  const file = page.locator('input[type=file]')
  await file.setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('<svg onload=alert(1)>') })
  await expect(page.getByRole('alert')).toBeVisible()
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 200
    canvas.height = 100
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'red'
    ctx.fillRect(8, 8, 20, 20)
    ctx.fillStyle = 'black'
    ctx.fillRect(44, 12, 145, 52)
    return canvas.toDataURL().split(',')[1]
  })
  await file.setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  const preview = page.getByRole('img', { name: '80 mm preview' })
  await expect(page.getByRole('button', { name: 'Replace' })).toBeVisible()
  await expect(preview).toBeVisible()
  await expect(preview).toHaveJSProperty('naturalWidth', 576)
  const height = await preview.evaluate((image: HTMLImageElement) => image.naturalHeight)
  const gap = page.getByRole('combobox', { name: 'Last line to cut' })
  const adjustment = page.getByRole('combobox', { name: 'Printer adjustment' })
  await expect(gap).toHaveValue('50')
  await adjustment.selectOption('-5')
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalHeight)).toBeLessThan(height)
  await gap.selectOption('60')
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalHeight)).toBeGreaterThan(height)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download test receipt' }).click()
  const html = readFileSync(await (await download).path(), 'utf8')
  expect(html).toContain('TEST · NO SALE')
  expect(html).toContain('@page{size:80mm')
  expect(html).toContain(await preview.getAttribute('src') as string)
  expect(html).not.toMatch(/<script|https?:|onload=/)
  const save = page.getByRole('button', { name: 'Save receipt style' })
  await save.click()
  await expect(entry).toContainText('Enabled')
  const keys = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('eshop:receipt:v1:desktop-example:SHOP-1')!)).sort())
  expect(keys).toEqual(['profile', 'storeCode', 'storeId', 'storeName'])
  const sale = () => page.evaluate(() => { const w = window as any; return w.render({ ...w.data }, 'zh') })
  expect(await sale()).toContain(`padding-bottom: ${53 * 74 / 72}mm`)
  await entry.click()
  await expect(adjustment).toHaveValue('-5')
  await expect(gap).toHaveValue('60')
  await expect(preview).toBeVisible()
  await enable.uncheck()
  await save.click()
  await expect(entry).toContainText('Default')
  expect(await sale()).not.toContain('<img')
})

test('real thermal stream keeps centered artwork, blank paper bands, original feed and one cut', async ({ page }) => {
  await open(page)
  const result = await page.evaluate(async () => {
    const { data, store, profile, render, save, prepareReceiptLogo, raw } = window as any
    const canvas = document.createElement('canvas')
    canvas.width = 360
    canvas.height = 120
    const ctx = canvas.getContext('2d')!
    ctx.fillRect(20, 10, 300, 100)
    ctx.clearRect(50, 25, 240, 70)
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(b => resolve(b!)))
    const logo = await prepareReceiptLogo(new File([blob], 'test.png', { type: 'image/png' }))
    const run = async (gapMm: number, lang = 'en', adjustmentMm = 0) => {
      save(store, { ...profile, logo, gapMm, adjustmentMm })
      const bytes: Uint8Array = await raw(render({ ...data }, lang))
      const stride = 576 * 3 + 6
      const dots = []
      let lastInk = 0
      for (let i = 5; i < bytes.length - 8; i += stride) {
        if (bytes.slice(i, i + 5).join() !== '27,42,33,64,2' || bytes[i + stride - 1] !== 10) throw Error('unexpected band')
        for (let x = 0; x < 576; x++) for (let y = 0; y < 24; y++) {
          if (bytes[i + 5 + x * 3 + (y >> 3)] & (128 >> (y & 7))) lastInk = Math.max(lastInk, (i - 5) / stride * 24 + y)
        }
        dots.push(...bytes.slice(i + 5, i + stride - 1))
      }
      const first = dots.slice(0, 576 * 3)
      return { first: Math.floor(first.findIndex(v => v > 0) / 3), last: Math.floor(first.findLastIndex(v => v > 0) / 3),
        trailer: bytes.slice(-8).join(), blank: dots.length * 8 / 576 - 1 - lastInk }
    }
    return { normal: await run(0), extra: await run(50), zh: await run(50, 'zh'), km: await run(50, 'km'),
      adjusted: await run(50, 'en', -6) }
  })
  expect(Math.abs(result.extra.first + result.extra.last - 575)).toBeLessThanOrEqual(3)
  expect(result.extra.last - result.extra.first).toBeGreaterThan(410)
  expect(result.extra.trailer).toBe('27,50,27,100,3,29,86,0')
  for (const ticket of [result.extra, result.zh, result.km]) {
    // 50 mm at 8 dots/mm, with one 24-dot band of rounding allowance.
    expect(Math.abs(ticket.blank - 400)).toBeLessThanOrEqual(24)
  }
  expect(result.extra.blank - result.normal.blank).toBe(384)
  expect(result.extra.blank - result.adjusted.blank).toBe(48)
})

test('only the paid FRONT changes for the same bill, all kitchen and menu bytes stay identical', async ({ page }) => {
  await open(page)
  const result = await page.evaluate(async () => {
    const { data, store, profile, render, raw, save, kitchen, notice } = window as any
    history.replaceState(null, '', '/desktop/dine-in?storeCode=SHOP-1')
    const bill = { ...data, createdAt: '2026-12-16T09:00:00Z' }
    const noticeData = {
      kind: 'ORDER', subject: 'ORDER', seq: 1, refSeq: null, billNo: bill.orderNo, tableName: 'A',
      areaKind: 'HALL', guestCount: 2, createdAt: bill.createdAt,
      lines: [{ saleRecordId: 'item-1', name: bill.items[0].name, spec: null, quantity: 1 }],
    }
    const tickets = async () => {
      const front = await raw(render({ ...bill }, 'zh'))
      const other = [await raw(kitchen(bill, 'zh'))]
      for (const ticketMode of ['TOTAL', 'SINGLE', 'MENU', 'REPRINT']) {
        other.push(await raw(notice({ ...noticeData, ticketMode }, bill.storeName, 'zh')))
      }
      return { front, other }
    }
    const before = await tickets()
    save(store, profile)
    const after = await tickets()
    return {
      enlarged: after.front.length > before.front.length,
      identical: before.other.every((bytes: Uint8Array, i) => bytes.length === after.other[i].length &&
        bytes.every((byte, j) => byte === after.other[i][j])),
    }
  })
  expect(result).toEqual({ enlarged: true, identical: true })
})

test('USD and XAF long totals fit all locales with KHR only for USD', async ({ page }) => {
  await open(page)
  for (const lang of ['zh', 'en', 'km']) for (const currency of ['USD', 'XAF']) {
    const html = await page.evaluate(({ lang, currency }) => {
      const { data, store, profile, render, save } = window as any
      localStorage.setItem('cashier:usdKhrRate', '4000')
      save(store, profile)
      return render({ ...data, currencyCode: currency, totalAmount: 1234567890123.45 }, lang)
    }, { lang, currency })
    const layout = await page.evaluate((html) => {
      const frame = document.createElement('iframe')
      document.body.append(frame)
      const doc = frame.contentDocument!
      doc.open()
      doc.write(html)
      doc.close()
      const receipt = doc.querySelector<HTMLElement>('.receipt')!
      const overflow = [...doc.querySelectorAll<HTMLElement>('.total,.reference,.total span,.reference span')].some(el =>
        el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > receipt.getBoundingClientRect().right + 1)
      const result = { overflow, total: doc.querySelector('.total span:last-child')?.textContent, ref: doc.querySelector('.reference span:last-child')?.textContent }
      frame.remove()
      return result
    }, html as string)
    expect(layout.overflow).toBe(false)
    expect(layout.total).toBe(currency === 'XAF' ? '1,234,567,890,123.45 F' : '$1234567890123.45')
    expect(layout.ref).toBe(currency === 'XAF' ? undefined : 'KHR 4,938,271,560,493,800')
  }
})

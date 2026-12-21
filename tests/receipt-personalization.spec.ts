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
      import LangProvider from './app/components/LangProvider'
      import OrderDetailSheet from './app/components/OrderDetailSheet'
      import { DesktopReceiptPreview, renderDesktopReceiptHtml as render, printDesktopReceipt as legacy } from './app/components/DesktopReceipt'
      import { getKitchenTicketHtmlForTest as kitchen } from './app/components/KitchenTicket'
      import { renderDiningKitchenNoticeHtml as notice } from './lib/dine-in/ticket-renderer'
      import { frontReprintReceiptAppearance as reprintAppearance, saveReceiptProfile as save } from './lib/receipt-profile'
      import { readQzPrintEnabled as readQz, writeQzPrintEnabled as writeQz } from './lib/cashier-qz-config'
      import { shouldUseQzPrint, submitDesktopReceiptPrint } from './lib/qzPrinterAdapter'
      import { prepareReceiptLogo } from './lib/receipt-logo'
      import { renderTicketHtmlToEscPosRaw as raw } from './lib/qzHtmlBitmapRenderer'
      const store = {storeId:'one',storeCode:'SHOP-1',storeName:'Store A',currencyCode:'USD',
        contactPhone:'test-only',storeLat:1,businessType:'FOOD'}
      const data = {storeName:store.storeName,orderNo:'S-20261216-SHOP-1-0001',createdAt:'sample',
        paymentMethod:'CASH',currencyCode:'USD',totalAmount:36.5,items:[{name:'Item',qty:1,price:36.5,lineAmount:36.5}]}
      const profile = {topAdjustmentMm:0,adjustmentMm:0,largeTotal:true,showKhr:true,logo:null}
      localStorage.setItem('cashier:deviceId','desktop-example')
      const preview = () => {
        const host = document.createElement('div')
        document.body.appendChild(host)
        createRoot(host).render(<DesktopReceiptPreview data={data} lang="zh" onClose={() => {}} onPrint={() => {}}/>)
      }
      const showOrder = () => {
        let host = document.querySelector('#order-fixture')
        if (!host) {
          host = document.createElement('div')
          host.id = 'order-fixture'
          document.body.appendChild(host)
        }
        createRoot(host).render(<LangProvider><OrderDetailSheet orderNo={data.orderNo} onClose={() => {}}/></LangProvider>)
      }
      Object.assign(window,{showOrder,reprintAppearance,readQz,writeQz,shouldUseQzPrint,submitDesktopReceiptPrint,preview,store,data,profile,save,render,legacy,raw,prepareReceiptLogo,kitchen,notice,
        eshopDesktopRuntime:{isDesktop:true,windowRole:'employee'},eshopV3Printing:{submit(){throw Error('unexpected print')}}})
      createRoot(document.getElementById('root')).render(<ReceiptSettings store={store} lang="en"/>)
    ` },
    bundle: true, write: false, platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_QZ_PRINT_PREVIEW_LABEL': 'undefined' },
    plugins: [{
      name: 'history-raster-fixture',
      setup(builder) {
        builder.onResolve({ filter: /qzHtmlBitmapRenderer$/ }, ({ importer }) => {
          if (importer.endsWith('/OrderDetailSheet.tsx')) return { path: 'raster', namespace: 'history-fixture' }
        })
        builder.onLoad({ filter: /.*/, namespace: 'history-fixture' }, () => ({
          resolveDir: process.cwd(), loader: 'ts', contents: `
            import { renderTicketHtmlToEscPosRaw as raster } from './lib/qzHtmlBitmapRenderer'
            import { ES_TRAY_MAX_COMMAND_BYTES } from './lib/es-tray-relay/config'
            export async function renderTicketHtmlToEscPosRaw(html: string) {
              if (html.includes('class="receipt"')) {
                const mode = (window as any).historyRasterFault
                if (mode === 'failure') throw new Error('fixture raster failure')
                if (mode === 'oversize') return new Uint8Array(ES_TRAY_MAX_COMMAND_BYTES + 1)
              }
              return raster(html)
            }`,
        }))
      },
    }],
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
    save(store, { ...profile, topAdjustmentMm: 31 })
    mismatches.push(ticket())
    save(store, { ...profile, adjustmentMm: -31 })
    mismatches.push(ticket())
    save(store, { ...profile, topAdjustmentMm: '0; background: url(https://invalid)' })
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

test('signed QZ keeps the default sale through failed writes, cross-window drift and delayed fallback', async ({ page }) => {
  await open(page)
  const result = await page.evaluate(async () => {
    const { data, store, profile, save, render, readQz, writeQz, shouldUseQzPrint, submitDesktopReceiptPrint } = window as any
    const original = render({ ...data }, 'zh')
    save(store, profile)
    const sale = () => render({ ...data }, 'zh')
    const key = 'cashier:qzPrintEnabled:SHOP-1'
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, value) {
      if (k === key) throw new DOMException('full', 'QuotaExceededError')
      return set.call(this, k, value)
    }
    const before = render(data, 'zh')
    let error = ''
    try { writeQz(store.storeCode, true) } catch (e) { error = (e as DOMException).name }
    Storage.prototype.setItem = set
    const sent: string[] = []
    const useQz = shouldUseQzPrint({ qzPrintEnabled: true, hasKitchenTicket: false, qzStatus: 'online', selectedPrinter: 'mock' })
    const client = {
      websocket: { isActive: () => true }, configs: { create: () => ({}) },
      print: async (_config: unknown, payload: { data: string }[]) => { sent.push(payload[0].data) },
    }
    const submit = (receipt: unknown) => submitDesktopReceiptPrint({
      useQz, printerName: 'mock', html: render(receipt, 'zh'), client,
      legacyPrint: () => { throw Error('unexpected legacy print') },
    })
    await submit(data)
    localStorage.setItem(key, '1')
    const loaded = readQz(store.storeCode)
    localStorage.setItem(key, '0') // A second window cannot switch this POS off.
    const pending = { ...data }
    const preview = render(pending, 'zh')
    writeQz(store.storeCode, false) // V3 admission is still pending for this receipt.
    await submit(pending)
    writeQz('SHOP-2', true)
    return { error, loaded, originalPreview: preview === original, defaultJobs: sent.map(html => html === original),
      customized: before.includes('KHR') && sale() === before }
  })
  expect(result).toEqual({ error: 'QuotaExceededError', loaded: true, originalPreview: true,
    defaultJobs: [true, true], customized: true })
})

test('sale preview identifies V3 and the legacy exception, QZ shows the default document', async ({ page }) => {
  await open(page)
  await page.evaluate(() => {
    const { store, profile, save, preview } = window as any
    const { topAdjustmentMm, ...previous } = profile
    save(store, { ...previous, gapMm: 50 })
    preview()
  })
  await expect(page.getByText(/V3 前台样式预览。回退到旧版打印时使用默认样式/)).toHaveCount(1)
  await expect(page.locator('iframe').first()).toHaveAttribute('srcdoc', /KHR 149,650/)
  await page.evaluate(() => {
    localStorage.setItem('cashier:qzPrintEnabled:SHOP-1', '1')
    const { preview } = window as any
    preview()
  })
  await expect(page.locator('iframe')).toHaveCount(2)
  await expect(page.locator('iframe').last()).not.toHaveAttribute('srcdoc', /KHR/)
  await expect(page.getByText(/V3 前台样式预览/)).toHaveCount(1)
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
  const top = page.getByRole('combobox', { name: 'Top adjustment' })
  const adjustment = page.getByRole('combobox', { name: 'Bottom adjustment' })
  await expect(page.getByText(/Target 35 mm/)).toBeVisible()
  await expect(top).toHaveValue('0')
  await expect(adjustment).toHaveValue('0')
  await adjustment.selectOption('-5')
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalHeight)).toBeLessThan(height)
  await top.selectOption('11')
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
  expect(await sale()).toContain(`padding: ${45.75 * 74 / 72}mm 0 ${28 * 74 / 72}mm`)
  await entry.click()
  await expect(adjustment).toHaveValue('-5')
  await expect(top).toHaveValue('11')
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
    const run = async (lang = 'en', topAdjustmentMm = 0, adjustmentMm = 0, artwork = logo) => {
      save(store, { ...profile, logo: artwork, topAdjustmentMm, adjustmentMm })
      const bytes: Uint8Array = await raw(render({ ...data }, lang))
      const stride = 576 * 3 + 6
      let firstInk = Infinity
      let lastInk = 0
      for (let i = 5; i < bytes.length - 8; i += stride) {
        if (bytes.slice(i, i + 5).join() !== '27,42,33,64,2' || bytes[i + stride - 1] !== 10) throw Error('unexpected band')
        for (let x = 0; x < 576; x++) for (let y = 0; y < 24; y++) {
          if (bytes[i + 5 + x * 3 + (y >> 3)] & (128 >> (y & 7))) {
            const row = (i - 5) / stride * 24 + y
            firstInk = Math.min(firstInk, row)
            lastInk = Math.max(lastInk, row)
          }
        }
      }
      const start = 5 + Math.floor(firstInk / 24) * stride + 5
      const first = bytes.slice(start, start + 576 * 3)
      return { top: firstInk, first: Math.floor(first.findIndex(v => v > 0) / 3), last: Math.floor(first.findLastIndex(v => v > 0) / 3),
        trailer: bytes.slice(-8).join(), blank: (bytes.length - 13) / stride * 24 - 1 - lastInk }
    }
    return { normal: await run(), zh: await run('zh'), km: await run('km'), text: await run('zh', 0, 0, null),
      topTrim: await run('en', 6), bottomTrim: await run('en', 0, -6) }
  })
  const { normal, topTrim, bottomTrim } = result
  expect(Math.abs(normal.first + normal.last - 575)).toBeLessThanOrEqual(3)
  expect(normal.last - normal.first).toBeGreaterThan(410)
  for (const ticket of Object.values(result)) expect(ticket.trailer).toBe('27,50,27,100,3,29,86,0')
  for (const ticket of [normal, result.zh, result.km, result.text]) {
    // 35 mm at 8 dots/mm, allowing one 24-dot band at the end.
    expect(Math.abs(ticket.top - 280)).toBeLessThanOrEqual(8)
    expect(Math.abs(ticket.blank - 280)).toBeLessThanOrEqual(24)
  }
  expect(Math.abs(topTrim.top - normal.top - 48)).toBeLessThanOrEqual(2)
  expect(Math.abs(topTrim.blank - normal.blank)).toBeLessThanOrEqual(2)
  expect(bottomTrim.top).toBe(normal.top)
  expect(normal.blank - bottomTrim.blank).toBe(48)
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

test('only personalized dining receipts promote the labelled table, with safe wrapping in all locales', async ({ page }) => {
  await open(page)
  for (const [lang, label, title] of [['zh', '桌台', '销售小票'], ['en', 'Table', 'Receipt'], ['km', 'តុ', 'វិក្កយបត្រ']]) {
    const result = await page.evaluate(({ lang, label }) => {
      const { data, store, profile, render, save } = window as any
      history.replaceState(null, '', '/desktop/dine-in?storeCode=SHOP-1')
      const room = '103沈阳厅<&>' + 'A'.repeat(28)
      const bill = (value: string) => ({ ...data, extraLines: [{ label: 'Other', value: '999' }, { label, value }] })
      const heading = (html: string) => new DOMParser().parseFromString(html, 'text/html').querySelector('.title')?.textContent
      save(store, null)
      const defaults = [heading(render(bill(room), lang))]
      save(store, profile)
      defaults.push(heading(render(bill('  '), lang)), heading(render({ ...bill(room), legacyWindow: true }, lang)))
      const frame = document.createElement('iframe')
      document.body.append(frame)
      const doc = frame.contentDocument!
      doc.open()
      doc.write(render(bill(room), lang))
      doc.close()
      const el = doc.querySelector<HTMLElement>('.title')!
      const css = frame.contentWindow!.getComputedStyle(el)
      const result = { defaults, room, name: el.textContent, size: parseInt(css.fontSize), weight: Number(css.fontWeight),
        repeated: doc.querySelector('.meta')?.textContent?.includes(room),
        align: css.textAlign, fits: el.scrollWidth <= el.clientWidth + 1 }
      frame.remove()
      return result
    }, { lang, label })
    expect(result.defaults).toEqual([title, title, title])
    expect(result.name).toBe(result.room)
    expect(result.align).toBe('center')
    expect(result.weight).toBeGreaterThanOrEqual(700)
    expect(result.size).toBeGreaterThan(13)
    expect(result.repeated).toBe(false)
    expect(result.fits).toBe(true)
  }
})

test('multi-batch dining tickets still fit V3 with a 40-character table heading', async ({ page }) => {
  await open(page)
  for (const [lang, label, symbol, count] of [['zh', '桌台', '一', 552], ['en', 'Table', 'W', 552], ['km', 'តុ', 'ក', 511]] as const) {
    const size = await page.evaluate(async ({ lang, label, symbol, count }) => {
      const { data, store, profile, render, raw, save } = window as any
      history.replaceState(null, '', '/desktop/dine-in?storeCode=SHOP-1')
      save(store, { ...profile, showKhr: false })
      const html = render({ ...data, totalAmount: count, createdAt: '2026-12-16T03:58:00Z',
        extraLines: [{ label, value: symbol.repeat(40) }, { label: '人数', value: '8' }],
        items: Array.from({ length: count }, (_, i) => ({ name: 'Dish ' + i, qty: 1, price: 1, lineAmount: 1 })),
      }, lang)
      const doc = new DOMParser().parseFromString(html, 'text/html')
      return { title: doc.querySelector('.title')?.textContent, lines: doc.querySelectorAll('.item').length,
        bytes: (await raw(html)).byteLength }
    }, { lang, label, symbol, count })
    expect(size.title).toBe(symbol.repeat(40))
    expect(size.lines).toBe(count)
    expect(size.bytes).toBeGreaterThan(3_000_000)
    expect(size.bytes).toBeLessThanOrEqual(3 * 1024 * 1024)
  }
})

test('V3 Records FRONT uses the same saved logo, adjustments and total scale on the matching device', async ({ page }) => {
  await open(page)
  const result = await page.evaluate(async () => {
    const { data, profile, store, save, render, prepareReceiptLogo, reprintAppearance, writeQz } = window as any
    const canvas = document.createElement('canvas')
    canvas.width = 360
    canvas.height = 120
    const ctx = canvas.getContext('2d')!
    ctx.fillRect(20, 10, 300, 100)
    ctx.clearRect(55, 25, 180, 55)
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)))
    const logo = await prepareReceiptLogo(new File([blob], 'receipt-test.png', { type: 'image/png' }))
    save(store, { ...profile, logo, topAdjustmentMm: 7, adjustmentMm: -5 })
    const sale = render({ ...data }, 'en')
    history.replaceState(null, '', '/records?from=desktop&storeCode=SHOP-1')
    const appearance = reprintAppearance(data)
    const rejected = [
      reprintAppearance({ ...data, storeName: 'Other' }),
      reprintAppearance({ ...data, orderNo: 'S-20261216-SHOP-2-0001' }),
      reprintAppearance({ ...data, orderNo: 'H5-0001' }),
    ]
    for (const url of [
      '/records?storeCode=SHOP-1',
      '/records?from=desktop&storeCode=SHOP-1&storeCode=SHOP-1',
      '/records?from=desktop&from=web&storeCode=SHOP-1',
      '/desktop/pos?storeCode=SHOP-1',
    ]) {
      history.replaceState(null, '', url)
      rejected.push(reprintAppearance(data))
    }
    history.replaceState(null, '', '/records?from=desktop&storeCode=SHOP-1')
    localStorage.setItem('cashier:deviceId', 'desktop-other')
    rejected.push(reprintAppearance(data))
    localStorage.setItem('cashier:deviceId', 'desktop-example')
    writeQz('SHOP-1', true)
    rejected.push(reprintAppearance(data))
    writeQz('SHOP-1', false)
    const bridge = (window as any).eshopV3Printing
    delete (window as any).eshopV3Printing
    rejected.push(reprintAppearance(data))
    ;(window as any).eshopV3Printing = bridge
    save(store, null)
    rejected.push(reprintAppearance(data))
    return { appearance, sale, rejected }
  })
  const { sale, appearance, rejected } = result
  expect(appearance.largeTotal).toBe(true)
  expect(sale).toContain(appearance.logo.src)
  expect(sale).toContain(`padding: ${appearance.paddingTopMm}mm 0 ${appearance.paddingBottomMm}mm`)
  expect(appearance.paddingTopMm).toBe((35 + 7 - 0.25) * 74 / 72)
  expect(appearance.paddingBottomMm).toBe((35 - 5 - 2) * 74 / 72)
  expect(rejected.every(value => value === null)).toBe(true)
})

test('confirmed Records reprint preserves its historical data, task identity and UNKNOWN restriction', async ({ page }) => {
  await open(page)
  const orderNo = 'S-20261216-SHOP-1-0001'
  const createdAt = '2026-12-16T03:58:00.000Z'
  const receiptTime = await page.evaluate(time => new Date(time).toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }), createdAt)
  const originalStatus = { state: 'PRINTED', originalJobId: `network:${'a'.repeat(64)}`, localProofEligible: false }
  const posts: Array<{ requestId: string; role: string; orderNo: string; confirmation: string; rendererVersion: string;
    commandStream: { data: string; sha256: string; byteLength: number } }> = []
  let frontState = 'PRINTED'
  let isDining = false
  await page.route(/\/api\/es-tray-02\/device\//, async route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/orders/' + orderNo)) {
      const settled = { id: 'a', saleType: 'SALE', productNameSnapshot: 'Original dish', specSnapshot: 'Original spec',
        quantity: 2, unitPrice: 12345.67, lineAmount: 24691.34 }
      const items = isDining ? [{ ...settled, id: 'cancelled', productNameSnapshot: 'Cancelled dish', lineAmount: 0 }] : [settled]
      await route.fulfill({ json: { orderNo, storeName: 'Store A', createdAt: isDining ? '2026-12-15T01:00:00Z' : createdAt,
        operatorDisplayName: 'Historical cashier', tableName: isDining ? '103沈阳厅<&>' : 'not a dining order',
        items, totalAmount: isDining ? 0 : settled.lineAmount, saleStatus: 'COMPLETED', paymentMethod: 'CASH', paymentStatus: 'PAID',
        ...(isDining ? { diningSettlement: { items: [settled], totalAmount: settled.lineAmount, createdAt } } : {}) } })
    } else if (path.endsWith('/v3-reprints') && route.request().method() === 'GET') {
      await route.fulfill({ json: { enabled: true, legacyAllowed: false, kitchenEnabled: true,
        roles: { FRONT: { ...originalStatus, state: frontState }, KITCHEN: originalStatus } } })
    } else if (path.endsWith('/v3-reprints')) {
      const body = route.request().postDataJSON()
      posts.push(body)
      if (posts.length === 1) {
        await route.fulfill({ status: 503, json: { error: 'fixture response interrupted' } })
      } else {
        await route.fulfill({ status: 202, json: { schemaVersion: 3, source: 'CLOUD_REMOTE_REPRINT',
          status: 'PENDING_RECEIVE', audited: true, created: true, jobId: 'fixture-job',
          requestId: body.requestId, role: body.role, orderNo: body.orderNo } })
      }
    } else {
      await route.fulfill({ json: { enabled: true } })
    }
  })
  await page.evaluate(() => {
    const { profile, store, save, showOrder } = window as any
    window.alert = () => {}
    history.replaceState(null, '', '/records?from=desktop&storeCode=SHOP-1')
    localStorage.setItem('cashier:posDeviceToken:SHOP-1', 'fixture-token')
    const documents: string[] = []
    ;(window as any).reprintDocuments = documents
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof HTMLIFrameElement && node.srcdoc) documents.push(node.srcdoc)
        }
      }
    }).observe(document.body, { childList: true })
    const logoBits = new Uint8Array(720)
    for (let row = 3; row < 33; row++) logoBits.fill(170, row * 20 + 1, row * 20 + 19)
    save(store, { ...profile, logo: { width: 160, height: 36, bits: btoa(String.fromCharCode(...logoBits)) },
      topAdjustmentMm: 7, adjustmentMm: -5 })
    showOrder()
  })
  const openChoices = () => page.getByRole('button', { name: '补打小票', exact: true }).click()
  const confirm = () => page.getByRole('button', { name: '确认补打', exact: true }).click()
  await openChoices()
  expect(posts).toHaveLength(0)
  await confirm()
  await expect.poll(() => posts.length).toBe(1)
  const [first] = await page.evaluate(() => (window as any).reprintDocuments as string[])
  expect(first).toContain('data:image/png;base64,')
  expect(first).toContain(`padding: ${(35 + 7 - 0.25) * 74 / 72}mm 0 ${(35 - 5 - 2) * 74 / 72}mm`)
  expect(first).toContain('font-size: 26px')
  expect(first).toContain('class="center title">销售小票<')
  expect(first).not.toContain('not a dining order')
  expect(first).toContain('补打 · 已完成 · 已支付')
  expect(first).not.toContain('KHR ')
  for (const value of [orderNo, receiptTime, 'Historical cashier', 'Original dish', 'Original spec', '$12345.67', '$24691.34']) {
    expect(first).toContain(value)
  }
  const bytes = Buffer.from(posts[0].commandStream.data, 'base64')
  expect(bytes.length).toBe(posts[0].commandStream.byteLength)
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(posts[0].commandStream.sha256)
  expect([...bytes.subarray(-8)]).toEqual([27, 50, 27, 100, 3, 29, 86, 0])
  const stride = 576 * 3 + 6
  const bands = (bytes.length - 13) / stride
  let firstInk = Infinity
  let lastInk = -1
  for (let band = 0; band < bands; band++) {
    const columns = 10 + band * stride
    for (let x = 0; x < 576; x++) {
      for (let row = 0; row < 24; row++) {
        if (!(bytes[columns + x * 3 + (row >> 3)] & (128 >> (row & 7)))) continue
        firstInk = Math.min(firstInk, band * 24 + row)
        lastInk = Math.max(lastInk, band * 24 + row)
      }
    }
  }
  expect(Math.abs(firstInk - 42 * 8)).toBeLessThanOrEqual(16)
  expect(Math.abs(bands * 24 - 1 - lastInk - 30 * 8)).toBeLessThanOrEqual(24)
  expect(posts[0]).toMatchObject({ role: 'FRONT', orderNo, confirmation: 'OPERATOR_CONFIRMED', rendererVersion: 'reprint-raw-v1' })
  await expect(page.getByText(/补打请求尚未确认接收/)).toBeVisible()
  await page.evaluate(() => { const { store, save } = window as any; save(store, null) })
  await confirm()
  await expect.poll(() => posts.length).toBe(2)
  expect(posts[1]).toEqual(posts[0])
  await expect(page.getByRole('button', { name: '确认补打' })).toHaveCount(0)

  await openChoices()
  await page.getByRole('button', { name: '厨房', exact: true }).click()
  await confirm()
  await expect.poll(() => posts.length).toBe(3)
  expect(posts[2].role).toBe('KITCHEN')
  await expect(page.getByRole('button', { name: '确认补打' })).toHaveCount(0)
  const [, kitchen] = await page.evaluate(() => (window as any).reprintDocuments as string[])
  expect(kitchen).not.toContain('data:image/png;base64,')
  await openChoices()
  await confirm()
  await expect.poll(() => posts.length).toBe(4)
  const [, , defaultReceipt] = await page.evaluate(() => (window as any).reprintDocuments as string[])
  expect(defaultReceipt).not.toContain('data:image/png;base64,')
  expect(defaultReceipt).toContain('$24691.34')
  expect(posts[3].requestId).not.toBe(posts[0].requestId)
  await expect(page.getByRole('button', { name: '确认补打' })).toHaveCount(0)

  await page.evaluate(() => { const { store, profile, save } = window as any; save(store, profile) })
  for (const [idx, mode] of ['oversize', 'failure'].entries()) {
    await page.evaluate(value => { (window as any).historyRasterFault = value }, mode)
    await openChoices()
    await confirm()
    const count = 5 + idx
    await expect.poll(() => posts.length).toBe(count)
    expect(posts[count - 1].commandStream).toEqual(posts[3].commandStream)
    expect(posts[count - 1].requestId).not.toBe(posts[3].requestId)
    await expect(page.getByRole('button', { name: '确认补打' })).toHaveCount(0)
  }
  await page.evaluate(() => { delete (window as any).historyRasterFault })
  frontState = 'AMBIGUOUS'
  await openChoices()
  await expect(page.getByText('请先确认打印机是否已经出票', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '前台', exact: true })).toHaveCount(0)
  expect(posts).toHaveLength(6)

  isDining = true
  frontState = 'PRINTED'
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.evaluate(() => {
    const { store, profile, save } = window as any
    save(store, profile)
    document.querySelector('#order-fixture')?.remove()
    ;(window as any).showOrder()
  })
  await openChoices()
  await confirm()
  await expect.poll(() => posts.length).toBe(7)
  const dining = await page.evaluate(() => (window as any).reprintDocuments.at(-1) as string)
  const sale = await page.evaluate(() => {
    const { data, render } = window as any
    history.replaceState(null, '', '/desktop/dine-in?storeCode=SHOP-1')
    return render({ ...data, totalAmount: 24691.34, extraLines: [{ label: '桌台', value: '103沈阳厅<&>' }],
      items: [{ name: 'Original dish', spec: 'Original spec', qty: 2, price: 12345.67, lineAmount: 24691.34 }] }, 'zh') as string
  })
  for (const section of [/<style>[\s\S]*?<\/style>/, /<div class="center title[^>]*>.*?<\/div>/,
    /<div class="items">[\s\S]*?<div class="divider">/, /<div class="row total">.*?<\/div>/]) {
    const normal = sale.match(section)?.[0]
    expect(normal).toBeTruthy()
    expect(dining.match(section)?.[0]).toBe(normal)
  }
  expect(sale).toContain('.title.table { font-size: 20px;')
  expect(sale).not.toContain('补打')
  expect(dining).toContain('补打 · 已完成 · 已支付')
  expect(dining).toContain('103沈阳厅&lt;&amp;&gt;')
  expect(dining).toContain(receiptTime)
  expect(dining).toContain('width: 74mm')
  expect(dining).toContain('Original dish')
  expect(dining).not.toContain('Cancelled dish')
  expect(dining).toContain('$24691.34')
})

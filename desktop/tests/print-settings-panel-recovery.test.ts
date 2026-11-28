import path from 'node:path'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from '@playwright/test'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let browser: Browser
let bundle: string
beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import React from 'react'; import { createRoot } from 'react-dom/client';
      import { PrintSettingsPanel } from './app/management/PrintSettingsPanel';
      window.calls = []; window.reads = 0;
      window.eshopDesktopV3PrintSettings = { request: async input => {
        window.calls.push(input); window.reads++;
        if (input.action === 'save' && window.saveFailure) return {ok:false,code:window.saveFailure};
        if (window.reads === 1 && window.initialError) return {ok:false,code:window.initialError};
        if (input.action === 'queues') return {ok:true,queues:window.queueChoices};
        if (window.holdRead) { window.holdRead = false; return await new Promise(r => window.finishRead = r); }
        return {ok:true,state:structuredClone(window.snapshot)};
      }};
      const root = createRoot(document.getElementById('root'));
      window.mountStore = store => root.render(<PrintSettingsPanel storeCode={store} onLegacy={()=>{}} legacyBusy={false}/>);
      window.unmountPanel = () => root.unmount(); window.mountStore('SHOP-A');`,
      resolveDir: path.resolve(__dirname, '../..'), loader: 'tsx',
    },
    bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
    plugins: [{ name: 'test-locale', setup(builder) {
      builder.onResolve({ filter: /LangProvider$/ }, () => ({ path: 'locale', namespace: 'test' }))
      builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const useLocale=()=>({t:key=>key})' }))
    } }],
  })
  bundle = result.outputFiles[0].text
  browser = await chromium.launch({ headless: true })
}, 30_000)
afterAll(async () => { await browser?.close() })

const state = (blockedCode: string | null = 'PRINT_SETTINGS_AUTHORITY_REQUIRED') => ({
  mode: 'V3', revision: 4, blockedCode, usbSupported: true,
  front: { kind: 'TCP', host: '10.0.0.11', port: 9100 },
  kitchen: { kind: 'TCP', host: '10.0.0.12', port: 9100 },
})
async function panel(snapshot: unknown = state(), initialError: string | null = null) {
  const page = await browser.newPage()
  page.on('pageerror', (error) => console.error('settings fixture page error:', error.message))
  await page.clock.install()
  await page.setContent('<div id="root"></div>')
  await page.evaluate(({ value, error }) => { (window as any).snapshot = value; (window as any).initialError = error }, { value: snapshot, error: initialError })
  await page.addScriptTag({ content: bundle })
  await page.locator('[data-print-settings-ui]').waitFor()
  await page.waitForFunction(() => (window as any).reads > 0)
  await page.evaluate(() => new Promise(r => requestAnimationFrame(r)))
  return page
}
async function tick(page: Page) { await page.clock.runFor(3_100); await page.evaluate(() => new Promise(r => requestAnimationFrame(r))) }

describe('product settings authority recovery UI', () => {
  it('recovers authority lost during a save and clears only its stale rejection feedback', async () => {
    const page = await panel(state(null))
    try {
      await page.locator('input').nth(2).fill('10.4.5.6')
      await page.evaluate(() => { (window as any).saveFailure = 'PRINT_SETTINGS_AUTHORITY_REQUIRED' })
      await page.getByRole('button', { name: 'printSettings.save', exact: true }).nth(1).click()
      await page.getByText('printSettings.saveFailedTitle', { exact: true }).waitFor()
      await tick(page)
      expect(await page.locator('input').nth(2).inputValue()).toBe('10.4.5.6')
      expect(await page.getByText('printSettings.saveFailedTitle', { exact: true }).count()).toBe(0)
      expect(await page.getByRole('button', { name: 'printSettings.save', exact: true }).nth(1).isEnabled()).toBe(true)
      expect(await page.evaluate(() => (window as any).calls.filter((c: any) => c.action === 'save').length)).toBe(1)
    } finally { await page.close() }
  })

  it('recovers an initial authority rejection without requiring a manual page refresh', async () => {
    const page = await panel(state(null), 'PRINT_SETTINGS_AUTHORITY_REQUIRED')
    try {
      await tick(page)
      expect(await page.locator('fieldset').count()).toBe(2)
      expect(await page.getByText('printSettings.authority', { exact: true }).count()).toBe(0)
    } finally { await page.close() }
  })

  it('refreshes recovered authority while preserving both role drafts and never saving or testing automatically', async () => {
    const page = await panel()
    try {
      const fields = page.locator('input')
      await fields.nth(0).fill('10.1.2.3')
      await fields.nth(2).fill('10.4.5.6')
      await page.evaluate(value => { (window as any).snapshot = value }, state(null))
      await tick(page)
      expect(await fields.nth(0).inputValue()).toBe('10.1.2.3')
      expect(await fields.nth(2).inputValue()).toBe('10.4.5.6')
      expect(await page.getByRole('button', { name: 'printSettings.save', exact: true }).nth(1).isEnabled()).toBe(true)
      expect(await page.evaluate(() => (window as any).calls.every((c: any) => c.action === 'read'))).toBe(true)
    } finally { await page.close() }
  })

  it('requires explicit refresh on revision drift and preserves the edited address', async () => {
    const page = await panel()
    try {
      await page.locator('input').nth(2).fill('10.4.5.6')
      await page.evaluate(value => { (window as any).snapshot = { ...value, revision: 5 } }, state(null))
      await tick(page)
      expect(await page.locator('input').nth(2).inputValue()).toBe('10.4.5.6')
      expect(await page.getByRole('button', { name: 'printSettings.save', exact: true }).nth(1).isDisabled()).toBe(true)
      expect(await page.getByText('printSettings.stale', { exact: true }).count()).toBe(1)
    } finally { await page.close() }
  })

  it('ignores a delayed recovery read from another store', async () => {
    const page = await panel()
    try {
      await page.evaluate(() => { (window as any).holdRead = true })
      await tick(page)
      await page.evaluate(value => { (window as any).snapshot = { ...value, revision: 9 }; (window as any).mountStore('SHOP-B') }, state(null))
      await page.waitForFunction(() => (window as any).calls.some((c: any) => c.storeCode === 'SHOP-B'))
      await page.evaluate(value => { (window as any).finishRead({ ok: true, state: value }) }, state())
      await page.evaluate(() => new Promise(r => requestAnimationFrame(r)))
      expect(await page.getByText('10.0.0.12:9100', { exact: true }).count()).toBe(1)
      expect(await page.getByText('printSettings.authority', { exact: true }).count()).toBe(0)
    } finally { await page.close() }
  })

  it('does not refresh or unlock a physical UNKNOWN', async () => {
    const page = await panel(state('LOCAL_EFFECT_AMBIGUITY'))
    try {
      await page.evaluate(value => { (window as any).snapshot = value }, state(null))
      await tick(page)
      expect(await page.evaluate(() => (window as any).reads)).toBe(1)
      expect(await page.getByRole('button', { name: 'printSettings.save', exact: true }).nth(1).isDisabled()).toBe(true)
    } finally { await page.close() }
  })

  it('keeps an undiscovered USB selection independent from the saved endpoint while recovering authority', async () => {
    const usb = { ...state(), front: { kind: 'USB', queueName: 'Synthetic USB', portName: 'USB007' } }
    const page = await panel(usb)
    try {
      await page.locator('input').nth(0).fill('10.4.5.6')
      await page.evaluate(value => { (window as any).snapshot = { ...value, blockedCode: null } }, usb)
      await tick(page)
      expect(await page.getByText('Synthetic USB (USB007)', { exact: true }).count()).toBe(1)
      expect(await page.locator('select').nth(1).inputValue()).toBe('')
      expect(await page.locator('input').nth(0).inputValue()).toBe('10.4.5.6')
      expect(await page.getByRole('button', { name: 'printSettings.save', exact: true }).nth(1).isEnabled()).toBe(true)
    } finally { await page.close() }
  })

  it('preserves a discovered USB choice and the kitchen draft on authority recovery', async () => {
    const snapshot = { ...state(), front: { kind: 'USB', queueName: 'Synthetic front', portName: 'USB003' } }
    const page = await panel(snapshot)
    try {
      await page.evaluate(() => { (window as any).queueChoices = [
        { queueName: 'Synthetic front', portName: 'USB003', key: 'a'.repeat(64) },
        { queueName: 'Synthetic alternate', portName: 'USB007', key: 'b'.repeat(64) },
      ] })
      await page.getByRole('button', { name: 'printSettings.findQueues', exact: true }).click()
      await page.getByRole('combobox').nth(1).selectOption('b'.repeat(64))
      await page.locator('input').first().fill('10.99.0.7')
      await page.evaluate(value => { (window as any).snapshot = { ...value, blockedCode: null } }, snapshot)
      await tick(page)
      expect(await page.getByRole('combobox').nth(1).inputValue()).toBe('b'.repeat(64))
      expect(await page.locator('input').first().inputValue()).toBe('10.99.0.7')
      expect(await page.evaluate(() => (window as any).calls.filter((c: any) => c.action === 'queues').length)).toBe(1)
    } finally { await page.close() }
  })

  it('cancels recovery scheduling when the panel unmounts', async () => {
    const page = await panel()
    try {
      await page.evaluate(() => (window as any).unmountPanel())
      const count = await page.evaluate(() => (window as any).reads)
      await tick(page)
      expect(await page.evaluate(() => (window as any).reads)).toBe(count)
    } finally { await page.close() }
  })
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { canClearMenuDraft, menuDraftKey, readMenuDraft } from '../lib/dine-in/menu-print-draft'

test('unknown menu request keeps its exact identity and bytes after reload and is scoped to the table', () => {
  const uuid = '12345678-1234-4234-8234-123456789abc'
  const draft = { schemaVersion: 1, mealId: 'meal-a', body: { version: 2, billNo: 'bill-a', print: { schemaVersion: 3, requestId: `v3-reprint:kitchen:${uuid}`, orderNo: `menu.${uuid.replaceAll('-', '')}`, role: 'KITCHEN', confirmation: 'OPERATOR_CONFIRMED', rendererVersion: 'reprint-raw-v1', commandStream: { encoding: 'base64', byteLength: 1, sha256: 'a'.repeat(64), data: 'YQ==' } } } }
  const entries = new Map([[menuDraftKey('store-a', 'meal-a'), JSON.stringify(draft)]])
  const storage = { getItem: (key: string) => entries.get(key) ?? null }
  assert.deepEqual(readMenuDraft(storage, 'store-a', 'meal-a'), draft)
  assert.equal(readMenuDraft(storage, 'store-b', 'meal-a'), null)
  assert.equal(readMenuDraft(storage, 'store-a', 'meal-b'), null)
  entries.set(menuDraftKey('store-a', 'meal-a'), '{corrupt')
  assert.throws(() => readMenuDraft(storage, 'store-a', 'meal-a'))
})

test('a refused retry cannot erase an earlier request with an unknown outcome', () => {
  assert.equal(canClearMenuDraft(true, 'refused'), false)
  assert.equal(canClearMenuDraft(true, 'unknown'), false)
  assert.equal(canClearMenuDraft(true, 'accepted'), true)
  assert.equal(canClearMenuDraft(true, 'refused', 'MEAL_VERSION_CHANGED'), true)
  assert.equal(canClearMenuDraft(true, 'refused', 'POS_DEVICE_UNAUTHORIZED'), false)
  assert.equal(canClearMenuDraft(false, 'refused'), true)
})

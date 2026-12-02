/**
 * GET /api/store/settings
 * PATCH /api/store/settings
 *
 * 商户端轻量门店设置接口。本期暴露 name（门店名称）、businessType（店铺类型）、
 * currencyCode（门店货币）和 printKitchenTicket（浏览器厨房小票）。
 *
 * 鉴权：
 *   - GET:   登录即可（OWNER / STAFF）
 *   - PATCH: 必须 OWNER；不允许 STAFF 修改
 *
 * 范围：仅作用于 ctx.storeId 对应门店；隔离 tenantId。
 */
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getContext } from '@/lib/context'
import { isSupportedCurrencyCode, normalizeCurrencyCode } from '@/lib/currency'
import { cleanContactValue, isValidContactPhone, isValidContactTelegram, isValidContactWhatsApp } from '@/lib/store-contact'
import {
  STORE_CONTACT_SCHEMA_UPGRADE_MESSAGE,
  getStoreContactById,
  isStoreContactSchemaUpgradeRequiredError,
  updateStoreContactById,
} from '@/lib/store-contact-db'

const VALID_TYPES = ['FOOD', 'RETAIL', 'SERVICE', 'GENERAL'] as const
type BizType = typeof VALID_TYPES[number]
const STORE_NAME_MAX_LENGTH = 120

function normalizeStoreName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  if (!name || name.length > STORE_NAME_MAX_LENGTH) return null
  return name
}

export async function GET(req: NextRequest) {
  const ctx = await getContext(req)
  if (!ctx) return NextResponse.json({ error: 'MISSING_CONTEXT' }, { status: 401 })

  const store = await prisma.store.findFirst({
    where:  { id: ctx.storeId, tenantId: ctx.tenantId },
    select: {
      id: true,
      code: true,
      name: true,
      businessType: true,
      checkoutMode: true,
      currencyCode: true,
      printKitchenTicket: true,
      kitchenTicketCopies: true,
      kitchenSingleItemEnabled: true,
    },
  })
  if (!store) return NextResponse.json({ error: 'STORE_NOT_FOUND' }, { status: 404 })
  const contact = await getStoreContactById(store.id)

  return NextResponse.json({
    storeId:      store.id,
    storeCode:    store.code,
    storeName:    store.name,
    businessType: store.businessType,
    checkoutMode: store.checkoutMode,
    currencyCode: store.currencyCode,
    printKitchenTicket: store.printKitchenTicket,
    ...(store.businessType === 'FOOD' ? {
      kitchenTicketCopies: store.kitchenTicketCopies,
      kitchenSingleItemEnabled: store.kitchenSingleItemEnabled,
    } : {}),
    ...contact,
  })
}

export async function PATCH(req: NextRequest) {
  const ctx = await getContext(req)
  if (!ctx) return NextResponse.json({ error: 'MISSING_CONTEXT' }, { status: 401 })
  if (ctx.role !== 'OWNER') {
    return NextResponse.json({ error: 'FORBIDDEN', message: '只有老板可以修改店铺设置' }, { status: 403 })
  }

  let body: { expectedStoreCode?: unknown; name?: unknown; businessType?: string; currencyCode?: string; printKitchenTicket?: boolean; kitchenTicketCopies?: unknown; kitchenSingleItemEnabled?: unknown; contactPhone?: string; contactTelegram?: string; contactWhatsApp?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 }) }

  const data: { name?: string; businessType?: BizType; currencyCode?: string; printKitchenTicket?: boolean; kitchenTicketCopies?: number; kitchenSingleItemEnabled?: boolean } = {}
  const contactData: { contactPhone?: string | null; contactTelegram?: string | null; contactWhatsApp?: string | null } = {}
  if (body.name !== undefined) {
    const name = normalizeStoreName(body.name)
    if (!name) return NextResponse.json({ error: 'INVALID_STORE_NAME' }, { status: 400 })
    data.name = name
  }
  if (body.businessType !== undefined) {
    const bt = body.businessType.trim()
    if (!VALID_TYPES.includes(bt as BizType)) {
      return NextResponse.json({ error: 'INVALID_BUSINESS_TYPE' }, { status: 400 })
    }
    data.businessType = bt as BizType
  }
  if (body.currencyCode !== undefined) {
    if (!isSupportedCurrencyCode(body.currencyCode)) {
      return NextResponse.json({ error: 'INVALID_CURRENCY_CODE' }, { status: 400 })
    }
    data.currencyCode = normalizeCurrencyCode(body.currencyCode)
  }
  if (body.printKitchenTicket !== undefined) {
    if (typeof body.printKitchenTicket !== 'boolean') {
      return NextResponse.json({ error: 'INVALID_PRINT_KITCHEN_TICKET' }, { status: 400 })
    }
    data.printKitchenTicket = body.printKitchenTicket
  }
  if (body.kitchenTicketCopies !== undefined) {
    if (typeof body.kitchenTicketCopies !== 'number' || !Number.isInteger(body.kitchenTicketCopies) || body.kitchenTicketCopies < 1 || body.kitchenTicketCopies > 5) return NextResponse.json({ error: 'INVALID_KITCHEN_COPIES' }, { status: 400 })
    data.kitchenTicketCopies = body.kitchenTicketCopies
  }
  if (body.kitchenSingleItemEnabled !== undefined) {
    if (typeof body.kitchenSingleItemEnabled !== 'boolean') return NextResponse.json({ error: 'INVALID_KITCHEN_ITEM_SETTING' }, { status: 400 })
    data.kitchenSingleItemEnabled = body.kitchenSingleItemEnabled
  }
  if (body.contactPhone !== undefined) {
    const next = cleanContactValue(body.contactPhone)
    if (next === undefined || !isValidContactPhone(next)) {
      return NextResponse.json({ error: 'INVALID_CONTACT_FIELD', field: 'contactPhone' }, { status: 400 })
    }
    contactData.contactPhone = next
  }
  if (body.contactTelegram !== undefined) {
    const next = cleanContactValue(body.contactTelegram)
    if (next === undefined || !isValidContactTelegram(next)) {
      return NextResponse.json({ error: 'INVALID_CONTACT_FIELD', field: 'contactTelegram' }, { status: 400 })
    }
    contactData.contactTelegram = next
  }
  if (body.contactWhatsApp !== undefined) {
    const next = cleanContactValue(body.contactWhatsApp)
    if (next === undefined || !isValidContactWhatsApp(next)) {
      return NextResponse.json({ error: 'INVALID_CONTACT_FIELD', field: 'contactWhatsApp' }, { status: 400 })
    }
    contactData.contactWhatsApp = next
  }
  if (
    !data.name &&
    !data.businessType &&
    !data.currencyCode &&
    data.printKitchenTicket === undefined &&
    data.kitchenTicketCopies === undefined &&
    data.kitchenSingleItemEnabled === undefined &&
    contactData.contactPhone === undefined &&
    contactData.contactTelegram === undefined &&
    contactData.contactWhatsApp === undefined
  ) {
    return NextResponse.json({ error: 'NO_CHANGES' }, { status: 400 })
  }

  const store = await prisma.store.findFirst({
    where:  { id: ctx.storeId, tenantId: ctx.tenantId },
    select: { id: true, name: true, businessType: true, code: true, currencyCode: true, printKitchenTicket: true, kitchenTicketCopies: true, kitchenSingleItemEnabled: true },
  })
  if (!store) return NextResponse.json({ error: 'STORE_NOT_FOUND' }, { status: 404 })
  const kitchenChange = data.kitchenTicketCopies !== undefined || data.kitchenSingleItemEnabled !== undefined
  if (kitchenChange && (typeof body.expectedStoreCode !== 'string' || body.expectedStoreCode !== store.code)) return NextResponse.json({ error: 'STORE_CONTEXT_CHANGED' }, { status: 409 })
  if (kitchenChange && (store.businessType !== 'FOOD' || (data.businessType !== undefined && data.businessType !== 'FOOD'))) return NextResponse.json({ error: 'FOOD_STORE_REQUIRED' }, { status: 400 })

  const hasContactData = contactData.contactPhone !== undefined ||
    contactData.contactTelegram !== undefined ||
    contactData.contactWhatsApp !== undefined
  let contact
  try {
    contact = hasContactData
      ? await updateStoreContactById(store.id, contactData)
      : await getStoreContactById(store.id)
  } catch (error) {
    if (isStoreContactSchemaUpgradeRequiredError(error)) {
      return NextResponse.json({
        error: 'STORE_CONTACT_SCHEMA_UPGRADE_REQUIRED',
        message: STORE_CONTACT_SCHEMA_UPGRADE_MESSAGE,
      }, { status: 503 })
    }
    throw error
  }

  let updated = store
  if (Object.keys(data).length > 0) {
    if (kitchenChange) {
      const result = await prisma.store.updateMany({
        where: { id: store.id, tenantId: ctx.tenantId, code: store.code, businessType: 'FOOD' },
        data,
      })
      if (result.count !== 1) return NextResponse.json({ error: 'STORE_CONTEXT_CHANGED' }, { status: 409 })
      updated = await prisma.store.findUniqueOrThrow({
        where: { id: store.id },
        select: { id: true, name: true, businessType: true, code: true, currencyCode: true, printKitchenTicket: true, kitchenTicketCopies: true, kitchenSingleItemEnabled: true },
      })
    } else {
      updated = await prisma.store.update({
        where: { id: store.id },
        data,
        select: { id: true, name: true, businessType: true, code: true, currencyCode: true, printKitchenTicket: true, kitchenTicketCopies: true, kitchenSingleItemEnabled: true },
      })
    }
  }

  return NextResponse.json({
    ok: true,
    name: updated.name,
    businessType: updated.businessType,
    currencyCode: updated.currencyCode,
    printKitchenTicket: updated.printKitchenTicket,
    ...(updated.businessType === 'FOOD' ? {
      kitchenTicketCopies: updated.kitchenTicketCopies,
      kitchenSingleItemEnabled: updated.kitchenSingleItemEnabled,
    } : {}),
    ...contact,
  })
}

/**
 * GET /api/store/settings
 * PATCH /api/store/settings
 *
 * 商户端轻量门店设置接口。可修改 name（门店名称）、currencyCode（门店货币）、
 * printKitchenTicket（浏览器厨房小票）和公开联系方式。
 *
 * businessType（商户类别）是门店核心业务配置，只由运营后台管理：
 *   - GET 仍返回当前值，供产品内部做业务分流；
 *   - PATCH 不接受变更：提交不同的值返回 403 BUSINESS_TYPE_OPS_MANAGED；
 *     提交与当前相同的值会被忽略，不影响同一请求里的其他资料修改。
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
import { isBusinessType } from '@/lib/business-type'
import { isSupportedCurrencyCode, normalizeCurrencyCode } from '@/lib/currency'
import { cleanContactValue, isValidContactPhone, isValidContactTelegram, isValidContactWhatsApp } from '@/lib/store-contact'
import {
  STORE_CONTACT_SCHEMA_UPGRADE_MESSAGE,
  getStoreContactById,
  isStoreContactSchemaUpgradeRequiredError,
  updateStoreContactById,
} from '@/lib/store-contact-db'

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

  let body: { expectedStoreCode?: unknown; name?: unknown; businessType?: unknown; currencyCode?: string; printKitchenTicket?: boolean; kitchenTicketCopies?: unknown; kitchenSingleItemEnabled?: unknown; contactPhone?: string; contactTelegram?: string; contactWhatsApp?: string }
  try { body = await req.json() } catch { return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 }) }

  const data: { name?: string; currencyCode?: string; printKitchenTicket?: boolean; kitchenTicketCopies?: number; kitchenSingleItemEnabled?: boolean } = {}
  let requestedBusinessType: string | undefined
  const contactData: { contactPhone?: string | null; contactTelegram?: string | null; contactWhatsApp?: string | null } = {}
  if (body.name !== undefined) {
    const name = normalizeStoreName(body.name)
    if (!name) return NextResponse.json({ error: 'INVALID_STORE_NAME' }, { status: 400 })
    data.name = name
  }
  if (body.businessType !== undefined) {
    const bt = typeof body.businessType === 'string' ? body.businessType.trim() : ''
    if (!isBusinessType(bt)) {
      return NextResponse.json({ error: 'INVALID_BUSINESS_TYPE' }, { status: 400 })
    }
    requestedBusinessType = bt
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
    requestedBusinessType === undefined &&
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
  if (kitchenChange && store.businessType !== 'FOOD') return NextResponse.json({ error: 'FOOD_STORE_REQUIRED' }, { status: 400 })

  // 商户类别只由运营后台管理。必须在任何写入之前拒绝，避免部分保存。
  if (requestedBusinessType !== undefined && requestedBusinessType !== store.businessType) {
    return NextResponse.json({
      error: 'BUSINESS_TYPE_OPS_MANAGED',
      message: '店铺类别由运营统一管理，如需调整请联系运营',
    }, { status: 403 })
  }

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

/**
 * POST /api/dine-in/sessions/[id]/settle?storeCode=…
 * Body: { requestKey, paymentMethod: 'CASH'|'KHQR', expectedAmount, expectedVersion, manualPaymentConfirmed? }
 *
 * Records that the cashier has collected exactly `expectedAmount` for this bill.
 * Kitchen notices never hold a payment back; what the kitchen has not been told
 * comes back in `kitchenWarnings`.
 */
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { diningActor, diningScope, loadDiningStore, requireRecoveryGate } from '@/lib/dine-in/eligibility'
import { controlCheckout, diningPaymentOrigin, settleMeal } from '@/lib/dine-in/commands'
import { errorResponse, json, readBody, storeCodeFrom } from '@/lib/dine-in/http'
import { withPrintOrigin } from '@/lib/v3-print-origin-response'
import { DiningCommandError } from '@/lib/dine-in/types'
import { findKhqrConfig } from '@/lib/merchant-config'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let context: { tenantId: string; storeId: string; userId: string } | undefined
  try {
    const store = await loadDiningStore(storeCodeFrom(req))
    const authorization = await requireRecoveryGate(req, store)
    context = { ...diningScope(store), userId: authorization.operatorUserId }
    const input = await readBody(req)
    const { id } = await params
    if (input.mode !== undefined) {
      if (store.businessType !== 'FOOD') throw new DiningCommandError('DINE_IN_NEW_BUSINESS_UNAVAILABLE', 403)
      if (input.mode !== 'PREPARE' && input.mode !== 'METHOD' && input.mode !== 'OFFER' && input.mode !== 'RELEASE' && input.mode !== 'RECLAIM') {
        throw new DiningCommandError('CHECKOUT_ACTION_INVALID', 400)
      }
      return json(await controlCheckout(prisma, diningScope(store), diningActor(authorization), {
        mealId: id, mode: input.mode, requestKey: input.requestKey, handle: input.checkoutHandle,
        expectedVersion: input.expectedVersion, paymentMethod: input.paymentMethod, offer: input.offer,
        confirmedNoCollection: input.confirmedNoCollection, reviewedOriginalPayment: input.reviewedOriginalPayment, currencyCode: store.currencyCode,
      }))
    }
    const khqr = input.paymentMethod === 'KHQR' ? await findKhqrConfig(store.tenantId, store.id) : null
    const result = await settleMeal(prisma, diningScope(store), diningActor(authorization), {
      store: { currencyCode: store.currencyCode, businessType: store.businessType },
      mealId: id,
      requestKey: input.requestKey,
      paymentMethod: input.paymentMethod,
      expectedAmount: input.expectedAmount,
      expectedVersion: input.expectedVersion,
      manualPaymentConfirmed: input.manualPaymentConfirmed,
      checkoutHandle: input.checkoutHandle,
      verifiedReceivedAt: input.verifiedReceivedAt,
      khqrConfig: khqr ? { provider: khqr.provider ?? null, merchantConfigId: khqr.id, currencyCode: khqr.currency } : null,
    })
    const response = json(result)
    if (result.replayed || result.alreadySettled || !result.payment) return response
    return withPrintOrigin(response, req, diningScope(store), result.payment.receiptPrint?.printOrderNo,
      result.payment[diningPaymentOrigin], ['FRONT'])
  } catch (error) { return errorResponse(error, context) }
}

import type { Prisma } from '@prisma/client'
import { readPrintExecutionStart } from '@/lib/v3-print-execution-start'
import { confirmedReplacementCutoff } from '@/lib/v3-print-replacement-target'
import { hasLegacyDisposition } from '@/lib/v3-legacy-seven/clean-start'
import { CaseStop } from './legacy-front-grant'
import { runLegacyFinalization } from './legacy-front-disposition'
import { runOpsPrintModeAction, type OpsPrintControlDb } from './service'

type Scope = { tenantId: string; storeId: string }
type FinalAction = 'FINALIZE_V3_ACTIVE' | 'FINALIZE_V2_ACTIVE'
class RecoveryNotVerified extends Error {}

/** All stores use the ordinary service; only an actual historical case uses its sealed protocol. */
export async function runPrintModeFinalization(
  db: OpsPrintControlDb,
  scope: Scope,
  actor: { id: string; role: string },
  version: number,
  action: FinalAction,
) {
  const audit = (db as unknown as Prisma.TransactionClient).operationLog
  if (await hasLegacyDisposition(audit, scope)) {
    const result = await runLegacyFinalization(db as unknown as Pick<import('@prisma/client').PrismaClient, '$transaction'>,
      scope, actor, version, action)
    return { ...result, legacy: true }
  }
  // Keep the original real transaction, conflict readback and service delegates.
  const transaction = db.$transaction.bind(db) as unknown as <T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { isolationLevel?: Prisma.TransactionIsolationLevel; timeout?: number },
  ) => Promise<T>
  const guarded = {
    ...db,
    $transaction: <T>(operation: (tx: Prisma.TransactionClient) => Promise<T>,
      options?: { isolationLevel?: Prisma.TransactionIsolationLevel; timeout?: number }) =>
      transaction(async (tx) => {
        // A newly appearing partial legacy case must never fall through to ordinary recovery.
        if (await hasLegacyDisposition(tx.operationLog, scope)) throw new CaseStop('CASE_FINALIZE_BLOCKED')
        if (action === 'FINALIZE_V3_ACTIVE') {
          const start = await readPrintExecutionStart(tx, scope)
          if (start) {
            const plane = await tx.v3PrintControlPlane.findUnique({ where: { storeId: scope.storeId } })
            if (!plane || plane.tenantId !== scope.tenantId || !await confirmedReplacementCutoff(
              tx.operationLog, { ...scope, deviceId: start.deviceId }, plane.ownerEpoch,
            )) throw new RecoveryNotVerified()
          }
        }
        return operation(tx)
      }, options),
  } as OpsPrintControlDb
  try {
    const result = await runOpsPrintModeAction(guarded, {
      ...scope, operatorAdminId: actor.id, operatorRole: actor.role,
      expectedStateVersion: version, action,
    })
    return { ...result, legacy: false }
  } catch (error) {
    if (error instanceof RecoveryNotVerified) return { ok: false as const, code: 'HANDOFF_NOT_FINALIZED', legacy: false }
    throw error
  }
}

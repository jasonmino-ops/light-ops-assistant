/** Persist one exact menu-check request across page reloads; malformed state fails closed. */
export type MenuPrintDraft = { schemaVersion: 1; mealId: string; body: Record<string, unknown> }
export function menuDraftKey(storeCode: string, mealId: string) { return `dining-menu-intent:${storeCode}:${mealId}` }
/** A later refusal cannot resolve a request whose earlier outcome was unknown. */
export function canClearMenuDraft(previouslyUnknown: boolean, outcome: 'accepted' | 'refused' | 'unknown', code?: string) {
  // This response is produced only after the menu route locks the meal and
  // checks the exact print identity. A changed, monotonic meal version also
  // prevents an earlier delayed request for that snapshot from committing.
  return outcome === 'accepted' || (outcome === 'refused' && (!previouslyUnknown || code === 'MEAL_VERSION_CHANGED'))
}
export function readMenuDraft(storage: Pick<Storage, 'getItem'>, storeCode: string, mealId: string): MenuPrintDraft | null {
  const raw = storage.getItem(menuDraftKey(storeCode, mealId))
  if (!raw) return null
  const draft = JSON.parse(raw) as MenuPrintDraft
  const body = draft?.body
  const print = body?.print as Record<string, unknown> | undefined
  const command = print?.commandStream as Record<string, unknown> | undefined
  if (draft?.schemaVersion !== 1 || draft.mealId !== mealId || !body || !Number.isInteger(body.version) || typeof body.billNo !== 'string' ||
    !print || typeof print.requestId !== 'string' || !/^v3-reprint:kitchen:[0-9a-f-]{36}$/.test(print.requestId) ||
    print.orderNo !== `menu.${print.requestId.slice('v3-reprint:kitchen:'.length).replaceAll('-', '')}` ||
    print.schemaVersion !== 3 || print.role !== 'KITCHEN' || print.confirmation !== 'OPERATOR_CONFIRMED' || print.rendererVersion !== 'reprint-raw-v1' ||
    !command || command.encoding !== 'base64' || !Number.isInteger(command.byteLength) || Number(command.byteLength) < 1 || Number(command.byteLength) > 3 * 1024 * 1024 || typeof command.data !== 'string' || !command.data || typeof command.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(command.sha256)) throw new Error('MENU_DRAFT_INVALID')
  return draft
}

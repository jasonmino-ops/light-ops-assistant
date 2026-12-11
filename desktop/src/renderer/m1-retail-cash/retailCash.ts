type OfflineCashProduct = {
  id: string; name: string; mainBarcode: string; mainUnitPriceMinor: number;
  auxiliary: null | { barcode: string; unitPriceMinor: number };
}
type CashIntent = {
  attempt: string; items: { id: string; unit: 'MAIN' | 'AUX'; quantityHundredths: number }[];
  currency: 'USD' | 'KHR'; tender: number;
}
type OfflineCashBridge = {
  info(): Promise<{ rows: OfflineCashProduct[]; last?: string; exchangeRate: number; reconciliation: string | null }>;
  reconcile(): Promise<{ status: string }>;
  checkout(value: CashIntent): Promise<{ status: string; print?: string; reconciliation?: string | null; receipt?: { receiptNo: string } }>;
}
const terminal = (window as unknown as { eshopOfflineCash: OfflineCashBridge }).eshopOfflineCash
const search = document.querySelector<HTMLInputElement>('#product-search')!
const results = document.querySelector<HTMLUListElement>('#product-results')!
const reconcile = document.querySelector<HTMLButtonElement>('#reconcile')!
const barcode = document.querySelector<HTMLInputElement>('#barcode')!
const currency = document.querySelector<HTMLSelectElement>('#currency')!
const tender = document.querySelector<HTMLInputElement>('#tender')!
const basketView = document.querySelector<HTMLOListElement>('#items')!
const totalView = document.querySelector<HTMLElement>('#total')!
const resultView = document.querySelector<HTMLElement>('#result')!
const scanForm = document.querySelector<HTMLFormElement>('#scan-form')!
const checkoutForm = document.querySelector<HTMLFormElement>('#checkout-form')!

async function startRetailCash() {
  const { rows, last, exchangeRate, reconciliation: unresolved } = await terminal.info()
  let reconciliation = unresolved
  const cashierItem = new Map<string, { product: OfflineCashProduct; unit: 'MAIN' | 'AUX'; price: number }>()
  for (const product of rows) {
    cashierItem.set(product.mainBarcode, { product, unit: 'MAIN', price: product.mainUnitPriceMinor })
    if (product.auxiliary) cashierItem.set(product.auxiliary.barcode, { product, unit: 'AUX', price: product.auxiliary.unitPriceMinor })
  }
  const basket = new Map<string, { id: string; name: string; unit: 'MAIN' | 'AUX'; quantityHundredths: number; price: number }>()
  const pendingKey = 'm1-pending-cash-on-this-shell'
  let pending = localStorage.getItem(pendingKey)
  let busy = false
  const addButton = scanForm.querySelector('button')!
  const checkoutButton = checkoutForm.querySelector('button')!
  const canEdit = () => !busy && pending === null && reconciliation === null
  const parseTender = (): number | null => {
    const input = tender.value.trim()
    const khr = currency.value === 'KHR'
    if (!(khr ? /^\d+$/ : /^\d+(\.\d{1,2})?$/).test(input)) return null
    const [whole, fraction = ''] = input.split('.')
    const amount = khr ? Number(whole) : Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
    return Number.isSafeInteger(amount) ? amount : null
  }
  const refresh = () => {
    basketView.replaceChildren()
    let total = 0
    for (const [key, line] of basket) {
      total += Math.floor((line.price * line.quantityHundredths + 50) / 100)
      const item = document.createElement('li')
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.textContent = '移除'
      remove.disabled = !canEdit()
      remove.addEventListener('click', () => { basket.delete(key); refresh() })
      item.append(document.createTextNode(line.name + ' × ' + (line.quantityHundredths / 100) + ' '), remove)
      basketView.append(item)
    }
    const khr = currency.value === 'KHR'
    const due = khr ? Math.floor((total * exchangeRate + 50) / 100) : total
    const received = parseTender()
    const change = received !== null && received >= due ? received - due : null
    totalView.textContent = '应收 USD ' + (total / 100).toFixed(2) +
      (khr ? ' / KHR ' + due : '') + (change === null ? '' : ' · 找零 ' +
        (khr ? 'KHR ' + change : 'USD ' + (change / 100).toFixed(2)))
    addButton.disabled = !canEdit()
    search.disabled = !canEdit()
    results.querySelectorAll('button').forEach(button => { button.disabled = !canEdit() })
    checkoutButton.disabled = busy || reconciliation !== null || (!basket.size && pending === null)
    tender.disabled = !canEdit()
    currency.disabled = !canEdit()
    reconcile.hidden = reconciliation === null
    reconcile.disabled = busy
    checkoutButton.textContent = pending === null ? '确认已收现金' : '查证上一次收款'
  }
  if (reconciliation) resultView.textContent = '需要核对此笔现金 · ' + reconciliation
  else if (last) resultView.textContent = '最近已记录现金单 ' + last
  currency.addEventListener('change', refresh)
  tender.addEventListener('input', refresh)
  function addProduct(code: string) {
    if (!canEdit()) return
    const match = cashierItem.get(code)
    if (!match) { resultView.textContent = '目录中没有此条码。'; return }
    const current = basket.get(code)
    if (current) current.quantityHundredths += 100
    else basket.set(code, { id: match.product.id, name: match.product.name, unit: match.unit, quantityHundredths: 100, price: match.price })
    barcode.value = ''
    search.value = ''
    results.replaceChildren()
    resultView.textContent = ''
    refresh()
  }
  scanForm.addEventListener('submit', event => {
    event.preventDefault()
    addProduct(barcode.value.trim())
  })
  search.addEventListener('input', () => {
    results.replaceChildren()
    const query = search.value.trim().toLowerCase()
    if (!query) return
    for (const [code, { product, unit, price }] of cashierItem) {
      if (!product.name.toLowerCase().includes(query) && !code.toLowerCase().includes(query)) continue
      const entry = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = product.name + ' · ' + (unit === 'MAIN' ? '主单位' : '辅单位') + ' · $' + (price / 100).toFixed(2)
      button.addEventListener('click', () => addProduct(code))
      entry.append(button)
      results.append(entry)
      if (results.children.length === 12) break
    }
  })
  reconcile.addEventListener('click', async () => {
    if (!reconciliation || busy) return
    busy = true
    refresh()
    try {
      const outcome = await terminal.reconcile()
      if (outcome.status === 'RECONCILED_NO_SALE') {
        localStorage.removeItem(pendingKey)
        pending = null
        reconciliation = null
        basket.clear()
        tender.value = ''
        resultView.textContent = '已核对，此笔未入账。可以开始新单。'
      }
    } catch {
      resultView.textContent = '收款结果待核对。请勿再次收取这笔现金。'
    } finally { busy = false; refresh() }
  })
  checkoutForm.addEventListener('submit', async event => {
    event.preventDefault()
    if (busy || reconciliation) return
    const code = currency.value === 'KHR' ? 'KHR' : 'USD'
    const amount = parseTender()
    if (!pending) {
      if (amount === null) {
        resultView.textContent = '请检查实收金额。'
        return
      }
      const request: CashIntent = { attempt: crypto.randomUUID(), currency: code, tender: amount,
        items: [...basket.values()].map(({id, unit, quantityHundredths}) => ({id, unit, quantityHundredths})) }
      pending = JSON.stringify(request)
      localStorage.setItem(pendingKey, pending)
    }
    busy = true
    refresh()
    try {
      const receipt = await terminal.checkout(JSON.parse(pending))
      if (receipt.status === 'COMMITTED' || receipt.status === 'EXISTING') {
        const print = receipt.print === 'CROSSED' ? '小票已提交打印机' :
          receipt.print === 'CROSSING_UNKNOWN' ? '小票结果待核对' :
            receipt.print === 'FAILED_NOT_CROSSED' ? '小票未交给打印机' : '小票待处理'
        resultView.textContent = '现金已记录 · ' + print + ' · ' + receipt.receipt?.receiptNo
        localStorage.removeItem(pendingKey)
        pending = null
        tender.value = ''
        basket.clear()
        barcode.focus()
      } else if (receipt.status === 'REJECTED_BEFORE_COMMIT') {
        resultView.textContent = '此笔尚未入账，请检查商品、金额和授权。'
        localStorage.removeItem(pendingKey)
        pending = null
      } else {
        reconciliation = receipt.reconciliation ?? null
        resultView.textContent = '收款结果待核对。请勿再次收取这笔现金。'
      }
    } catch {
      resultView.textContent = '收款结果待核对。请勿再次收取这笔现金。'
    } finally { busy = false; refresh() }
  })
  // Reconciliation must be possible even if stale browser fields are blank.
  checkoutForm.noValidate = true
  refresh()
}

void startRetailCash().catch(() => {
  resultView.textContent = '离线收银尚不可用。'
  document.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input,button,select').forEach(control => { control.disabled = true })
})

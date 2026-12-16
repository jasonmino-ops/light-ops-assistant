'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Lang } from '@/app/components/LangProvider'
import { renderReceiptSample } from '@/app/components/DesktopReceipt'
import { prepareReceiptLogo } from '@/lib/receipt-logo'
import { receiptSample } from '@/lib/receipt-sample'
import {
  adjustmentLimit, loadReceiptProfile, receiptMargins, receiptRate, saveReceiptProfile, type ReceiptProfile, type ReceiptStore,
} from '@/lib/receipt-profile'

const copy = {
  zh: {
    title: '结账小票样式', on: '已启用', off: '默认', enable: '启用本机门店样式', note: '仅用于本机这家门店的新结账小票。关闭并保存可恢复默认并移除本机 Logo。',
    logo: '顶部 Logo', upload: '选择图片', change: '更换图片', remove: '移除', hint: 'PNG / JPG，最大 4 MB。自动转为黑白，建议使用白底或透明底的深色图案。',
    margin: '末行到切口', trim: '本机微调', tip: '用收银机实打后测量。若目标 50 mm、实测 55 mm，微调减 5 mm。', large: '放大合计金额', khr: '加印参考柬币', preview: '80 mm 预览', sample: '测试商品', test: '测试票 · 非交易',
    download: '下载试印样张', instructions: '浏览器打开后按 Ctrl+P，选择前台打印机、80 mm、100%。样张仅看版式，切口须用收银票校准。', save: '保存小票样式', cancel: '取消', previewFailed: '预览失败，请关闭后重新打开。',
    badImage: '图片无法使用，请检查格式、尺寸和对比度。', failed: '无法保存，请检查本机门店绑定和存储空间。', saved: '小票样式已保存',
  },
  en: {
    title: 'Checkout receipt style', on: 'Enabled', off: 'Default', enable: 'Customize receipts on this device', note: 'Applies to new checkout receipts for this store on this device. Turn off and save to reset and remove the local logo.',
    logo: 'Header logo', upload: 'Choose image', change: 'Replace', remove: 'Remove', hint: 'PNG / JPG up to 4 MB. Use dark artwork on white or transparent for black and white printing.',
    margin: 'Last line to cut', trim: 'Printer adjustment', tip: 'Measure a POS receipt. For a 50 mm target and a 55 mm gap, reduce the adjustment by 5 mm.', large: 'Enlarge total', khr: 'Show KHR reference', preview: '80 mm preview', sample: 'Sample item', test: 'TEST · NO SALE',
    download: 'Download test receipt', instructions: 'Open in a browser. Press Ctrl+P and select the front printer, 80 mm and 100%. Check layout here. Calibrate the cut on a POS receipt.', save: 'Save receipt style', cancel: 'Cancel', previewFailed: 'Preview failed. Close and reopen the editor.',
    badImage: 'Check the image format, dimensions and contrast.', failed: 'Could not save. Check the store binding and local storage.', saved: 'Receipt style saved',
  },
  km: {
    title: 'រចនាប័ទ្មបង្កាន់ដៃ', on: 'បានបើក', off: 'លំនាំដើម', enable: 'កំណត់រចនាប័ទ្មលើឧបករណ៍នេះ', note: 'សម្រាប់បង្កាន់ដៃថ្មីរបស់ហាងនេះលើឧបករណ៍នេះ។ បិទហើយរក្សាទុកដើម្បីត្រឡប់ទៅលំនាំដើម និងលុបឡូហ្គោ។',
    logo: 'ឡូហ្គោខាងលើ', upload: 'ជ្រើសរូបភាព', change: 'ប្តូររូបភាព', remove: 'លុប', hint: 'PNG / JPG មិនលើស 4 MB។ ប្រើរូបពណ៌ចាស់លើផ្ទៃស ឬថ្លាសម្រាប់បោះពុម្ពសខ្មៅ។',
    margin: 'ពីបន្ទាត់ចុងក្រោយដល់កន្លែងកាត់', trim: 'កែតម្រូវម៉ាស៊ីន', tip: 'វាស់លើបង្កាន់ដៃ POS។ បើចង់បាន 50 mm តែវាស់បាន 55 mm សូមបន្ថយ 5 mm។', large: 'ពង្រីកចំនួនសរុប', khr: 'បង្ហាញប្រាក់រៀលយោង', preview: 'មើលជាមុន 80 mm', sample: 'ទំនិញគំរូ', test: 'សាកល្បង · មិនមែនការលក់',
    download: 'ទាញយកគំរូបោះពុម្ព', instructions: 'បើកក្នុងកម្មវិធីរុករក។ ចុច Ctrl+P ជ្រើសម៉ាស៊ីនបោះពុម្ពខាងមុខ ក្រដាស 80 mm និង 100%។ កែចន្លោះកាត់តាមបង្កាន់ដៃ POS។', save: 'រក្សាទុករចនាប័ទ្ម', cancel: 'បោះបង់', previewFailed: 'មិនអាចមើលជាមុន។ សូមបិទហើយបើកឡើងវិញ។',
    badImage: 'សូមពិនិត្យប្រភេទ ទំហំ និងកម្រិតពណ៌រូបភាព។', failed: 'មិនអាចរក្សាទុក។ សូមពិនិត្យហាង និងទំហំផ្ទុក។', saved: 'បានរក្សាទុករចនាប័ទ្ម',
  },
}

const initial: ReceiptProfile = { gapMm: 50, adjustmentMm: 0, largeTotal: true, showKhr: true, logo: null }

type Props = { store: ReceiptStore & { currencyCode: string }; lang: Lang }

export function ReceiptSettings({ store, lang }: Props) {
  const text = copy[lang]
  const dialog = useRef<HTMLDialogElement>(null)
  const [editing, setEditing] = useState(false)
  const [active, setActive] = useState(() => !!loadReceiptProfile(store))
  const [saved, setSaved] = useState(false)
  return (
    <div className="receipt-settings">
      <style>{css}</style>
      <button type="button" className="receipt-entry" onClick={() => {
        setEditing(true)
        setSaved(false)
        dialog.current?.showModal()
      }}>{text.title}<span>{active ? text.on : text.off} ›</span></button>
      {saved && <small role="status">{text.saved}</small>}
      <dialog ref={dialog} aria-label={text.title} onClose={() => setEditing(false)}>
        {editing && <Editor store={store} lang={lang} close={() => dialog.current?.close()} saved={(enabled) => {
          setActive(enabled)
          setSaved(true)
          dialog.current?.close()
        }} />}
      </dialog>
    </div>
  )
}

function Editor({ store, lang, close, saved }: Props & { close: () => void; saved: (enabled: boolean) => void }) {
  const text = copy[lang]
  const [current] = useState(() => loadReceiptProfile(store))
  const [enabled, setEnabled] = useState(!!current)
  const [draft, setDraft] = useState(current ?? initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [rate] = useState(receiptRate)
  const [createdAt] = useState(() => new Date().toISOString())
  const picker = useRef<HTMLInputElement>(null)
  const html = useMemo(() => renderReceiptSample({
    storeName: store.storeName, orderNo: 'TEST-001', createdAt, cashierName: text.test,
    currencyCode: store.currencyCode, totalAmount: 24.5, paymentMethod: text.test,
    items: [{ name: text.sample, qty: 2, price: 12.25, lineAmount: 24.5 }],
  }, lang, enabled ? draft : null, rate), [store, text, lang, draft, enabled, rate, createdAt])
  const [preview, setPreview] = useState<{ html: string; sample: Awaited<ReturnType<typeof receiptSample>> | null }>()
  const ready = !busy && preview?.html === html
  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      void receiptSample(html).then(
        sample => { if (active) setPreview({ html, sample }) },
        () => { if (active) setPreview({ html, sample: null }) },
      )
    }, 100)
    return () => { active = false; clearTimeout(timer) }
  }, [html])

  async function selectLogo(file: File) {
    setBusy(true)
    setError('')
    try {
      const logo = await prepareReceiptLogo(file)
      setDraft(prev => ({ ...prev, logo }))
    } catch { setError(text.badImage) }
    finally { setBusy(false) }
  }

  function save() {
    try {
      saveReceiptProfile(store, enabled ? draft : null)
      saved(enabled)
    } catch { setError(text.failed) }
  }

  return (
    <>
      <header><h2>{text.title}</h2><span>{store.storeName} · {store.storeCode}</span></header>
      <section>
        <div>
          <label><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />{text.enable}</label>
          <p>{text.note}</p>
          <fieldset disabled={!enabled || busy}>
            <strong>{text.logo}</strong>
            <div>
              <input hidden ref={picker} type="file" accept="image/png,image/jpeg" onChange={event => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void selectLogo(file)
              }} />
              <button type="button" onClick={() => picker.current?.click()}>{draft.logo ? text.change : text.upload}</button>
              {draft.logo && <button type="button" onClick={() => { setDraft({ ...draft, logo: null }); setError('') }}>{text.remove}</button>}
            </div>
            <p>{text.hint}</p>
            <label>{text.margin}
              <select value={draft.gapMm} onChange={e => setDraft({ ...draft, gapMm: Number(e.target.value) })}>
                {receiptMargins.map(mm => <option key={mm} value={mm}>{mm ? mm + ' mm' : text.off}</option>)}
              </select>
            </label>
            {draft.gapMm > 0 && <>
              <label>{text.trim}
                <select value={draft.adjustmentMm} onChange={e => setDraft({ ...draft, adjustmentMm: Number(e.target.value) })}>
                  {Array.from({ length: adjustmentLimit * 2 + 1 }, (_, i) => i - adjustmentLimit)
                    .map(mm => <option key={mm} value={mm}>{mm > 0 ? '+' : ''}{mm} mm</option>)}
                </select>
              </label>
              <p>{text.tip}</p>
            </>}
            <label><input type="checkbox" checked={draft.largeTotal} onChange={e => setDraft({ ...draft, largeTotal: e.target.checked })} />{text.large}</label>
            {store.currencyCode === 'USD' && <label><input type="checkbox" checked={draft.showKhr} onChange={e => setDraft({ ...draft, showKhr: e.target.checked })} />{text.khr} · $1 ≈ {rate} KHR</label>}
          </fieldset>
          {error && <p role="alert">{error}</p>}
        </div>
        <aside>
          <strong>{text.preview}</strong>
          <div aria-busy={!ready}>
            {ready ? preview.sample
              ? <img alt={text.preview} src={preview.sample.png} />
              : <p role="alert">{text.previewFailed}</p> : '…'}
          </div>
          {ready && preview.sample && <a download="receipt-test.html" href={preview.sample.download}>{text.download}</a>}
          <p>{text.instructions}</p>
        </aside>
      </section>
      <footer><button type="button" onClick={close}>{text.cancel}</button>
        <button type="button" disabled={busy || (enabled && (!ready || !preview.sample))} onClick={save}>{text.save}</button>
      </footer>
    </>
  )
}

const css = `
  .receipt-settings { margin-top: 14px; font-size: 14px; }
  .receipt-settings button, .receipt-settings select { font: inherit; font-weight: 650; cursor: pointer; padding: 9px 12px; color: #1d4ed8; background: #eff6ff; border-radius: 9px; border: 0; }
  .receipt-settings .receipt-entry { display:flex; flex-wrap:wrap; justify-content:space-between; gap: 6px; width:100%; }
  .receipt-settings small { display:block; color:#166534; margin-top:8px; }
  .receipt-settings dialog { margin:auto; padding:0; width:min(810px,94vw); max-height:92dvh; color:#182234; background:white; border:0; border-radius:16px; }
  .receipt-settings dialog::backdrop { background:rgba(15,23,42,.55); }
  .receipt-settings header, .receipt-settings footer { display:flex; flex-wrap:wrap; gap:10px; align-items:center; padding:16px 20px; background:white; }
  .receipt-settings header { justify-content:space-between; border-bottom:1px solid #e6ebf2; overflow-wrap:anywhere; }
  .receipt-settings h2 { margin:0; font-size:20px; }
  .receipt-settings section { display:grid; grid-template-columns:minmax(0,1fr) 344px; padding:20px; gap:24px; }
  .receipt-settings fieldset { border:0; border-top:1px solid #e6ebf2; margin:16px 0 0; padding:16px 0 0; min-width:0; }
  .receipt-settings fieldset:disabled { opacity:.6; }
  .receipt-settings button:disabled, .receipt-settings select:disabled { cursor:default; }
  .receipt-settings fieldset div { display:flex; gap:8px; margin-top:10px; }
  .receipt-settings label { display:flex; gap:10px; align-items:center; font-weight:650; }
  .receipt-settings fieldset label { margin-top:12px; }
  .receipt-settings input { width:18px; height:18px; accent-color:#2563eb; }
  .receipt-settings select { margin-left:auto; }
  .receipt-settings p { margin:8px 0 0; color:#52627a; font-size:13px; line-height:1.55; }
  .receipt-settings [role=alert] { color:#b42318; }
  .receipt-settings aside { background:#f1f5f9; padding:12px; border-radius:12px; text-align:center; }
  .receipt-settings aside div { display:grid; place-items:center; height:clamp(260px,45dvh,480px); margin:10px auto; }
  .receipt-settings aside img { max-width:100%; max-height:clamp(260px,45dvh,480px); box-shadow:0 2px 8px #1822341c; }
  .receipt-settings a { color:#1d4ed8; font-weight:bold; }
  .receipt-settings footer { position:sticky; bottom:0; border-top:1px solid #e6ebf2; justify-content:flex-end; }
  .receipt-settings footer button:last-child { color:white; background:#2563eb; }
  @media (max-height:680px) {
    .receipt-settings section, .receipt-settings header, .receipt-settings footer { padding:10px 16px; }
    .receipt-settings fieldset { margin-top:10px; padding-top:10px; }
    .receipt-settings fieldset label { margin-top:8px; }
    .receipt-settings p { line-height:1.35; }
  }
  @media (max-width:720px) { .receipt-settings section { grid-template-columns: minmax(0,1fr); } }
`

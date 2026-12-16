import { QZ_RAW_PRINTABLE_WIDTH_PX, renderTicketHtmlToEscPosRaw } from './qzHtmlBitmapRenderer'
import { ESC_POS_BIT_IMAGE_BAND_HEIGHT, ESC_POS_BIT_IMAGE_MODE_24_DOUBLE_DENSITY } from './qzEscPosBitImage'

// Preview the actual monochrome command stream. No transport, second HTML
// template, printer selection, job identifier or sale is involved.
export async function receiptSample(html: string) {
  const stream = await renderTicketHtmlToEscPosRaw(html)
  const width = QZ_RAW_PRINTABLE_WIDTH_PX
  const band = ESC_POS_BIT_IMAGE_BAND_HEIGHT
  const stride = 5 + width * band / 8 + 1
  const trailer = [27, 50, 27, 100, 3, 29, 86, 0]
  const end = stream.length - trailer.length
  const bands = (end - 5) / stride
  const matches = (offset: number, expected: number[]) => expected.every((byte, i) => stream[offset + i] === byte)
  if (!Number.isInteger(bands) || bands < 1 || bands > 200 ||
      !matches(0, [27, 64, 27, 51, band]) || !matches(end, trailer)) throw new Error('INVALID_RECEIPT_SAMPLE')

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = bands * band
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('RECEIPT_PREVIEW_UNAVAILABLE')
  const pixels = ctx.createImageData(width, canvas.height)
  pixels.data.fill(255)
  for (let b = 0; b < bands; b++) {
    const offset = 5 + b * stride
    if (!matches(offset, [27, 42, ESC_POS_BIT_IMAGE_MODE_24_DOUBLE_DENSITY, width & 255, width >> 8]) ||
        stream[offset + stride - 1] !== 10) throw new Error('INVALID_RECEIPT_BAND')
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < band; y++) {
        if (stream[offset + 5 + x * band / 8 + (y >> 3)] & (128 >> (y & 7))) {
          const i = ((b * band + y) * width + x) * 4
          pixels.data.fill(0, i, i + 3)
        }
      }
    }
  }
  ctx.putImageData(pixels, 0, 0)
  const png = canvas.toDataURL('image/png')
  // A single script-free 80 mm page at 8 dots/mm. The system dialog and
  // driver control physical margins and cutting on this manual test only.
  // Allow sub-pixel page rounding without adding a second page.
  const paper = `<!doctype html><meta charset="utf-8"><title>TEST · NO SALE</title>
<style>@page{size:80mm ${canvas.height / 8 + 0.2}mm;margin:0}body{width:80mm;margin:0}img{display:block;width:72mm;margin:auto}</style>
<img alt="TEST · NO SALE" src="${png}">`
  return { png, download: 'data:text/html;charset=utf-8,' + encodeURIComponent(paper) }
}

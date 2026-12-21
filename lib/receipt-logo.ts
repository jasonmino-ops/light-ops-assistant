// Store only one bit per dot, left to right, MSB first. Never persist an
// uploaded file, arbitrary image URL or markup in the receipt profile.
export type ReceiptLogo = { width: number; height: number; bits: string }

const MAX_WIDTH = 420
const MAX_HEIGHT = 160
const BORDER = 2

function checkSize(width: number, height: number) {
  if (!width || !height || width > 4096 || height > 4096 || width * height > 8_000_000) {
    throw new Error('RECEIPT_LOGO_SIZE')
  }
}

// Bound decoded memory before asking the browser to allocate the bitmap.
// The browser remains responsible for decoding and EXIF orientation.
function checkHeader(type: string, data: DataView) {
  if (type === 'image/png' && data.byteLength >= 33 &&
      data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a &&
      data.getUint32(8) === 13 && data.getUint32(12) === 0x49484452) {
    return checkSize(data.getUint32(16), data.getUint32(20))
  }
  if (type === 'image/jpeg' && data.byteLength >= 4 && data.getUint16(0) === 0xffd8) {
    let offset = 2
    while (offset < data.byteLength && data.getUint8(offset) === 0xff) {
      while (offset < data.byteLength && data.getUint8(offset) === 0xff) offset++
      if (offset + 3 > data.byteLength) break
      const marker = data.getUint8(offset++)
      const length = data.getUint16(offset)
      if (length < 2 || offset + length > data.byteLength) break
      if (marker >= 0xc0 && marker <= 0xc2 && length >= 8) {
        return checkSize(data.getUint16(offset + 5), data.getUint16(offset + 3))
      }
      if (marker !== 0xdb && marker !== 0xc4 && marker !== 0xfe && (marker < 0xe0 || marker > 0xef)) break
      offset += length
    }
  }
  throw new Error('RECEIPT_LOGO_FORMAT')
}

function paper(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('RECEIPT_LOGO_CANVAS')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  return ctx
}

function luminance(rgb: Uint8ClampedArray, i: number) {
  return rgb[i] * 0.299 + rgb[i + 1] * 0.587 + rgb[i + 2] * 0.114
}

export async function prepareReceiptLogo(file: File): Promise<ReceiptLogo> {
  if (!file.size || file.size > 4 * 1024 * 1024) throw new Error('RECEIPT_LOGO_SIZE')
  checkHeader(file.type, new DataView(await file.arrayBuffer()))
  const image = await createImageBitmap(file)
  try {
    const { width: w, height: h } = image
    checkSize(w, h)
    const source = paper(w, h)
    source.drawImage(image, 0, 0)
    const rgba = source.getImageData(0, 0, w, h).data
    let left = w, right = -1, top = h, bottom = -1
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (luminance(rgba, (y * w + x) * 4) >= 240) continue
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = y
      }
    }
    if (right < left) throw new Error('RECEIPT_LOGO_BLANK')
    const sw = right - left + 1, sh = bottom - top + 1
    const scale = Math.min((MAX_WIDTH - 2 * BORDER) / sw, (MAX_HEIGHT - 2 * BORDER) / sh)
    const dw = Math.round(sw * scale), dh = Math.round(sh * scale)
    if (!dw || !dh) throw new Error('RECEIPT_LOGO_SIZE')
    const width = dw + 2 * BORDER, height = dh + 2 * BORDER
    const target = paper(width, height)
    target.imageSmoothingQuality = 'high'
    target.drawImage(source.canvas, left, top, sw, sh, BORDER, BORDER, dw, dh)
    const dots = target.getImageData(0, 0, width, height).data
    const packed = new Uint8Array(Math.ceil(width * height / 8))
    let ink = 0
    for (let i = 0; i < width * height; i++) {
      // Threshold after resampling so fine negative strokes remain legible.
      if (luminance(dots, i * 4) >= 150) continue
      packed[i >> 3] |= 0x80 >> (i & 7)
      ink++
    }
    if (!ink || ink === dw * dh) throw new Error('RECEIPT_LOGO_BLANK')
    return { width, height, bits: btoa(String.fromCharCode(...packed)) }
  } finally {
    image.close()
  }
}

export function receiptLogoUrl(value: unknown): string | null {
  try {
    if (!value || typeof value !== 'object') return null
    const { width, height, bits } = value as ReceiptLogo
    if (!Number.isInteger(width) || width <= 2 * BORDER || width > MAX_WIDTH ||
        !Number.isInteger(height) || height <= 2 * BORDER || height > MAX_HEIGHT ||
        typeof bits !== 'string') return null
    const size = Math.ceil(width * height / 8)
    if (bits.length !== 4 * Math.ceil(size / 3)) return null
    const packed = atob(bits)
    if (packed.length !== size || btoa(packed) !== bits) return null
    const ctx = paper(width, height)
    const pixels = ctx.getImageData(0, 0, width, height)
    let ink = 0
    for (let i = 0; i < packed.length * 8; i++) {
      if (!(packed.charCodeAt(i >> 3) & (0x80 >> (i & 7)))) continue
      const x = i % width, y = Math.floor(i / width)
      if (x < BORDER || x >= width - BORDER || y < BORDER || y >= height - BORDER) return null
      pixels.data.fill(0, i * 4, i * 4 + 3)
      ink++
    }
    if (!ink || ink === (width - 2 * BORDER) * (height - 2 * BORDER)) return null
    ctx.putImageData(pixels, 0, 0)
    const url = ctx.canvas.toDataURL('image/png')
    return url.startsWith('data:image/png;base64,') ? url : null
  } catch {
    return null
  }
}

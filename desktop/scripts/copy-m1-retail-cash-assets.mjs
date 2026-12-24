import { createPublicKey } from 'node:crypto'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const destination = new URL('../dist/renderer/m1-retail-cash/', import.meta.url)
await mkdir(destination, { recursive: true })
for (const file of ['index.html', 'retailCash.css']) {
  await copyFile(fileURLToPath(new URL('../src/renderer/m1-retail-cash/' + file, import.meta.url)),
    fileURLToPath(new URL(file, destination)))
}

if (process.env.ESHOP_M1_RETAIL_CASH_DESKTOP_ENABLE === '1') {
  const issuerKeyId = process.env.ESHOP_M1_RETAIL_CASH_ISSUER_KEY_ID?.trim()
  const origin = new URL(process.env.ESHOP_M1_RETAIL_CASH_DESKTOP_ORIGIN)
  const key = createPublicKey(process.env.ESHOP_M1_RETAIL_CASH_PUBLIC_KEY)
  if (!issuerKeyId || !/^[A-Za-z0-9_-]{1,64}$/.test(issuerKeyId) ||
    origin.protocol !== 'https:' || (origin.href !== origin.origin + '/') ||
    origin.username || origin.password || key.asymmetricKeyType !== 'ed25519') {
    throw new Error('Invalid isolated M1 package policy')
  }
  await writeFile(new URL('../dist/main/local-engine/m1-cash-policy.json', import.meta.url), JSON.stringify({
    origin: origin.origin, issuerKeyId, publicKey: key.export({ type: 'spki', format: 'pem' }).toString(),
  }))
}

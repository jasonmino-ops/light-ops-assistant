const format = /^m1-retail-front:([a-f0-9-]{36}):(m1-[a-f0-9-]{36})$/

export function retailFrontReportKey(permitId: string, orderNo: string) {
  const key = 'm1-retail-front:' + permitId + ':' + orderNo
  if (!format.test(key)) throw new Error('M1_FRONT_REPORT_IDENTITY_INVALID')
  return key
}

export function readRetailFrontReportKey(key: string) {
  const match = format.exec(key)
  return match ? { permitId: match[1], orderNo: match[2] } : null
}

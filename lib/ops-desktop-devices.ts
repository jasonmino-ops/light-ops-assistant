/**
 * ES-RELEASE-MANAGEMENT-01 P2 ③ — shared read-only types for GET /api/ops/desktop-devices
 * and the /ops/device-center page. Types only; no runtime code, no database access.
 */

export type OpsDesktopDeviceRow = {
  deviceId: string
  status: string
  storeCode: string
  storeName: string
  tenantName: string
  desktopVersion: string | null
  providerVersion: string | null
  addonVersion: string | null
  versionReportedAt: string | null
  lastSeenAt: string | null
  activatedAt: string
  revokedAt: string | null
}

export type OpsDesktopDevicesResponse = {
  generatedAt: string
  truncated: boolean
  devices: OpsDesktopDeviceRow[]
}

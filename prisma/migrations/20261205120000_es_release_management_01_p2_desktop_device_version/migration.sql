-- ES-RELEASE-MANAGEMENT-01 P2 ①: terminal-reported running versions on DesktopDevice.
-- All columns are nullable (null = UNKNOWN); no backfill, no index, no constraint.
-- Rollback: ALTER TABLE "DesktopDevice" DROP COLUMN "desktopVersion", DROP COLUMN "providerVersion", DROP COLUMN "addonVersion", DROP COLUMN "versionReportedAt";

-- AlterTable
ALTER TABLE "DesktopDevice" ADD COLUMN     "addonVersion" VARCHAR(64),
ADD COLUMN     "desktopVersion" VARCHAR(64),
ADD COLUMN     "providerVersion" VARCHAR(64),
ADD COLUMN     "versionReportedAt" TIMESTAMP(3);

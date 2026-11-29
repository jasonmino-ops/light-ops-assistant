-- Add dashboard token fields to Creator
ALTER TABLE "Creator"
  ADD COLUMN IF NOT EXISTS "dashboardToken"          TEXT,
  ADD COLUMN IF NOT EXISTS "dashboardTokenCreatedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "dashboardTokenRevokedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "Creator_dashboardToken_key"
  ON "Creator"("dashboardToken");

-- Add campaign attribution fields to CustomerOrder
ALTER TABLE "CustomerOrder"
  ADD COLUMN IF NOT EXISTS "sourcePlatform" TEXT,
  ADD COLUMN IF NOT EXISTS "campaignCode"   TEXT,
  ADD COLUMN IF NOT EXISTS "campaignLinkId" TEXT,
  ADD COLUMN IF NOT EXISTS "campaignIntent" TEXT;

CREATE INDEX IF NOT EXISTS "CustomerOrder_campaignLinkId_idx"
  ON "CustomerOrder" ("campaignLinkId");

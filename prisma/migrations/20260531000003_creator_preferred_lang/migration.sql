-- Add preferredLang to Creator
ALTER TABLE "Creator"
  ADD COLUMN IF NOT EXISTS "preferredLang" TEXT;

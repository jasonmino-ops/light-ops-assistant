-- ES-DINE-IN-FLOORPLAN-01: additive only. One visual floor plan per store.
-- No existing table, column, index or row is changed. Rollback: DROP TABLE "DiningFloorLayout".
-- Browser database roles receive no capability on the new table (same hardening as ES-TABLET-ORDER-01).

-- CreateTable
CREATE TABLE "DiningFloorLayout" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "layout" JSONB NOT NULL,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiningFloorLayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DiningFloorLayout_storeId_tenantId_key" ON "DiningFloorLayout"("storeId", "tenantId");

-- AddForeignKey
ALTER TABLE "DiningFloorLayout" ADD CONSTRAINT "DiningFloorLayout_storeId_tenantId_fkey" FOREIGN KEY ("storeId", "tenantId") REFERENCES "Store"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Browser database roles receive no new capability.
REVOKE ALL ON public."DiningFloorLayout" FROM PUBLIC;
ALTER TABLE public."DiningFloorLayout" ENABLE ROW LEVEL SECURITY;
DO $acl$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON public."DiningFloorLayout" FROM %I',r);
    END IF;
  END LOOP;
END $acl$;

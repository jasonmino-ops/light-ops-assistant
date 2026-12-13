-- ES-DINE-IN-FLOORPLAN-01: additive only. One visual floor plan per store.
-- No existing table, column, index or row is changed. Rollback: DROP TABLE "DiningFloorLayout".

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


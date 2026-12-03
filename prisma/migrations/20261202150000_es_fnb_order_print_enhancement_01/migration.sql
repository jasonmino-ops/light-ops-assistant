ALTER TABLE "SaleRecord" ADD COLUMN "diningDisplayName" TEXT, ADD COLUMN "diningPreparationNote" TEXT;
ALTER TABLE "Store" ADD COLUMN "kitchenTicketCopies" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "kitchenSingleItemEnabled" BOOLEAN NOT NULL DEFAULT false, ADD CONSTRAINT "Store_kitchenTicketCopies_check" CHECK ("kitchenTicketCopies" BETWEEN 1 AND 5);
ALTER TABLE "DiningBatch" ADD COLUMN "kitchenTicketCopies" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "kitchenSingleItemEnabled" BOOLEAN NOT NULL DEFAULT false, ADD CONSTRAINT "DiningBatch_kitchenTicketCopies_check" CHECK ("kitchenTicketCopies" BETWEEN 1 AND 5);
ALTER TABLE "DiningBatch" ADD COLUMN "noticePlanIncomplete" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "noticePlanOmitted" JSONB;

BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL statement_timeout = '15s';

ALTER TABLE public."DiningMeal" ADD COLUMN "settlementControl" jsonb;
ALTER TABLE public."SaleRecord" ADD COLUMN "diningLineOrigin" jsonb;
ALTER TABLE public."PosSession" ADD COLUMN "diningProjection" jsonb;

CREATE UNIQUE INDEX "DiningVoidLine_voidBatchId_saleRecordId_key"
  ON public."DiningVoidLine" ("voidBatchId", "saleRecordId");
CREATE INDEX "DiningVoidLine_saleRecordId_idx" ON public."DiningVoidLine" ("saleRecordId");
DROP INDEX public."DiningVoidLine_saleRecordId_key";

-- Older deployments can still read existing rows. A writer that does not understand
-- a changed bill must roll back before any payment or kitchen side effect escapes.
CREATE FUNCTION public.eshop_dining_settlement_fence() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  protected_write boolean;
BEGIN
  IF current_setting('eshop.dining_settlement_version', true) = '1' THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'DiningMeal' THEN
    protected_write := OLD."settlementControl" IS NOT NULL OR NEW."settlementControl" IS NOT NULL;
  ELSIF TG_TABLE_NAME = 'DiningBatch' THEN
    SELECT m."settlementControl" IS NOT NULL INTO protected_write
    FROM public."DiningMeal" m
    WHERE m.id = NEW."mealId" AND m."tenantId" = NEW."tenantId" AND m."storeId" = NEW."storeId";
  ELSIF TG_TABLE_NAME = 'SaleRecord' THEN
    SELECT coalesce(s."diningLineOrigin"->>'discounted', 'false') = 'true' INTO protected_write
    FROM public."SaleRecord" s
    WHERE s.id = NEW."originalSaleRecordId" AND s."tenantId" = NEW."tenantId";
  ELSIF TG_TABLE_NAME = 'PosSession' THEN
    -- Only the display projection expires. There is no write to the bill here.
    protected_write := OLD."diningProjection" IS NOT NULL
      AND OLD.status IN ('DRAFT', 'AWAITING_PAYMENT')
      AND OLD."updatedAt" + interval '10 minutes' > timezone('UTC', clock_timestamp());
  END IF;

  IF protected_write THEN
    RAISE EXCEPTION 'DINING_SETTLEMENT_REQUIRES_COMPATIBLE_WRITER' USING ERRCODE = '55000';
  END IF;
  IF TG_TABLE_NAME = 'PosSession' THEN
    NEW."diningProjection" := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER eshop_dining_settlement_meal_fence BEFORE UPDATE ON public."DiningMeal"
FOR EACH ROW EXECUTE FUNCTION public.eshop_dining_settlement_fence();
CREATE TRIGGER eshop_dining_settlement_batch_fence BEFORE INSERT OR UPDATE ON public."DiningBatch"
FOR EACH ROW EXECUTE FUNCTION public.eshop_dining_settlement_fence();
CREATE TRIGGER eshop_dining_settlement_refund_fence BEFORE INSERT ON public."SaleRecord"
FOR EACH ROW WHEN (NEW."saleType" = 'REFUND') EXECUTE FUNCTION public.eshop_dining_settlement_fence();
CREATE TRIGGER eshop_dining_settlement_display_fence BEFORE UPDATE ON public."PosSession"
FOR EACH ROW WHEN (OLD."diningProjection" IS NOT NULL) EXECUTE FUNCTION public.eshop_dining_settlement_fence();

COMMIT;

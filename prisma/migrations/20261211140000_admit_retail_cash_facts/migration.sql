BEGIN;

-- Isolated M1 draft. The trusted server, after verifying the historical grant
-- and canonical fact, inserts the immutable receipt in the checkout transaction.
CREATE TABLE public."RetailCashAdmission" (
  id text PRIMARY KEY,
  "tenantId" text NOT NULL,
  "storeId" text NOT NULL,
  "deviceId" text NOT NULL,
  "transactionId" text NOT NULL,
  "contentHash" text NOT NULL CHECK ("contentHash" ~ '^[a-f0-9]{64}$'),
  "canonicalFact" text NOT NULL CHECK (octet_length("canonicalFact") BETWEEN 2 AND 1048576),
  "operatorId" text NOT NULL,
  "grantId" text NOT NULL,
  "shiftId" text NOT NULL,
  "orderNo" text,
  "occurredAt" timestamptz(3) NOT NULL,
  "receivedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "admittedAt" timestamptz(3),
  "inventoryEpoch" timestamptz(3),
  "currencyCode" text NOT NULL CHECK ("currencyCode" ~ '^[A-Z]{3}$'),
  "saleRecordIds" text[] NOT NULL,
  disposition text NOT NULL CHECK (disposition IN ('ACCEPTED', 'ACCEPTED_WITH_EXCEPTION', 'QUARANTINED')),
  reason text,
  CONSTRAINT "RetailCashAdmission_orderNo_key" UNIQUE ("orderNo"),
  CONSTRAINT "RetailCashAdmission_fact_key" UNIQUE ("tenantId", "storeId", "deviceId", "transactionId"),
  CONSTRAINT "RetailCashAdmission_storeId_tenantId_fkey" FOREIGN KEY ("storeId", "tenantId")
    REFERENCES public."Store" ("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RetailCashAdmission_state_check" CHECK (
    (disposition = 'ACCEPTED' AND reason IS NULL AND "admittedAt" >= "receivedAt" AND "admittedAt" IS NOT NULL AND "orderNo" IS NOT NULL AND cardinality("saleRecordIds") > 0) OR
    (disposition = 'ACCEPTED_WITH_EXCEPTION' AND reason IS NOT NULL AND "admittedAt" >= "receivedAt" AND "admittedAt" IS NOT NULL AND "orderNo" IS NOT NULL AND cardinality("saleRecordIds") > 0) OR
    (disposition = 'QUARANTINED' AND reason IS NOT NULL AND "orderNo" IS NULL AND
      "admittedAt" IS NULL AND "inventoryEpoch" IS NULL AND cardinality("saleRecordIds") = 0)
  )
);
CREATE INDEX "RetailCashAdmission_storeId_tenantId_idx" ON public."RetailCashAdmission" ("storeId", "tenantId");
ALTER TABLE public."RetailCashAdmission" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."RetailCashAdmission" FROM PUBLIC, anon, authenticated, service_role,
  eshop_app_runtime, eshop_native_inventory_access;
GRANT SELECT, INSERT ON TABLE public."RetailCashAdmission" TO eshop_app_runtime;
CREATE POLICY retail_cash_admission_select ON public."RetailCashAdmission" FOR SELECT TO eshop_app_runtime USING (true);
CREATE POLICY retail_cash_admission_insert ON public."RetailCashAdmission" FOR INSERT TO eshop_app_runtime WITH CHECK (true);

CREATE OR REPLACE FUNCTION native_inventory.capture_sales_admission() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  inventory_store text := NEW."storeId";
  source_kind text := TG_ARGV[0];
  epoch timestamptz;
  retail public."RetailCashAdmission"%ROWTYPE;
BEGIN
  IF source_kind = 'POS' THEN
    IF NEW."source" = 'CASHIER_RETAIL_CASH_M1' AND NEW."saleType" = 'SALE' THEN
      SELECT a.* INTO retail FROM public."RetailCashAdmission" a
      WHERE a."tenantId" = NEW."tenantId" AND a."storeId" = NEW."storeId"
        AND a."deviceId" = NEW."offlineDeviceId" AND a."transactionId" = NEW."offlineOrderId"
        AND a."orderNo" = NEW."orderNo" AND a."operatorId" = NEW."operatorUserId"
        AND NEW.id = ANY(a."saleRecordIds")
        AND a."occurredAt" = NEW."offlineCreatedAtClientTimestamp" AT TIME ZONE 'UTC'
        AND a.disposition IN ('ACCEPTED', 'ACCEPTED_WITH_EXCEPTION');
      IF NOT FOUND THEN
        RAISE EXCEPTION 'M1_CASH_SALE_WITHOUT_MATCHING_ADMISSION' USING ERRCODE = '23514';
      END IF;
      -- The signed grant selected the candidate epoch at issuance. Revalidate
      -- equality under the same row lock as the existing journal gate.
      SELECT n."salesEnabledAt" INTO epoch
      FROM public."NativeInventoryStore" n
      WHERE n."tenantId" = retail."tenantId" AND n."storeId" = retail."storeId"
        AND n."salesEnabledAt" = retail."inventoryEpoch" AND n."enabledAt" IS NOT NULL
        AND retail."occurredAt" >= n."salesEnabledAt" AND retail."occurredAt" <= retail."receivedAt"
        AND retail."currencyCode" = n."currencyCode"
      FOR UPDATE;
      IF epoch IS NOT NULL AND EXISTS (
        SELECT 1 FROM public."PaymentIntent" p
        JOIN native_inventory.order_currency c ON c.tenant_id = p."tenantId"
          AND c.store_id = p."storeId" AND c.source_kind = 'POS_PAYMENT' AND c.source_id = p.id
          AND c.currency_code = retail."currencyCode"
        WHERE p."tenantId" = retail."tenantId" AND p."storeId" = retail."storeId"
          AND p."orderNo" = NEW."orderNo" AND p.status = 'PAID' AND p."paymentMethod" = 'CASH'
      ) THEN
        INSERT INTO native_inventory.sales_admission (tenant_id, store_id, source_kind, source_id, epoch)
          VALUES (NEW."tenantId", NEW."storeId", 'POS', NEW.id, epoch);
      END IF;
      RETURN NEW;
    END IF;
  END IF;
  IF source_kind = 'POS' THEN
    -- An offline upload cannot establish that the sale occurred in this epoch.
    IF NEW."offlineOrderId" IS NOT NULL OR NEW."source" = 'CASHIER_OFFLINE' THEN
      RETURN NEW;
    END IF;
    IF NEW."saleType" = 'REFUND' THEN
      source_kind := 'REFUND';
      SELECT "storeId" INTO inventory_store FROM public."SaleRecord" s
        WHERE s.id = NEW."originalSaleRecordId" AND s."tenantId" = NEW."tenantId";
    END IF;
  END IF;
  IF inventory_store IS NULL THEN
    RETURN NEW;
  END IF;
  epoch := native_inventory.pin_sales_epoch(NEW."tenantId", inventory_store);
  IF epoch IS NOT NULL THEN
    INSERT INTO native_inventory.sales_admission (tenant_id, store_id, source_kind, source_id, epoch)
      VALUES (NEW."tenantId", inventory_store, source_kind, NEW.id, epoch);
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION native_inventory.capture_order_currency() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  context jsonb := nullif(current_setting('eshop.inventory_order_currency', true), '')::jsonb;
  kind text := TG_ARGV[0];
  source_id text;
  inventory_store_id text := NEW."storeId";
  currency text;
  retail public."RetailCashAdmission"%ROWTYPE;
BEGIN
  IF kind = 'POS' THEN
    IF NEW."source" = 'CASHIER_RETAIL_CASH_M1' AND NEW."saleType" = 'SALE' THEN
      SELECT a.* INTO retail FROM public."RetailCashAdmission" a
      WHERE a."tenantId" = NEW."tenantId" AND a."storeId" = NEW."storeId"
        AND a."deviceId" = NEW."offlineDeviceId" AND a."transactionId" = NEW."offlineOrderId"
        AND a."orderNo" = NEW."orderNo" AND a."operatorId" = NEW."operatorUserId"
        AND NEW.id = ANY(a."saleRecordIds")
        AND a."occurredAt" = NEW."offlineCreatedAtClientTimestamp" AT TIME ZONE 'UTC'
        AND a.disposition IN ('ACCEPTED', 'ACCEPTED_WITH_EXCEPTION');
      IF NOT FOUND THEN
        RAISE EXCEPTION 'M1_CASH_SALE_WITHOUT_MATCHING_ADMISSION' USING ERRCODE = '23514';
      END IF;
      INSERT INTO native_inventory.order_currency (tenant_id, store_id, source_kind, source_id, currency_code)
      VALUES (NEW."tenantId", NEW."storeId", 'POS', NEW.id, retail."currencyCode");
      RETURN NEW;
    END IF;
  END IF;
  IF context IS NULL OR context->>'tenantId' IS DISTINCT FROM NEW."tenantId"
      OR context->>'storeId' IS DISTINCT FROM NEW."storeId" THEN
    RETURN NEW;
  END IF;
  IF kind = 'PAYMENT' THEN
    IF context->>'kind' = 'H5_PAYMENT' AND NEW."transactionActorType" = 'H5_CUSTOMER_ORDER' THEN
      kind := 'H5_PAYMENT';
      source_id := NEW."transactionActorId";
      currency := context->>'currencyCode';
    ELSIF context->>'kind' IN ('POS', 'POS_PAYMENT') THEN
      kind := 'POS_PAYMENT';
      source_id := NEW.id;
      currency := CASE WHEN context->>'kind' = 'POS'
        THEN context->>'paymentCurrencyCode' ELSE context->>'currencyCode' END;
    END IF;
  ELSIF kind = context->>'kind' THEN
    IF kind = 'POS' THEN
      IF NEW."source" = 'CASHIER_OFFLINE' OR NEW."offlineOrderId" IS NOT NULL THEN
        RETURN NEW;
      END IF;
      IF NEW."saleType" = 'REFUND' THEN
        SELECT "storeId" INTO inventory_store_id FROM public."SaleRecord"
        WHERE id = NEW."originalSaleRecordId" AND "tenantId" = NEW."tenantId";
      END IF;
    END IF;
    source_id := NEW.id;
    currency := context->>'currencyCode';
  END IF;
  IF source_id IS NULL OR currency IS NULL OR currency !~ '^[A-Z]{3}$' OR NOT EXISTS (
    SELECT 1 FROM public."NativeInventoryStore" n
    WHERE n."tenantId" = NEW."tenantId" AND n."storeId" = inventory_store_id AND n."enabledAt" IS NOT NULL
  ) THEN
    RETURN NEW;
  END IF;
  INSERT INTO native_inventory.order_currency (tenant_id, store_id, source_kind, source_id, currency_code)
  VALUES (NEW."tenantId", NEW."storeId", kind, source_id, currency)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
COMMIT;

-- ES-TABLET-ORDER-01 exact migration candidate; NOT APPLIED TO REPOSITORY OR PRODUCTION.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE TABLE public."TabletStorePolicy" (
  "id" uuid PRIMARY KEY,
  "tenantId" text NOT NULL, "storeId" text NOT NULL,
  "entryEnabled" boolean NOT NULL DEFAULT false,
  "acceptanceEnabled" boolean NOT NULL DEFAULT false,
  "handoffHash" text, "handoffCodeVersion" integer NOT NULL DEFAULT 0,
  "handoffWindowAt" timestamptz(3), "handoffLockedUntil" timestamptz(3),
  "handoffFailureCount" integer NOT NULL DEFAULT 0 CHECK ("handoffFailureCount">=0),
  "productOverrides" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "version" bigint NOT NULL DEFAULT 1 CHECK ("version">0),
  "updatedByActorId" text, "updatedBySource" text,
  "createdAt" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE ("tenantId","storeId"),
  FOREIGN KEY ("storeId","tenantId") REFERENCES public."Store"("id","tenantId") ON DELETE RESTRICT,
  CHECK ("handoffCodeVersion">=0),
  CHECK (jsonb_typeof("productOverrides")='object')
);
CREATE TABLE public."TabletDevice" (
  "id" uuid PRIMARY KEY,
  "tenantId" text NOT NULL, "storeId" text NOT NULL,
  "name" varchar(80) NOT NULL CHECK (length(btrim("name")) BETWEEN 1 AND 80),
  "status" varchar(24) NOT NULL CHECK ("status" IN
      ('PAIRING','APPROVAL_PENDING','ACTIVE','DISABLED','REVOKED')),
  "credentialHash" char(64) UNIQUE,
  "credentialVersion" integer NOT NULL DEFAULT 1 CHECK ("credentialVersion">0),
  "credentialExpiresAt" timestamptz(3),
  "pairHandle" uuid UNIQUE, "pairCodeHash" char(64), "pairExpiresAt" timestamptz(3),
  "pairFailureCount" integer NOT NULL DEFAULT 0 CHECK ("pairFailureCount">=0),
  "pairLockedUntil" timestamptz(3), "claimFingerprint" varchar(16),
  "currentSessionId" uuid NOT NULL, "sessionSeq" bigint NOT NULL DEFAULT 1 CHECK ("sessionSeq">0),
  "sessionState" varchar(16) NOT NULL DEFAULT 'IDLE' CHECK ("sessionState" IN ('IDLE','IN_USE')),
  "sessionStartedAt" timestamptz(3), "preboundTableId" text,
  "bindingVersion" bigint NOT NULL DEFAULT 1 CHECK ("bindingVersion">0),
  "handoffGrantHash" char(64), "grantExpiresAt" timestamptz(3),
  "grantSessionSeq" bigint, "grantCodeVersion" integer,
  "handoffFailures" integer NOT NULL DEFAULT 0 CHECK ("handoffFailures">=0),
  "handoffLockedUntil" timestamptz(3),
  "submitMinuteAt" timestamptz(3), "submitMinuteCount" integer NOT NULL DEFAULT 0,
  "submitHourAt" timestamptz(3), "submitHourCount" integer NOT NULL DEFAULT 0,
  "createdAt" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "approvedAt" timestamptz(3), "revokedAt" timestamptz(3), "lastSeenAt" timestamptz(3),
  "createdByActorId" text, "createdBySource" text,
  "approvedByActorId" text, "approvedBySource" text,
  "revokedByActorId" text, "revokedBySource" text,
  UNIQUE ("id","tenantId","storeId"),
  FOREIGN KEY ("storeId","tenantId") REFERENCES public."Store"("id","tenantId") ON DELETE RESTRICT,
  FOREIGN KEY ("tenantId","storeId") REFERENCES public."TabletStorePolicy"("tenantId","storeId") ON DELETE RESTRICT,
  FOREIGN KEY ("preboundTableId","tenantId","storeId") REFERENCES public."DiningTable"("id","tenantId","storeId") ON DELETE RESTRICT,
  CHECK ("status" NOT IN ('ACTIVE','DISABLED') OR
         ("credentialHash" IS NOT NULL AND "credentialExpiresAt" IS NOT NULL)),
  CHECK ("status"<>'REVOKED' OR "credentialHash" IS NULL),
  CHECK (("sessionState"='IDLE' AND "sessionStartedAt" IS NULL) OR
         ("sessionState"='IN_USE' AND "sessionStartedAt" IS NOT NULL)),
  CHECK (("handoffGrantHash" IS NULL AND "grantExpiresAt" IS NULL AND "grantSessionSeq" IS NULL AND "grantCodeVersion" IS NULL) OR
         ("handoffGrantHash" IS NOT NULL AND "grantExpiresAt" IS NOT NULL AND "grantSessionSeq" IS NOT NULL AND "grantCodeVersion" IS NOT NULL)),
  CHECK ("submitMinuteCount">=0 AND "submitHourCount">=0)
);
CREATE TABLE public."TabletSubmission" (
  "id" uuid PRIMARY KEY,
  "tenantId" text NOT NULL, "storeId" text NOT NULL, "deviceId" uuid NOT NULL,
  "submissionKey" uuid NOT NULL, "sessionId" uuid NOT NULL,
  "sessionSeq" bigint NOT NULL CHECK ("sessionSeq">0),
  "payloadHash" char(64) NOT NULL CHECK ("payloadHash" ~ '^[0-9a-f]{64}$'),
  "protocolVersion" smallint NOT NULL DEFAULT 1 CHECK ("protocolVersion"=1),
  "canonicalRequest" jsonb NOT NULL CHECK (jsonb_typeof("canonicalRequest")='object' AND octet_length("canonicalRequest"::text)<=131072),
  "state" varchar(16) NOT NULL CHECK ("state" IN ('PENDING','ACCEPTED','REJECTED','SEALED')),
  "tableId" text, "tableNameSnapshot" varchar(40), "areaKindSnapshot" varchar(8),
  "observedMealId" text, "observedEndedCount" bigint CHECK ("observedEndedCount">=0),
  "ownershipAckRequired" boolean NOT NULL DEFAULT false,
  "quote" jsonb CHECK ("quote" IS NULL OR jsonb_typeof("quote")='object'), "receivedAt" timestamptz(3), "overdueAt" timestamptz(3),
  "acceptedMealId" text, "acceptedBatchId" text UNIQUE,
  "processedByActorId" text, "processedBySource" text, "processedAt" timestamptz(3),
  "resolutionCode" varchar(64), "reason" varchar(200), "acceptedOperationId" uuid,
  "createdAt" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "updatedAt" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE ("tenantId","storeId","submissionKey"),
  FOREIGN KEY ("deviceId","tenantId","storeId") REFERENCES public."TabletDevice"("id","tenantId","storeId") ON DELETE RESTRICT,
  FOREIGN KEY ("tableId","tenantId","storeId") REFERENCES public."DiningTable"("id","tenantId","storeId") ON DELETE RESTRICT,
  FOREIGN KEY ("acceptedMealId","tenantId","storeId") REFERENCES public."DiningMeal"("id","tenantId","storeId") ON DELETE RESTRICT,
  FOREIGN KEY ("acceptedBatchId","acceptedMealId") REFERENCES public."DiningBatch"("id","mealId") ON DELETE RESTRICT,
  FOREIGN KEY ("acceptedBatchId","tenantId","storeId") REFERENCES public."DiningBatch"("id","tenantId","storeId") ON DELETE RESTRICT,
  CHECK (("state"='ACCEPTED' AND "acceptedMealId" IS NOT NULL AND "acceptedBatchId" IS NOT NULL AND "acceptedOperationId" IS NOT NULL) OR
         ("state"<>'ACCEPTED' AND "acceptedMealId" IS NULL AND "acceptedBatchId" IS NULL)),
  CHECK (("state"='SEALED' AND "receivedAt" IS NULL AND "overdueAt" IS NULL) OR
         ("state"<>'SEALED' AND "tableId" IS NOT NULL AND "observedEndedCount" IS NOT NULL AND
          "quote" IS NOT NULL AND "receivedAt" IS NOT NULL AND "overdueAt" IS NOT NULL AND
          "overdueAt">"receivedAt")),
  CHECK ("state" NOT IN ('ACCEPTED','REJECTED') OR
         ("processedAt" IS NOT NULL AND "processedByActorId" IS NOT NULL AND "processedBySource" IS NOT NULL)),
  CHECK ("state" NOT IN ('REJECTED','SEALED') OR "resolutionCode" IS NOT NULL)
);
CREATE UNIQUE INDEX "TabletSubmission_one_received_per_session"
  ON public."TabletSubmission"("deviceId","sessionId") WHERE "receivedAt" IS NOT NULL;
CREATE INDEX "TabletSubmission_pending" ON public."TabletSubmission"("tenantId","storeId","state","receivedAt","id");
CREATE INDEX "TabletSubmission_table_pending" ON public."TabletSubmission"("tenantId","storeId","tableId","state","receivedAt","id");
CREATE INDEX "TabletSubmission_session" ON public."TabletSubmission"("deviceId","sessionId","createdAt","id");
CREATE INDEX "TabletDevice_store_status" ON public."TabletDevice"("tenantId","storeId","status","id");
CREATE INDEX "TabletDevice_session" ON public."TabletDevice"("tenantId","storeId","currentSessionId");

CREATE FUNCTION public.tablet_submission_immutable_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF ROW(NEW."id",NEW."tenantId",NEW."storeId",NEW."deviceId",NEW."submissionKey",
         NEW."sessionId",NEW."sessionSeq",NEW."payloadHash",NEW."protocolVersion",
         NEW."canonicalRequest",NEW."tableId",NEW."tableNameSnapshot",NEW."areaKindSnapshot",
         NEW."observedMealId",NEW."observedEndedCount",NEW."ownershipAckRequired",
         NEW."quote",NEW."receivedAt",NEW."overdueAt",NEW."createdAt")
     IS DISTINCT FROM
     ROW(OLD."id",OLD."tenantId",OLD."storeId",OLD."deviceId",OLD."submissionKey",
         OLD."sessionId",OLD."sessionSeq",OLD."payloadHash",OLD."protocolVersion",
         OLD."canonicalRequest",OLD."tableId",OLD."tableNameSnapshot",OLD."areaKindSnapshot",
         OLD."observedMealId",OLD."observedEndedCount",OLD."ownershipAckRequired",
         OLD."quote",OLD."receivedAt",OLD."overdueAt",OLD."createdAt") THEN
    RAISE EXCEPTION 'TABLET_SUBMISSION_IDENTITY_IMMUTABLE';
  END IF;
  IF OLD."state" <> 'PENDING' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'TABLET_SUBMISSION_TERMINAL_IMMUTABLE';
  END IF;
  IF OLD."state"='PENDING' AND NEW."state" NOT IN ('PENDING','ACCEPTED','REJECTED') THEN
    RAISE EXCEPTION 'TABLET_SUBMISSION_TRANSITION_INVALID';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "TabletSubmission_immutable"
BEFORE UPDATE ON public."TabletSubmission"
FOR EACH ROW EXECUTE FUNCTION public.tablet_submission_immutable_guard();

-- Browser database roles receive no new capability. Application-role grants must be
-- verified against actual migration/runtime identities before production approval.
REVOKE ALL ON public."TabletDevice", public."TabletSubmission", public."TabletStorePolicy" FROM PUBLIC;
REVOKE ALL ON FUNCTION public.tablet_submission_immutable_guard() FROM PUBLIC;
ALTER TABLE public."TabletDevice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TabletSubmission" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TabletStorePolicy" ENABLE ROW LEVEL SECURITY;
DO $acl$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON public."TabletDevice", public."TabletSubmission", public."TabletStorePolicy" FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.tablet_submission_immutable_guard() FROM %I',r);
    END IF;
  END LOOP;
END $acl$;

COMMIT;

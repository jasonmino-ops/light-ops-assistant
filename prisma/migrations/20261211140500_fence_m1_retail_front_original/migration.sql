BEGIN;

-- Product proposal only. This reservation supplements the existing V3
-- control-plane row. It does not issue or extend a V3 execution batch.
CREATE SCHEMA m1_retail_print;
REVOKE ALL ON SCHEMA m1_retail_print FROM PUBLIC, anon, authenticated, service_role, eshop_app_runtime;
GRANT USAGE ON SCHEMA m1_retail_print TO eshop_app_runtime;

CREATE TABLE m1_retail_print.front_fence (
  permit_id uuid PRIMARY KEY,
  control_plane_id text NOT NULL,
  tenant_id text NOT NULL,
  store_id text NOT NULL,
  device_id text NOT NULL,
  token_version integer NOT NULL CHECK (token_version > 0),
  owner_epoch integer NOT NULL CHECK (owner_epoch > 0),
  lease_id text NOT NULL,
  endpoint_key text NOT NULL CHECK (length(endpoint_key) BETWEEN 1 AND 256),
  not_after timestamptz(3) NOT NULL,
  reserved_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  fenced_at timestamptz(3),
  fence_proof_sha256 text CHECK (fence_proof_sha256 ~ '^[a-f0-9]{64}$'),
  CHECK ((fenced_at IS NULL) = (fence_proof_sha256 IS NULL)),
  CHECK (fenced_at IS NULL OR fenced_at >= reserved_at),
  FOREIGN KEY (control_plane_id, tenant_id, store_id)
    REFERENCES public."V3PrintControlPlane" (id, "tenantId", "storeId") ON DELETE RESTRICT
);
ALTER TABLE m1_retail_print.front_fence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON m1_retail_print.front_fence FROM PUBLIC, anon, authenticated, service_role,
  eshop_app_runtime, eshop_native_inventory_access;

CREATE UNIQUE INDEX m1_retail_print_one_open_front_fence
  ON m1_retail_print.front_fence (control_plane_id) WHERE fenced_at IS NULL;

CREATE FUNCTION m1_retail_print.guard_owner_mutation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  -- A renewal of the existing V3 lease and ordinary version updates can
  -- continue. Changing who can ever obtain a V3 batch is an authority change.
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.id, NEW."tenantId", NEW."storeId", NEW."ownerDeviceId", NEW."ownerEpoch", NEW."leaseId", NEW.mode)
         IS NOT DISTINCT FROM
       ROW(OLD.id, OLD."tenantId", OLD."storeId", OLD."ownerDeviceId", OLD."ownerEpoch", OLD."leaseId", OLD.mode) THEN
      RETURN NEW;
    END IF;
    -- Existing V3 self-recovery rotates only the lease on the same owner and
    -- epoch. The original reservation remains fenced against other devices.
    IF OLD.mode = 'V3_ACTIVE' AND OLD."ownerDeviceId" IS NOT NULL
      AND OLD."leaseId" IS NOT NULL AND NEW."leaseId" IS NOT NULL
      AND OLD."leaseExpiresAt" AT TIME ZONE 'UTC' <= clock_timestamp()
      AND NEW."leaseExpiresAt" AT TIME ZONE 'UTC' > clock_timestamp()
      AND OLD."handoffRequestedAt" IS NULL AND NEW."handoffRequestedAt" IS NULL
      AND OLD."handoffQuarantineUntil" IS NULL AND NEW."handoffQuarantineUntil" IS NULL
      AND NEW."stateVersion" = OLD."stateVersion" + 1
      AND ROW(NEW.id, NEW."tenantId", NEW."storeId", NEW."ownerDeviceId", NEW."ownerEpoch", NEW.mode)
           IS NOT DISTINCT FROM ROW(OLD.id, OLD."tenantId", OLD."storeId", OLD."ownerDeviceId", OLD."ownerEpoch", OLD.mode)
    THEN RETURN NEW; END IF;
  END IF;
  IF EXISTS (
    SELECT 1 FROM m1_retail_print.front_fence
    WHERE control_plane_id = OLD.id AND fenced_at IS NULL
  ) THEN
    -- Permit expiry closes new local admission. It is not evidence that the old
    -- terminal or spooler has been fenced, and does not release cloud ownership.
    RAISE EXCEPTION 'M1_FRONT_FENCE_ACTIVE' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION m1_retail_print.guard_owner_mutation() FROM PUBLIC, anon, authenticated, service_role,
  eshop_app_runtime, eshop_native_inventory_access;

CREATE TRIGGER m1_retail_front_control_plane_guard
BEFORE UPDATE OR DELETE ON public."V3PrintControlPlane"
FOR EACH ROW EXECUTE FUNCTION m1_retail_print.guard_owner_mutation();

-- Called by the trusted issuer only after validating its device and store
-- context. Sign the permit only after this transaction commits.
CREATE FUNCTION m1_retail_print.reserve_front(
  p_control text, p_tenant text, p_store text, p_device text, p_token_version integer,
  p_epoch integer, p_lease text, p_permit uuid, p_endpoint text, p_not_after timestamptz
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  plane public."V3PrintControlPlane"%ROWTYPE;
  device public."DesktopDevice"%ROWTYPE;
  prior m1_retail_print.front_fence%ROWTYPE;
  now_at timestamptz;
BEGIN
  IF p_permit IS NULL OR p_endpoint IS NULL OR p_not_after IS NULL
    OR p_token_version IS NULL OR p_epoch IS NULL OR p_lease IS NULL THEN
    RETURN false;
  END IF;

  -- Serialize rotation and revocation ahead of the control-plane CAS.
  SELECT * INTO device FROM public."DesktopDevice"
  WHERE id = p_device AND "tenantId" = p_tenant AND "storeId" = p_store
  FOR UPDATE;
  IF NOT FOUND OR device.status <> 'ACTIVE' OR device."activeSlot" IS DISTINCT FROM 'ACTIVE'
    OR device."tokenVersion" IS DISTINCT FROM p_token_version THEN
    RETURN false;
  END IF;

  SELECT * INTO plane FROM public."V3PrintControlPlane"
  WHERE id = p_control AND "tenantId" = p_tenant AND "storeId" = p_store
  FOR UPDATE;
  IF NOT FOUND OR plane.mode <> 'V3_ACTIVE' OR plane."ownerDeviceId" IS DISTINCT FROM p_device
    OR plane."ownerEpoch" IS DISTINCT FROM p_epoch OR plane."leaseId" IS DISTINCT FROM p_lease THEN
    RETURN false;
  END IF;

  now_at := clock_timestamp();
  IF device."tokenExpiresAt" AT TIME ZONE 'UTC' <= now_at
    OR plane."leaseExpiresAt" IS NULL OR plane."leaseExpiresAt" AT TIME ZONE 'UTC' <= now_at
    OR p_not_after <> date_trunc('milliseconds', p_not_after)
    OR p_not_after <= now_at OR p_not_after > now_at + interval '60 minutes'
    OR p_not_after > device."tokenExpiresAt" AT TIME ZONE 'UTC' THEN
    RETURN false;
  END IF;

  -- Existing issueV3ExecutionBatch also locks this plane before insertion.
  -- Even revoked batches can remain usable on disconnected predecessors until
  -- their original expiry, so check every unexpired conflicting projection.
  IF plane."handoffQuarantineUntil" AT TIME ZONE 'UTC' > now_at OR EXISTS (
    SELECT 1 FROM public."V3PrintExecutionBatch" b
    WHERE b."controlPlaneId" = p_control AND b."tenantId" = p_tenant AND b."storeId" = p_store
      AND b."expiresAt" AT TIME ZONE 'UTC' > now_at
      AND ROW(b."ownerDeviceId", b."ownerEpoch", b."leaseId")
        IS DISTINCT FROM ROW(p_device, p_epoch, p_lease)
  ) THEN
    RETURN false;
  END IF;

  SELECT * INTO prior FROM m1_retail_print.front_fence
  WHERE control_plane_id = p_control AND fenced_at IS NULL;
  IF FOUND THEN
    IF prior.tenant_id <> p_tenant OR prior.store_id <> p_store OR prior.device_id <> p_device
      OR prior.owner_epoch <> p_epoch OR prior.endpoint_key <> p_endpoint
      OR prior.token_version > p_token_version OR prior.not_after > p_not_after THEN
      RETURN false;
    END IF;
    -- Same device, role, epoch, endpoint and reservation identity. Existing
    -- signed envelopes keep their original deadlines and no second owner can acquire the plane.
    UPDATE m1_retail_print.front_fence
    SET token_version = p_token_version, not_after = p_not_after
    WHERE permit_id = prior.permit_id;
    RETURN true;
  END IF;
  IF EXISTS (SELECT 1 FROM m1_retail_print.front_fence WHERE permit_id = p_permit) THEN
    RETURN false;
  END IF;

  INSERT INTO m1_retail_print.front_fence (
    permit_id, control_plane_id, tenant_id, store_id, device_id, token_version, owner_epoch,
    lease_id, endpoint_key, not_after
  ) VALUES (p_permit, p_control, p_tenant, p_store, p_device, p_token_version, p_epoch,
    p_lease, p_endpoint, p_not_after);

  -- Force stale writers waiting for the row lock to re-evaluate their existing
  -- V3 version CAS. The trigger is an additional barrier for direct writers.
  UPDATE public."V3PrintControlPlane" SET "stateVersion" = "stateVersion" + 1,
    "updatedAt" = clock_timestamp() AT TIME ZONE 'UTC'
  WHERE id = p_control;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION m1_retail_print.reserve_front(text,text,text,text,integer,integer,text,uuid,text,timestamptz)
  FROM PUBLIC, anon, authenticated, service_role, eshop_app_runtime, eshop_native_inventory_access;
-- This is the only callable entry point. The app passes the existing
-- authenticated Desktop context. Epoch and lease are resolved from the DB.
-- The internal function checks this read again under the row lock.
CREATE FUNCTION m1_retail_print.reserve_front_for_device(
  p_tenant text, p_store text, p_device text, p_token_version integer,
  p_permit uuid, p_endpoint text, p_not_after timestamptz
) RETURNS TABLE (control_plane_id text, owner_epoch integer, lease_id text, reservation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  plane public."V3PrintControlPlane"%ROWTYPE;
BEGIN
  SELECT * INTO plane FROM public."V3PrintControlPlane"
  WHERE "tenantId" = p_tenant AND "storeId" = p_store AND "ownerDeviceId" = p_device;
  IF NOT FOUND THEN RETURN; END IF;
  IF m1_retail_print.reserve_front(
    plane.id, p_tenant, p_store, p_device, p_token_version, plane."ownerEpoch",
    plane."leaseId", p_permit, p_endpoint, p_not_after
  ) THEN
    RETURN QUERY SELECT plane.id, plane."ownerEpoch", plane."leaseId", fence.permit_id
      FROM m1_retail_print.front_fence fence WHERE fence.control_plane_id = plane.id AND fence.fenced_at IS NULL;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION m1_retail_print.reserve_front_for_device(text,text,text,integer,uuid,text,timestamptz)
  FROM PUBLIC, anon, authenticated, service_role, eshop_app_runtime, eshop_native_inventory_access;
GRANT EXECUTE ON FUNCTION m1_retail_print.reserve_front_for_device(text,text,text,integer,uuid,text,timestamptz)
  TO eshop_app_runtime;

-- Physical handoff evidence is scoped to the exact old permit and one existing
-- prepared replacement. No application role is allowed to write the marker
-- directly. The request is made only by the OWNER-presence-verified service,
-- within the same transaction as the existing V3 handoff.
CREATE FUNCTION m1_retail_print.open_front_fence(
  p_tenant text, p_store text, p_plane text, p_device text, p_epoch integer
) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT permit_id FROM m1_retail_print.front_fence
  WHERE tenant_id = p_tenant AND store_id = p_store AND control_plane_id = p_plane
    AND device_id = p_device AND owner_epoch = p_epoch AND fenced_at IS NULL;
$$;
REVOKE ALL ON FUNCTION m1_retail_print.open_front_fence(text,text,text,text,integer)
  FROM PUBLIC, anon, authenticated, service_role, eshop_app_runtime, eshop_native_inventory_access;
GRANT EXECUTE ON FUNCTION m1_retail_print.open_front_fence(text,text,text,text,integer)
  TO eshop_app_runtime;

CREATE FUNCTION m1_retail_print.record_physical_front_fence(
  p_tenant text, p_store text, p_plane text, p_permit uuid, p_previous_device text,
  p_epoch integer, p_state_version integer, p_next_device text, p_actor text,
  p_confirmation text, p_isolation text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  plane public."V3PrintControlPlane"%ROWTYPE;
  permit m1_retail_print.front_fence%ROWTYPE;
  device public."DesktopDevice"%ROWTYPE;
  marked_at timestamptz;
  proof jsonb;
  proof_hash text;
BEGIN
  IF p_isolation IS NULL OR p_isolation NOT IN ('RETIRED', 'DISCONNECTED_AND_SECURED')
    OR p_next_device IS NULL OR p_next_device = p_previous_device OR p_permit IS NULL THEN
    RETURN false;
  END IF;

  -- Match reserve_front's device-before-control-plane lock order.
  SELECT * INTO device FROM public."DesktopDevice"
  WHERE id = p_previous_device AND "tenantId" = p_tenant AND "storeId" = p_store
  FOR UPDATE;
  IF NOT FOUND OR device.status <> 'REVOKED' OR device."activeSlot" IS NOT NULL
    OR device."revokedAt" IS NULL THEN RETURN false; END IF;

  SELECT * INTO plane FROM public."V3PrintControlPlane"
  WHERE id = p_plane AND "tenantId" = p_tenant AND "storeId" = p_store FOR UPDATE;
  IF NOT FOUND OR plane.mode <> 'V3_ACTIVE' OR plane."ownerDeviceId" IS DISTINCT FROM p_previous_device
    OR plane."ownerEpoch" IS DISTINCT FROM p_epoch OR plane."stateVersion" IS DISTINCT FROM p_state_version THEN
    RETURN false;
  END IF;

  SELECT * INTO permit FROM m1_retail_print.front_fence
  WHERE permit_id = p_permit AND control_plane_id = p_plane AND tenant_id = p_tenant AND store_id = p_store
    AND device_id = p_previous_device AND owner_epoch = p_epoch AND fenced_at IS NULL FOR UPDATE;
  IF NOT FOUND OR device."tokenVersion" < permit.token_version THEN RETURN false; END IF;

  marked_at := clock_timestamp();
  IF NOT EXISTS (
    SELECT 1 FROM public."UserStoreRole" m
    JOIN public."User" u ON u.id = m."userId" AND u."tenantId" = m."tenantId"
    JOIN public."Store" st ON st.id = m."storeId" AND st."tenantId" = m."tenantId"
    JOIN public."Tenant" t ON t.id = st."tenantId"
    WHERE m."tenantId" = p_tenant AND m."storeId" = p_store AND m."userId" = p_actor
      AND m.role = 'OWNER' AND m.status = 'ACTIVE' AND u.role = 'OWNER' AND u.status = 'ACTIVE'
      AND st.status = 'ACTIVE' AND t.status = 'ACTIVE'
  ) OR NOT EXISTS (
    SELECT 1 FROM public."OperationLog" l
    WHERE l.id = p_confirmation AND l."tenantId" = p_tenant AND l."storeId" = p_store
      AND l."targetId" = p_next_device AND l."targetType" = 'DesktopDevice'
      AND l."actionType" = 'V3_PRINT_REPLACEMENT_TARGET_READY' AND l.status = 'SUCCESS'
      AND l."createdAt" AT TIME ZONE 'UTC' > marked_at - interval '30 minutes'
      AND l."createdAt" AT TIME ZONE 'UTC' <= marked_at
      AND l."payloadSnapshot"->>'previousDeviceId' = p_previous_device
      AND l."payloadSnapshot"->'previousEpoch' = to_jsonb(p_epoch)
  ) THEN RETURN false; END IF;

  proof := jsonb_build_object('permitId',p_permit,'oldDevice',p_previous_device,'oldEpoch',p_epoch,
    'expectedStateVersion',p_state_version,'nextDevice',p_next_device,'confirmationId',p_confirmation,
    'actor',p_actor,'originalReservationLease',permit.lease_id,'currentLease',plane."leaseId",'oldPermitTokenVersion',permit.token_version,'revokedTokenVersion',device."tokenVersion",'isolation',p_isolation,'recordedAt',marked_at,'priorOriginals','RETAIN_UNKNOWN_NO_REPLAY');
  proof_hash := encode(sha256(convert_to(proof::text,'UTF8')),'hex');
  INSERT INTO public."OperationLog" (id,"tenantId","storeId","userId","actionType","targetType","targetId",
    "requestId",status,message,"payloadSnapshot")
  VALUES ('m1-front-fence:'||p_permit::text,p_tenant,p_store,p_actor,'M1_RETAIL_FRONT_FENCE',
    'V3PrintControlPlane',p_plane,p_confirmation,'SUCCESS','PHYSICAL_ISOLATION_ATTESTED',proof);
  UPDATE m1_retail_print.front_fence SET fenced_at = marked_at, fence_proof_sha256 = proof_hash
  WHERE permit_id = p_permit AND fenced_at IS NULL;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION m1_retail_print.record_physical_front_fence(text,text,text,uuid,text,integer,integer,text,text,text,text)
  FROM PUBLIC, anon, authenticated, service_role, eshop_app_runtime, eshop_native_inventory_access;
GRANT EXECUTE ON FUNCTION m1_retail_print.record_physical_front_fence(text,text,text,uuid,text,integer,integer,text,text,text,text)
  TO eshop_app_runtime;

-- Validate the matching new owner and the existing store-owner handoff
-- receipt at commit; closing the reservation alone cannot commit.
CREATE FUNCTION m1_retail_print.require_atomic_replacement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE proof jsonb;
BEGIN
  IF NEW.fenced_at IS NULL OR OLD.fenced_at IS NOT NULL THEN RETURN NEW; END IF;
  SELECT "payloadSnapshot" INTO proof FROM public."OperationLog"
  WHERE id = 'm1-front-fence:'||NEW.permit_id::text AND "tenantId" = NEW.tenant_id AND "storeId" = NEW.store_id
    AND "targetId" = NEW.control_plane_id AND "actionType" = 'M1_RETAIL_FRONT_FENCE'
    AND status = 'SUCCESS';
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public."V3PrintControlPlane"
    WHERE id = NEW.control_plane_id AND "tenantId" = NEW.tenant_id AND "storeId" = NEW.store_id
      AND "ownerDeviceId" = proof->>'nextDevice' AND "ownerEpoch" = NEW.owner_epoch + 1 AND mode = 'V3_ACTIVE'
  ) OR NOT EXISTS (
    SELECT 1 FROM public."OperationLog" l
    WHERE l."tenantId" = NEW.tenant_id AND l."storeId" = NEW.store_id AND l."targetId" = NEW.control_plane_id
      AND l."requestId" = proof->>'confirmationId' AND l."userId" = proof->>'actor'
      AND l."actionType" = 'V3_PRINT_CONTROLLED_HANDOFF' AND l.message = 'HANDOFF_CONFIRMED' AND l.status = 'SUCCESS'
      AND l."payloadSnapshot"->>'authority' = 'STORE_OWNER_REPLACEMENT_V1'
      AND l."payloadSnapshot"->>'intendedOwnerDeviceId' = proof->>'nextDevice'
      AND l."payloadSnapshot"->'ownerEpoch' = to_jsonb(NEW.owner_epoch + 1)
  ) THEN
    RAISE EXCEPTION 'M1_FRONT_FENCE_REQUIRES_ATOMIC_REPLACEMENT' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION m1_retail_print.require_atomic_replacement()
  FROM PUBLIC, anon, authenticated, service_role, eshop_app_runtime, eshop_native_inventory_access;
CREATE CONSTRAINT TRIGGER m1_retail_front_atomic_replacement
AFTER UPDATE ON m1_retail_print.front_fence
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION m1_retail_print.require_atomic_replacement();

-- The M1 order namespace has exactly one producer: the offline terminal.
-- Legacy queue adapters and V3 share this table. Permit the existing explicit
-- remote reprint namespace; never convert a local original into cloud work.
CREATE FUNCTION m1_retail_print.reject_competing_original() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  receipt_no text := coalesce(NEW.payload->>'orderNo', NEW.payload->'order'->>'orderNo',
    NEW.payload->'networkRequest'->'order'->>'orderNo');
BEGIN
  IF receipt_no ~ '^m1-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    AND NOT coalesce(NEW."schemaVersion" = 3 AND NEW.payload->>'source' = 'CLOUD_REMOTE_REPRINT'
      AND NEW.payload->>'payloadKind' = 'RAW_BYTES'
      AND NEW."idempotencyKey" ~ '^v3-reprint:front:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$', false)
  THEN
    RAISE EXCEPTION 'M1_FRONT_ORIGINAL_IS_TERMINAL_OWNED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION m1_retail_print.reject_competing_original()
  FROM PUBLIC, anon, authenticated, service_role, eshop_app_runtime, eshop_native_inventory_access;
CREATE TRIGGER m1_retail_front_no_cloud_original
BEFORE INSERT OR UPDATE OF payload, "idempotencyKey", "schemaVersion"
ON public."EshopTrayPrintJob" FOR EACH ROW EXECUTE FUNCTION m1_retail_print.reject_competing_original();

CREATE FUNCTION m1_retail_print.can_report_front(
  p_tenant text, p_store text, p_device text, p_permit uuid, p_epoch integer
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1 FROM m1_retail_print.front_fence
    WHERE permit_id = p_permit AND tenant_id = p_tenant AND store_id = p_store
      AND device_id = p_device AND owner_epoch = p_epoch
  );
$$;
REVOKE ALL ON FUNCTION m1_retail_print.can_report_front(text,text,text,uuid,integer)
  FROM PUBLIC, anon, authenticated, service_role, eshop_app_runtime, eshop_native_inventory_access;
GRANT EXECUTE ON FUNCTION m1_retail_print.can_report_front(text,text,text,uuid,integer) TO eshop_app_runtime;

COMMIT;

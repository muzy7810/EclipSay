-- BFF authentication sessions only. No CloudBase auth schema is modified.
-- CloudBase RPC reachability is not an authorization boundary: every public
-- SECURITY DEFINER function checks the verified gateway role in its body.
-- State is application-side AEAD ciphertext; this database never sees AT/RT.
BEGIN;

CREATE SCHEMA IF NOT EXISTS eclipsay_auth_private;
REVOKE ALL ON SCHEMA eclipsay_auth_private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS eclipsay_auth_private.epoch (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  generation bigint NOT NULL DEFAULT 1 CHECK (generation >= 1)
);
INSERT INTO eclipsay_auth_private.epoch (singleton) VALUES (true)
ON CONFLICT (singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS eclipsay_auth_private.sessions (
  sid uuid PRIMARY KEY,
  secret_hash text NOT NULL CHECK (secret_hash ~ '^[a-f0-9]{64}$'),
  owner_id text NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 128),
  owner_email_hash text CHECK (owner_email_hash IS NULL OR owner_email_hash ~ '^[a-f0-9]{64}$'),
  sealed_state text NOT NULL CHECK (
    sealed_state = '' OR (octet_length(sealed_state) BETWEEN 40 AND 12288
      AND sealed_state ~ '^[A-Za-z0-9_.-]+$')
  ),
  expires_at timestamptz NOT NULL,
  version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
  refresh_attempts bigint NOT NULL DEFAULT 0 CHECK (refresh_attempts >= 0),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'refreshing', 'revoked', 'reauth')),
  lease_id uuid,
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '24 hours'),
  CHECK ((status = 'refreshing') = (lease_id IS NOT NULL AND lease_until IS NOT NULL))
);
-- Serialize upgrade detection: two concurrent preparations must not both
-- conclude that legacy sessions need invalidation. Old sessions have no email
-- binding, so invalidate them once when introducing that binding. Keep audit
-- rows; future idempotent preparations do not revoke newly opened sessions.
LOCK TABLE eclipsay_auth_private.sessions IN ACCESS EXCLUSIVE MODE;
DO $upgrade$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'eclipsay_auth_private.sessions'::regclass
      AND attname = 'owner_email_hash' AND NOT attisdropped
  ) THEN
    ALTER TABLE eclipsay_auth_private.sessions ADD COLUMN IF NOT EXISTS owner_email_hash text
      CHECK (owner_email_hash IS NULL OR owner_email_hash ~ '^[a-f0-9]{64}$');
    UPDATE eclipsay_auth_private.sessions SET status = 'revoked', sealed_state = '',
      version = version + 1, lease_id = NULL, lease_until = NULL
      WHERE status IN ('active', 'refreshing');
  END IF;
END;
$upgrade$;
ALTER TABLE eclipsay_auth_private.sessions ADD COLUMN IF NOT EXISTS refresh_attempts bigint
  NOT NULL DEFAULT 0 CHECK (refresh_attempts >= 0);
CREATE INDEX IF NOT EXISTS eclipsay_auth_sessions_owner_idx
  ON eclipsay_auth_private.sessions (owner_id);
CREATE INDEX IF NOT EXISTS eclipsay_auth_sessions_email_idx
  ON eclipsay_auth_private.sessions (owner_email_hash) WHERE owner_email_hash IS NOT NULL;

-- Management setup writes only sha256(HMAC(app_key, independent purpose)).
-- The gate contains neither the application key nor the raw recovery proof.
CREATE TABLE IF NOT EXISTS eclipsay_auth_private.recovery_gate (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  cap_hash text NOT NULL CHECK (cap_hash ~ '^[a-f0-9]{64}$')
);
CREATE TABLE IF NOT EXISTS eclipsay_auth_private.recovery_barriers (
  email_hash text PRIMARY KEY CHECK (email_hash ~ '^[a-f0-9]{64}$'),
  operation_id uuid NOT NULL,
  blocked_until timestamptz NOT NULL
);

ALTER TABLE eclipsay_auth_private.epoch ENABLE ROW LEVEL SECURITY;
ALTER TABLE eclipsay_auth_private.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE eclipsay_auth_private.recovery_gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE eclipsay_auth_private.recovery_barriers ENABLE ROW LEVEL SECURITY;
-- There are deliberately no end-user table policies or direct table grants.
-- The owning DEFINER role uses the table; callers can use only capability RPCs.
REVOKE ALL ON TABLE eclipsay_auth_private.epoch,
  eclipsay_auth_private.sessions, eclipsay_auth_private.recovery_gate,
  eclipsay_auth_private.recovery_barriers FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION eclipsay_auth_private.request_role()
RETURNS text LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $$
BEGIN
  RETURN COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '');
EXCEPTION WHEN OTHERS THEN
  RETURN '';
END;
$$;
REVOKE ALL ON FUNCTION eclipsay_auth_private.request_role() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION eclipsay_auth_private.session_result(
  p_row eclipsay_auth_private.sessions, p_status text DEFAULT NULL
)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object(
    'status', COALESCE(p_status, p_row.status),
    'owner_id', p_row.owner_id,
    'version', p_row.version,
    'refresh_attempts', p_row.refresh_attempts,
    'expires_at', p_row.expires_at,
    'lease_until', p_row.lease_until
  ) || CASE WHEN p_row.status IN ('active', 'refreshing') THEN
    jsonb_build_object('sealed_state', p_row.sealed_state)
  ELSE '{}'::jsonb END;
$$;
REVOKE ALL ON FUNCTION eclipsay_auth_private.session_result(eclipsay_auth_private.sessions, text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.eclipsay_auth_epoch()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_role text := eclipsay_auth_private.request_role(); v_generation bigint;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Permission denied';
  END IF;
  SELECT generation INTO STRICT v_generation FROM eclipsay_auth_private.epoch WHERE singleton;
  RETURN jsonb_build_object('generation', v_generation);
END;
$$;

-- Remove the old overload: direct RPC callers must not retain a legacy entry
-- point whose body does not check the recovery barrier.
DROP FUNCTION IF EXISTS public.eclipsay_auth_open(uuid,text,text,timestamptz,bigint);
CREATE OR REPLACE FUNCTION public.eclipsay_auth_open(
  p_sid uuid, p_secret text, p_state text, p_expires_at timestamptz, p_generation bigint,
  p_email_hash text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_role text := eclipsay_auth_private.request_role();
  v_owner text; v_generation bigint; v_row eclipsay_auth_private.sessions;
BEGIN
  IF v_role IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Permission denied';
  END IF;
  v_owner := NULLIF(auth.uid()::text, '');
  IF v_owner IS NULL OR length(v_owner) > 128 THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Permission denied';
  END IF;
  IF p_sid IS NULL OR p_secret IS NULL OR p_secret !~ '^[a-f0-9]{64}$'
    OR p_state IS NULL OR octet_length(p_state) NOT BETWEEN 40 AND 12288
    OR p_state !~ '^[A-Za-z0-9_.-]+$'
    OR (p_email_hash IS NOT NULL AND p_email_hash !~ '^[a-f0-9]{64}$') OR p_expires_at IS NULL
    OR p_expires_at <= clock_timestamp() OR p_expires_at > clock_timestamp() + interval '24 hours' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid session request';
  END IF;
  -- Global epoch lock is always acquired before any session lock. A recovery
  -- may fail an unrelated in-flight login once, but never revokes its sessions.
  SELECT generation INTO STRICT v_generation FROM eclipsay_auth_private.epoch
    WHERE singleton FOR UPDATE;
  IF p_generation IS DISTINCT FROM v_generation THEN
    RETURN jsonb_build_object('status', 'stale_auth');
  END IF;
  IF p_email_hash IS NOT NULL AND EXISTS (
    SELECT 1 FROM eclipsay_auth_private.recovery_barriers
    WHERE email_hash = p_email_hash AND blocked_until > clock_timestamp()
  ) THEN
    RETURN jsonb_build_object('status', 'recovering');
  END IF;
  INSERT INTO eclipsay_auth_private.sessions (sid, secret_hash, owner_id, owner_email_hash, sealed_state, expires_at)
    VALUES (p_sid, encode(sha256(convert_to(p_secret, 'UTF8')), 'hex'), v_owner, p_email_hash, p_state, p_expires_at)
    ON CONFLICT (sid) DO NOTHING RETURNING * INTO v_row;
  IF v_row.sid IS NULL THEN
    -- Do not overwrite/fix an existing session or disclose the colliding owner.
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  RETURN eclipsay_auth_private.session_result(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_auth_read(p_sid uuid, p_secret text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_role text := eclipsay_auth_private.request_role(); v_row eclipsay_auth_private.sessions;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Permission denied';
  END IF;
  IF p_sid IS NULL OR p_secret IS NULL OR p_secret !~ '^[a-f0-9]{64}$' THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  SELECT * INTO v_row FROM eclipsay_auth_private.sessions WHERE sid = p_sid
    AND secret_hash = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'missing'); END IF;
  IF v_row.expires_at <= clock_timestamp() THEN
    UPDATE eclipsay_auth_private.sessions SET status = 'revoked', sealed_state = '',
      version = version + 1, lease_id = NULL, lease_until = NULL
      WHERE sid = p_sid AND status NOT IN ('revoked', 'reauth') RETURNING * INTO v_row;
    RETURN jsonb_build_object('status', 'expired');
  END IF;
  IF v_row.status = 'refreshing' AND v_row.lease_until <= clock_timestamp() THEN
    UPDATE eclipsay_auth_private.sessions SET status = 'reauth', sealed_state = '',
      version = version + 1, lease_id = NULL, lease_until = NULL WHERE sid = p_sid
      RETURNING * INTO v_row;
  END IF;
  RETURN eclipsay_auth_private.session_result(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_auth_claim(
  p_sid uuid, p_secret text, p_version bigint, p_lease_id uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_role text := eclipsay_auth_private.request_role(); v_row eclipsay_auth_private.sessions;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Permission denied';
  END IF;
  IF p_sid IS NULL OR p_secret IS NULL OR p_secret !~ '^[a-f0-9]{64}$' THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  IF p_version IS NULL OR p_version < 1 OR p_lease_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid session request';
  END IF;
  SELECT * INTO v_row FROM eclipsay_auth_private.sessions WHERE sid = p_sid
    AND secret_hash = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'missing'); END IF;
  IF v_row.expires_at <= clock_timestamp() THEN RETURN jsonb_build_object('status', 'expired'); END IF;
  IF v_row.status = 'refreshing' AND v_row.lease_until <= clock_timestamp() THEN
    UPDATE eclipsay_auth_private.sessions SET status = 'reauth', sealed_state = '',
      version = version + 1, lease_id = NULL, lease_until = NULL WHERE sid = p_sid RETURNING * INTO v_row;
  END IF;
  IF v_row.status IN ('revoked', 'reauth') THEN RETURN eclipsay_auth_private.session_result(v_row); END IF;
  IF v_row.status = 'refreshing' THEN RETURN eclipsay_auth_private.session_result(v_row, 'busy'); END IF;
  IF v_row.version > p_version THEN RETURN eclipsay_auth_private.session_result(v_row, 'cached'); END IF;
  IF v_row.version IS DISTINCT FROM p_version THEN RETURN jsonb_build_object('status', 'conflict'); END IF;
  UPDATE eclipsay_auth_private.sessions SET status = 'refreshing', lease_id = p_lease_id,
    refresh_attempts = refresh_attempts + 1,
    lease_until = clock_timestamp() + interval '45 seconds' WHERE sid = p_sid RETURNING * INTO v_row;
  RETURN eclipsay_auth_private.session_result(v_row, 'claimed') || jsonb_build_object('lease_id', p_lease_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_auth_finish(
  p_sid uuid, p_secret text, p_version bigint, p_lease_id uuid, p_state text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_role text := eclipsay_auth_private.request_role(); v_row eclipsay_auth_private.sessions;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Permission denied';
  END IF;
  IF p_sid IS NULL OR p_secret IS NULL OR p_secret !~ '^[a-f0-9]{64}$' THEN
    RETURN jsonb_build_object('status', 'missing');
  END IF;
  IF p_version IS NULL OR p_version < 1 OR p_lease_id IS NULL OR p_state IS NULL
    OR octet_length(p_state) NOT BETWEEN 40 AND 12288 OR p_state !~ '^[A-Za-z0-9_.-]+$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid session request';
  END IF;
  SELECT * INTO v_row FROM eclipsay_auth_private.sessions WHERE sid = p_sid
    AND secret_hash = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'missing'); END IF;
  IF v_row.expires_at <= clock_timestamp() THEN RETURN jsonb_build_object('status', 'expired'); END IF;
  IF v_row.status = 'refreshing' AND v_row.lease_until <= clock_timestamp() THEN
    UPDATE eclipsay_auth_private.sessions SET status = 'reauth', sealed_state = '',
      version = version + 1, lease_id = NULL, lease_until = NULL WHERE sid = p_sid RETURNING * INTO v_row;
  END IF;
  IF v_row.status IN ('revoked', 'reauth') THEN RETURN eclipsay_auth_private.session_result(v_row); END IF;
  IF v_row.status <> 'refreshing' OR v_row.version IS DISTINCT FROM p_version
    OR v_row.lease_id IS DISTINCT FROM p_lease_id THEN
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  UPDATE eclipsay_auth_private.sessions SET status = 'active', sealed_state = p_state,
    version = version + 1, lease_id = NULL, lease_until = NULL WHERE sid = p_sid RETURNING * INTO v_row;
  RETURN eclipsay_auth_private.session_result(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_auth_revoke(p_sid uuid, p_secret text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_role text := eclipsay_auth_private.request_role();
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Permission denied';
  END IF;
  IF p_sid IS NOT NULL AND p_secret IS NOT NULL AND p_secret ~ '^[a-f0-9]{64}$' THEN
    UPDATE eclipsay_auth_private.sessions SET status = 'revoked', sealed_state = '',
      version = version + 1, lease_id = NULL, lease_until = NULL
      WHERE sid = p_sid AND secret_hash = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex')
      AND status NOT IN ('revoked', 'reauth');
  END IF;
  -- Same result for missing, wrong-secret and already-revoked capabilities.
  RETURN jsonb_build_object('status', 'revoked');
END;
$$;

-- Remove the obsolete JWT-only global epoch writer. Recovery requires the server capability below.
DROP FUNCTION IF EXISTS public.eclipsay_auth_revoke_all();

CREATE OR REPLACE FUNCTION public.eclipsay_auth_recover_begin(
  p_email_hash text, p_proof text, p_operation_id uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_role text := eclipsay_auth_private.request_role();
  v_cap_hash text; v_generation bigint;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('anon', 'authenticated')
    OR p_email_hash IS NULL OR p_email_hash !~ '^[a-f0-9]{64}$'
    OR p_proof IS NULL OR p_proof !~ '^[a-f0-9]{64}$' OR p_operation_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Permission denied';
  END IF;
  SELECT cap_hash INTO v_cap_hash FROM eclipsay_auth_private.recovery_gate WHERE singleton;
  IF v_cap_hash IS NULL OR v_cap_hash IS DISTINCT FROM encode(sha256(convert_to(p_proof, 'UTF8')), 'hex') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Permission denied';
  END IF;
  -- Establish the barrier BEFORE any irreversible provider password reset.
  -- Every session opener also takes this epoch lock, so an earlier login
  -- either exists and is revoked here or sees a stale epoch/recovery barrier.
  UPDATE eclipsay_auth_private.epoch SET generation = generation + 1
    WHERE singleton RETURNING generation INTO STRICT v_generation;
  INSERT INTO eclipsay_auth_private.recovery_barriers (email_hash, operation_id, blocked_until)
    VALUES (p_email_hash, p_operation_id, clock_timestamp() + interval '5 minutes')
    ON CONFLICT (email_hash) DO UPDATE SET operation_id = EXCLUDED.operation_id,
      blocked_until = EXCLUDED.blocked_until;
  UPDATE eclipsay_auth_private.sessions SET status = 'revoked', sealed_state = '',
    version = version + 1, lease_id = NULL, lease_until = NULL
    WHERE owner_email_hash = p_email_hash AND status NOT IN ('revoked', 'reauth');
  -- Do not reveal whether any account or matching session exists.
  RETURN jsonb_build_object('status', 'revoked', 'generation', v_generation);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_auth_recover_finish(
  p_email_hash text, p_proof text, p_operation_id uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_role text := eclipsay_auth_private.request_role();
  v_cap_hash text; v_generation bigint; v_operation_id uuid;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('anon', 'authenticated')
    OR p_email_hash IS NULL OR p_email_hash !~ '^[a-f0-9]{64}$'
    OR p_proof IS NULL OR p_proof !~ '^[a-f0-9]{64}$' OR p_operation_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Permission denied';
  END IF;
  SELECT cap_hash INTO v_cap_hash FROM eclipsay_auth_private.recovery_gate WHERE singleton;
  IF v_cap_hash IS NULL OR v_cap_hash IS DISTINCT FROM encode(sha256(convert_to(p_proof, 'UTF8')), 'hex') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Permission denied';
  END IF;
  UPDATE eclipsay_auth_private.epoch SET generation = generation + 1
    WHERE singleton RETURNING generation INTO STRICT v_generation;
  SELECT operation_id INTO v_operation_id FROM eclipsay_auth_private.recovery_barriers
    WHERE email_hash = p_email_hash FOR UPDATE;
  IF NOT FOUND OR v_operation_id IS DISTINCT FROM p_operation_id THEN
    -- An earlier reset task must not unlock a newer recovery operation.
    RETURN jsonb_build_object('status', 'conflict');
  END IF;
  UPDATE eclipsay_auth_private.recovery_barriers SET blocked_until = clock_timestamp()
    WHERE email_hash = p_email_hash AND operation_id = p_operation_id;
  -- Epoch increment also rejects old-password logins begun during recovery.
  RETURN jsonb_build_object('status', 'finished', 'generation', v_generation);
END;
$$;

REVOKE ALL ON FUNCTION public.eclipsay_auth_epoch(),
  public.eclipsay_auth_open(uuid,text,text,timestamptz,bigint,text),
  public.eclipsay_auth_read(uuid,text), public.eclipsay_auth_claim(uuid,text,bigint,uuid),
  public.eclipsay_auth_finish(uuid,text,bigint,uuid,text),
  public.eclipsay_auth_revoke(uuid,text),
  public.eclipsay_auth_recover_begin(text,text,uuid), public.eclipsay_auth_recover_finish(text,text,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_auth_epoch(), public.eclipsay_auth_read(uuid,text),
  public.eclipsay_auth_claim(uuid,text,bigint,uuid), public.eclipsay_auth_finish(uuid,text,bigint,uuid,text),
  public.eclipsay_auth_revoke(uuid,text), public.eclipsay_auth_recover_begin(text,text,uuid),
  public.eclipsay_auth_recover_finish(text,text,uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_auth_open(uuid,text,text,timestamptz,bigint,text) TO authenticated;

COMMIT;

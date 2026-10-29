-- The migration runner supplies transaction, advisory lock and hash ledger.
-- This private ledger supports authenticated users AND server-issued guests.
-- No provider-profile FK is appropriate. Only server purpose capability RPCs
-- may mutate it; JWT role/EXECUTE alone never authorizes a quota transition.
CREATE SCHEMA IF NOT EXISTS eclipsay_quota_private;
REVOKE ALL ON SCHEMA eclipsay_quota_private FROM PUBLIC,anon,authenticated;

CREATE TABLE IF NOT EXISTS eclipsay_quota_private.gate (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  cap_hash text NOT NULL CHECK(cap_hash ~ '^[a-f0-9]{64}$')
);
-- Provision cap_hash separately as SHA256(HMAC(cookie key, quota purpose)).
-- An absent gate fails closed; migrations never overwrite deployed secrets.
CREATE TABLE IF NOT EXISTS eclipsay_quota_private.policies (
  kind text PRIMARY KEY CHECK(kind IN ('model','asr','soe')),
  user_daily integer NOT NULL CHECK(user_daily BETWEEN 0 AND 1000000),
  guest_daily integer NOT NULL CHECK(guest_daily BETWEEN 0 AND 1000000),
  global_daily integer NOT NULL CHECK(global_daily BETWEEN 0 AND 1000000)
);
INSERT INTO eclipsay_quota_private.policies(kind,user_daily,guest_daily,global_daily)
  VALUES('model',30,5,200),('asr',20,3,100),('soe',10,2,100) ON CONFLICT(kind) DO NOTHING;

CREATE TABLE IF NOT EXISTS eclipsay_quota_private.buckets (
  kind text NOT NULL REFERENCES eclipsay_quota_private.policies(kind),
  quota_day date NOT NULL,
  scope text NOT NULL CHECK(scope IN ('user','guest','global')),
  actor_hash text NOT NULL CHECK(actor_hash ~ '^[a-f0-9]{64}$'),
  used integer NOT NULL DEFAULT 0 CHECK(used BETWEEN 0 AND 1000000),
  PRIMARY KEY(kind,quota_day,scope,actor_hash)
);
CREATE TABLE IF NOT EXISTS eclipsay_quota_private.operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_kind text NOT NULL CHECK(actor_kind IN ('user','guest')),
  actor_hash text NOT NULL CHECK(actor_hash ~ '^[a-f0-9]{64}$'),
  kind text NOT NULL REFERENCES eclipsay_quota_private.policies(kind),
  key_hash text NOT NULL CHECK(key_hash ~ '^[a-f0-9]{64}$'),
  request_digest text NOT NULL CHECK(request_digest ~ '^[a-f0-9]{64}$'),
  units integer NOT NULL CHECK(units BETWEEN 1 AND 16),
  quota_day date NOT NULL,
  state text NOT NULL CHECK(state IN ('reserved','running','succeeded','unknown','released')),
  lease_id uuid NOT NULL,
  lease_until timestamptz,
  sealed_result text CHECK(sealed_result IS NULL OR octet_length(sealed_result)<=2097152),
  cache_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(actor_kind,actor_hash,kind,key_hash),
  CHECK((state IN ('reserved','running') AND lease_until IS NOT NULL) OR state NOT IN ('reserved','running')),
  CHECK((state='succeeded' AND cache_expires_at IS NOT NULL) OR (state<>'succeeded' AND sealed_result IS NULL AND cache_expires_at IS NULL))
);
CREATE INDEX IF NOT EXISTS eclipsay_quota_operation_recovery_idx
  ON eclipsay_quota_private.operations(state,lease_until) WHERE state IN ('reserved','running');
CREATE INDEX IF NOT EXISTS eclipsay_quota_operation_cache_idx
  ON eclipsay_quota_private.operations(cache_expires_at) WHERE sealed_result IS NOT NULL;
ALTER TABLE eclipsay_quota_private.gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE eclipsay_quota_private.policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE eclipsay_quota_private.buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE eclipsay_quota_private.operations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA eclipsay_quota_private FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION eclipsay_quota_private.require_capability(p_proof text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_role text; v_hash text;
BEGIN
  BEGIN
    v_role := NULLIF(current_setting('request.jwt.claims',true),'')::jsonb->>'role';
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Quota authorization required';
  END;
  IF v_role IS NULL OR v_role NOT IN ('anon','authenticated') OR p_proof IS NULL OR p_proof !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Quota authorization required';
  END IF;
  -- One short gate-row lock serializes two-bucket transactions and recovery.
  -- It contains no external work and avoids opposite-order bucket deadlocks.
  SELECT cap_hash INTO v_hash FROM eclipsay_quota_private.gate WHERE singleton FOR UPDATE;
  IF v_hash IS NULL OR v_hash IS DISTINCT FROM encode(sha256(convert_to(p_proof,'UTF8')),'hex') THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Quota authorization required';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION eclipsay_quota_private.refund(p_row eclipsay_quota_private.operations)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  UPDATE eclipsay_quota_private.buckets SET used=used-p_row.units
    WHERE kind=p_row.kind AND quota_day=p_row.quota_day AND scope=p_row.actor_kind AND actor_hash=p_row.actor_hash AND used>=p_row.units;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='XX000',MESSAGE='Quota accounting unavailable'; END IF;
  UPDATE eclipsay_quota_private.buckets SET used=used-p_row.units
    WHERE kind=p_row.kind AND quota_day=p_row.quota_day AND scope='global' AND actor_hash=repeat('0',64) AND used>=p_row.units;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='XX000',MESSAGE='Quota accounting unavailable'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION eclipsay_quota_private.recover_due()
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE v_row eclipsay_quota_private.operations; v_released integer:=0; v_unknown integer:=0; v_cleared integer:=0; v_now timestamptz:=clock_timestamp();
BEGIN
  -- Called only after require_capability acquired the gate. No public grants.
  FOR v_row IN SELECT * FROM eclipsay_quota_private.operations WHERE state='reserved' AND lease_until<=v_now ORDER BY id LOOP
    PERFORM eclipsay_quota_private.refund(v_row);
    UPDATE eclipsay_quota_private.operations SET state='released',lease_until=NULL,updated_at=v_now WHERE id=v_row.id;
    v_released:=v_released+1;
  END LOOP;
  UPDATE eclipsay_quota_private.operations SET state='unknown',lease_until=NULL,updated_at=v_now WHERE state='running' AND lease_until<=v_now;
  GET DIAGNOSTICS v_unknown=ROW_COUNT;
  -- Retain digest/key/state indefinitely: cache expiry must never reopen a
  -- previously executed request, even on a different quota day.
  UPDATE eclipsay_quota_private.operations SET sealed_result=NULL,updated_at=v_now
    WHERE state='succeeded' AND sealed_result IS NOT NULL AND cache_expires_at<=v_now;
  GET DIAGNOSTICS v_cleared=ROW_COUNT;
  RETURN jsonb_build_object('status','ok','released',v_released,'unknown',v_unknown,'cleared',v_cleared);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_quota_reserve(
  p_proof text,p_actor_kind text,p_actor_hash text,p_kind text,p_key_hash text,p_request_digest text,p_units integer,p_lease_id uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_row eclipsay_quota_private.operations; v_policy eclipsay_quota_private.policies;
  v_day date; v_actor_used integer; v_global_used integer; v_limit integer; v_now timestamptz;
BEGIN
  PERFORM eclipsay_quota_private.require_capability(p_proof);
  IF p_actor_kind IS NULL OR p_actor_kind NOT IN ('user','guest') OR p_kind IS NULL OR p_kind NOT IN ('model','asr','soe')
    OR p_actor_hash IS NULL OR p_actor_hash !~ '^[a-f0-9]{64}$' OR p_key_hash IS NULL OR p_key_hash !~ '^[a-f0-9]{64}$'
    OR p_request_digest IS NULL OR p_request_digest !~ '^[a-f0-9]{64}$' OR p_units IS NULL OR p_units NOT BETWEEN 1 AND 16 OR p_lease_id IS NULL THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  PERFORM eclipsay_quota_private.recover_due();
  v_now:=clock_timestamp(); v_day:=(v_now AT TIME ZONE 'Asia/Shanghai')::date;
  SELECT * INTO v_row FROM eclipsay_quota_private.operations
    WHERE actor_kind=p_actor_kind AND actor_hash=p_actor_hash AND kind=p_kind AND key_hash=p_key_hash;
  IF FOUND THEN
    IF v_row.request_digest<>p_request_digest OR v_row.units<>p_units THEN RETURN jsonb_build_object('status','conflict'); END IF;
    IF v_row.state='succeeded' THEN
      IF v_row.sealed_result IS NULL OR v_row.cache_expires_at<=v_now THEN RETURN jsonb_build_object('status','expired','id',v_row.id); END IF;
      RETURN jsonb_build_object('status','cached','id',v_row.id,'sealed_result',v_row.sealed_result);
    ELSIF v_row.state='unknown' THEN RETURN jsonb_build_object('status','unknown','id',v_row.id);
    ELSIF v_row.state IN ('reserved','running') THEN RETURN jsonb_build_object('status','busy','id',v_row.id);
    END IF;
  END IF;
  SELECT * INTO v_policy FROM eclipsay_quota_private.policies WHERE kind=p_kind;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','unavailable'); END IF;
  v_limit:=CASE WHEN p_actor_kind='user' THEN v_policy.user_daily ELSE v_policy.guest_daily END;
  INSERT INTO eclipsay_quota_private.buckets(kind,quota_day,scope,actor_hash)
    VALUES(p_kind,v_day,p_actor_kind,p_actor_hash),(p_kind,v_day,'global',repeat('0',64)) ON CONFLICT DO NOTHING;
  SELECT used INTO v_actor_used FROM eclipsay_quota_private.buckets WHERE kind=p_kind AND quota_day=v_day AND scope=p_actor_kind AND actor_hash=p_actor_hash;
  SELECT used INTO v_global_used FROM eclipsay_quota_private.buckets WHERE kind=p_kind AND quota_day=v_day AND scope='global' AND actor_hash=repeat('0',64);
  IF v_actor_used+p_units>v_limit OR v_global_used+p_units>v_policy.global_daily THEN RETURN jsonb_build_object('status','limited'); END IF;
  UPDATE eclipsay_quota_private.buckets SET used=used+p_units WHERE kind=p_kind AND quota_day=v_day
    AND ((scope=p_actor_kind AND actor_hash=p_actor_hash) OR (scope='global' AND actor_hash=repeat('0',64)));
  IF v_row.id IS NULL THEN
    INSERT INTO eclipsay_quota_private.operations(actor_kind,actor_hash,kind,key_hash,request_digest,units,quota_day,state,lease_id,lease_until)
      VALUES(p_actor_kind,p_actor_hash,p_kind,p_key_hash,p_request_digest,p_units,v_day,'reserved',p_lease_id,v_now+interval '60 seconds') RETURNING * INTO v_row;
  ELSE
    UPDATE eclipsay_quota_private.operations SET state='reserved',quota_day=v_day,lease_id=p_lease_id,lease_until=v_now+interval '60 seconds',updated_at=v_now
      WHERE id=v_row.id RETURNING * INTO v_row;
  END IF;
  RETURN jsonb_build_object('status','reserved','id',v_row.id,'lease_until',v_row.lease_until);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_quota_start(p_proof text,p_id uuid,p_lease_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_row eclipsay_quota_private.operations; v_now timestamptz;
BEGIN
  PERFORM eclipsay_quota_private.require_capability(p_proof);
  IF p_id IS NULL OR p_lease_id IS NULL THEN RETURN jsonb_build_object('status','invalid'); END IF;
  PERFORM eclipsay_quota_private.recover_due(); v_now:=clock_timestamp();
  SELECT * INTO v_row FROM eclipsay_quota_private.operations WHERE id=p_id;
  IF NOT FOUND OR v_row.lease_id IS DISTINCT FROM p_lease_id THEN RETURN jsonb_build_object('status','missing'); END IF;
  IF v_row.state='unknown' THEN RETURN jsonb_build_object('status','unknown'); END IF;
  IF v_row.state<>'reserved' OR v_row.lease_until<=v_now THEN RETURN jsonb_build_object('status','conflict'); END IF;
  UPDATE eclipsay_quota_private.operations SET state='running',lease_until=v_now+interval '180 seconds',updated_at=v_now WHERE id=p_id RETURNING * INTO v_row;
  RETURN jsonb_build_object('status','running','id',v_row.id,'lease_until',v_row.lease_until);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_quota_finish(p_proof text,p_id uuid,p_lease_id uuid,p_result text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_row eclipsay_quota_private.operations; v_now timestamptz;
BEGIN
  PERFORM eclipsay_quota_private.require_capability(p_proof);
  IF p_id IS NULL OR p_lease_id IS NULL OR p_result IS NULL OR p_result !~ '^[A-Za-z0-9_-]+$'
    OR octet_length(p_result) NOT BETWEEN 40 AND 2097152 THEN RETURN jsonb_build_object('status','invalid'); END IF;
  PERFORM eclipsay_quota_private.recover_due(); v_now:=clock_timestamp();
  SELECT * INTO v_row FROM eclipsay_quota_private.operations WHERE id=p_id;
  IF NOT FOUND OR v_row.lease_id IS DISTINCT FROM p_lease_id THEN RETURN jsonb_build_object('status','missing'); END IF;
  IF v_row.state='succeeded' THEN RETURN jsonb_build_object('status','succeeded','id',p_id); END IF;
  IF v_row.state='unknown' THEN RETURN jsonb_build_object('status','unknown','id',p_id); END IF;
  IF v_row.state<>'running' OR v_row.lease_until<=v_now THEN RETURN jsonb_build_object('status','conflict'); END IF;
  UPDATE eclipsay_quota_private.operations SET state='succeeded',sealed_result=p_result,cache_expires_at=v_now+interval '24 hours',lease_until=NULL,updated_at=v_now WHERE id=p_id;
  RETURN jsonb_build_object('status','succeeded','id',p_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_quota_unknown(p_proof text,p_id uuid,p_lease_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_row eclipsay_quota_private.operations;
BEGIN
  PERFORM eclipsay_quota_private.require_capability(p_proof);
  IF p_id IS NULL OR p_lease_id IS NULL THEN RETURN jsonb_build_object('status','invalid'); END IF;
  SELECT * INTO v_row FROM eclipsay_quota_private.operations WHERE id=p_id;
  IF NOT FOUND OR v_row.lease_id IS DISTINCT FROM p_lease_id THEN RETURN jsonb_build_object('status','missing'); END IF;
  IF v_row.state='running' THEN
    UPDATE eclipsay_quota_private.operations SET state='unknown',lease_until=NULL,updated_at=clock_timestamp() WHERE id=p_id;
  END IF;
  RETURN jsonb_build_object('status',CASE WHEN v_row.state IN ('running','unknown') THEN 'unknown' ELSE 'conflict' END);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_quota_release(p_proof text,p_id uuid,p_lease_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_row eclipsay_quota_private.operations;
BEGIN
  PERFORM eclipsay_quota_private.require_capability(p_proof);
  IF p_id IS NULL OR p_lease_id IS NULL THEN RETURN jsonb_build_object('status','invalid'); END IF;
  PERFORM eclipsay_quota_private.recover_due();
  SELECT * INTO v_row FROM eclipsay_quota_private.operations WHERE id=p_id;
  IF NOT FOUND OR v_row.lease_id IS DISTINCT FROM p_lease_id THEN RETURN jsonb_build_object('status','missing'); END IF;
  IF v_row.state='released' THEN RETURN jsonb_build_object('status','released'); END IF;
  -- The server may release running only if it proves NO external call ran.
  -- Generic upstream errors never use this endpoint; they become unknown.
  IF v_row.state NOT IN ('reserved','running') THEN RETURN jsonb_build_object('status','conflict'); END IF;
  PERFORM eclipsay_quota_private.refund(v_row);
  UPDATE eclipsay_quota_private.operations SET state='released',lease_until=NULL,updated_at=clock_timestamp() WHERE id=p_id;
  RETURN jsonb_build_object('status','released');
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_quota_recover(p_proof text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM eclipsay_quota_private.require_capability(p_proof);
  RETURN eclipsay_quota_private.recover_due();
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA eclipsay_quota_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.eclipsay_quota_reserve(text,text,text,text,text,text,integer,uuid),
  public.eclipsay_quota_start(text,uuid,uuid),public.eclipsay_quota_finish(text,uuid,uuid,text),
  public.eclipsay_quota_unknown(text,uuid,uuid),public.eclipsay_quota_release(text,uuid,uuid),
  public.eclipsay_quota_recover(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_quota_reserve(text,text,text,text,text,text,integer,uuid),
  public.eclipsay_quota_start(text,uuid,uuid),public.eclipsay_quota_finish(text,uuid,uuid,text),
  public.eclipsay_quota_unknown(text,uuid,uuid),public.eclipsay_quota_release(text,uuid,uuid),
  public.eclipsay_quota_recover(text) TO anon,authenticated;

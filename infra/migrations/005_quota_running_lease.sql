-- 004 is already applied and immutable. Keep a bounded 15-minute running
-- lease for the existing 600-second WAV path (up to 12 sequential 45s calls).
-- A crashed/expired running batch still becomes unknown and never replays.
-- The migration runner supplies the transaction, lock and hash ledger.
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
  UPDATE eclipsay_quota_private.operations SET state='running',lease_until=v_now+interval '900 seconds',updated_at=v_now WHERE id=p_id RETURNING * INTO v_row;
  RETURN jsonb_build_object('status','running','id',v_row.id,'lease_until',v_row.lease_until);
END;
$$;
REVOKE ALL ON FUNCTION public.eclipsay_quota_start(text,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_quota_start(text,uuid,uuid) TO anon,authenticated;

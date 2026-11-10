-- Account-owner data controls. Account credentials remain owned by CloudBase;
-- these functions export or erase only EclipSay learning data for auth.uid().

CREATE OR REPLACE FUNCTION public.eclipsay_data_account_export()
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner();
BEGIN
  RETURN jsonb_build_object(
    'status','ok',
    'data',jsonb_build_object(
      'schemaVersion',1,
      'exportedAt',clock_timestamp(),
      'profile',(SELECT to_jsonb(p) FROM eclipsay_data.profiles p WHERE p.owner_id=v_owner),
      'trainingProfiles',COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at,p.id)
        FROM eclipsay_data.training_profiles p WHERE p.owner_id=v_owner),'[]'::jsonb),
      'sourceFragments',COALESCE((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.created_at,f.id)
        FROM eclipsay_data.source_fragments f WHERE f.owner_id=v_owner),'[]'::jsonb),
      'trainingSessions',COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.created_at,s.id)
        FROM eclipsay_data.training_sessions s WHERE s.owner_id=v_owner),'[]'::jsonb),
      'turns',COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at,t.id)
        FROM eclipsay_data.turns t WHERE t.owner_id=v_owner),'[]'::jsonb),
      'evaluations',COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.created_at,e.id)
        FROM eclipsay_data.evaluations e WHERE e.owner_id=v_owner),'[]'::jsonb),
      'activityEvents',COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.created_at,e.id)
        FROM eclipsay_data.product_events e WHERE e.owner_id=v_owner),'[]'::jsonb)
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_data_account_purge(p_confirmation text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_owner text := eclipsay_data.require_owner();
  v_profile_exists boolean;
  v_profiles integer;
  v_sessions integer;
  v_turns integer;
  v_evaluations integer;
BEGIN
  IF p_confirmation IS DISTINCT FROM 'DELETE_MY_LEARNING_DATA' THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid data deletion confirmation';
  END IF;
  SELECT EXISTS(SELECT 1 FROM eclipsay_data.profiles WHERE owner_id=v_owner) INTO v_profile_exists;
  SELECT count(*) INTO v_profiles FROM eclipsay_data.training_profiles WHERE owner_id=v_owner;
  SELECT count(*) INTO v_sessions FROM eclipsay_data.training_sessions WHERE owner_id=v_owner;
  SELECT count(*) INTO v_turns FROM eclipsay_data.turns WHERE owner_id=v_owner;
  SELECT count(*) INTO v_evaluations FROM eclipsay_data.evaluations WHERE owner_id=v_owner;
  DELETE FROM eclipsay_data.profiles WHERE owner_id=v_owner;
  RETURN jsonb_build_object(
    'status','ok',
    'data',jsonb_build_object(
      'schemaVersion',1,
      'profileMatched',v_profile_exists,
      'trainingProfilesDeleted',v_profiles,
      'trainingSessionsDeleted',v_sessions,
      'turnsDeleted',v_turns,
      'evaluationsDeleted',v_evaluations,
      'credentialsDeleted',false
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.eclipsay_data_account_export(),
  public.eclipsay_data_account_purge(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_data_account_export(),
  public.eclipsay_data_account_purge(text) TO authenticated;

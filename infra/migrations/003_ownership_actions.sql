-- The runner supplies the transaction, lock and migration ledger.
-- Only authenticated callers receive these narrow INVOKER privileges.
-- CAS is guaranteed by the RPCs, not arbitrary direct DML. Direct DML still
-- enforces ownership, draft-only mutation, immutable fields and version bumps.
-- eclipsay_data must remain outside the REST-exposed schemas.

CREATE OR REPLACE FUNCTION eclipsay_data.valid_profile_arrays(p_education jsonb,p_experiences jsonb,p_skills jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT COALESCE(
    CASE WHEN jsonb_typeof(p_education)='array' THEN jsonb_array_length(p_education)<=100 AND octet_length(p_education::text)<=200000 ELSE false END
    AND CASE WHEN jsonb_typeof(p_experiences)='array' THEN jsonb_array_length(p_experiences)<=100 AND octet_length(p_experiences::text)<=200000 ELSE false END
    AND CASE WHEN jsonb_typeof(p_skills)='array' THEN jsonb_array_length(p_skills)<=100 AND octet_length(p_skills::text)<=64000 ELSE false END,false);
$$;

CREATE OR REPLACE FUNCTION eclipsay_data.guard_training_profile_write()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text;
BEGIN
  IF current_user='authenticated' THEN
    v_owner := eclipsay_data.require_owner();
    IF TG_OP='INSERT' THEN
      IF NEW.owner_id IS DISTINCT FROM v_owner OR NEW.status IS DISTINCT FROM 'draft' OR NEW.version IS DISTINCT FROM 1 THEN
        RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Invalid draft write';
      END IF;
    ELSE
      IF OLD.owner_id IS DISTINCT FROM v_owner THEN
        RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Invalid draft write';
      END IF;
      IF OLD.status IS DISTINCT FROM 'draft' THEN
        RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Draft required';
      END IF;
      IF TG_OP='UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
        OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.status IS DISTINCT FROM OLD.status
        OR NEW.version IS DISTINCT FROM OLD.version OR NEW.updated_at IS DISTINCT FROM OLD.updated_at) THEN
        RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Immutable draft field';
      END IF;
    END IF;
  END IF;
  IF TG_OP='UPDATE' THEN
    NEW.version := OLD.version+1;
    NEW.updated_at := clock_timestamp();
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS eclipsay_training_profile_write ON eclipsay_data.training_profiles;
CREATE TRIGGER eclipsay_training_profile_write BEFORE INSERT OR UPDATE OR DELETE ON eclipsay_data.training_profiles
  FOR EACH ROW EXECUTE FUNCTION eclipsay_data.guard_training_profile_write();

CREATE OR REPLACE FUNCTION eclipsay_data.guard_source_fragment_write()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text; v_parent uuid; v_status text;
BEGIN
  -- Administrative seed/cleanup and referential actions must remain possible.
  IF current_user<>'authenticated' THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  v_owner := eclipsay_data.require_owner();
  IF TG_OP='UPDATE' THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Fragment update forbidden';
  END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.owner_id IS DISTINCT FROM v_owner THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Invalid fragment write';
    END IF;
    v_parent := NEW.profile_id;
  ELSE
    IF OLD.owner_id IS DISTINCT FROM v_owner THEN
      RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Invalid fragment write';
    END IF;
    v_parent := OLD.profile_id;
  END IF;
  SELECT status INTO v_status FROM eclipsay_data.training_profiles
    WHERE owner_id=v_owner AND id=v_parent FOR UPDATE;
  IF NOT FOUND THEN
    -- A profile DELETE already removed its parent row before the FK cascade.
    -- Direct child DELETE cannot reach this branch with a valid immediate FK.
    IF TG_OP='DELETE' AND pg_trigger_depth()>1 THEN RETURN OLD; END IF;
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Invalid fragment parent';
  END IF;
  IF v_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Draft required';
  END IF;
  -- No version-column grant: the parent trigger owns the increment/timestamp.
  UPDATE eclipsay_data.training_profiles SET education=education WHERE owner_id=v_owner AND id=v_parent;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS eclipsay_source_fragment_write ON eclipsay_data.source_fragments;
CREATE TRIGGER eclipsay_source_fragment_write BEFORE INSERT OR UPDATE OR DELETE ON eclipsay_data.source_fragments
  FOR EACH ROW EXECUTE FUNCTION eclipsay_data.guard_source_fragment_write();

REVOKE ALL ON TABLE eclipsay_data.training_profiles,eclipsay_data.source_fragments FROM PUBLIC,anon,authenticated;
GRANT SELECT,DELETE ON TABLE eclipsay_data.training_profiles,eclipsay_data.source_fragments TO authenticated;
GRANT INSERT (owner_id,education,experiences,skills),UPDATE (education,experiences,skills)
  ON eclipsay_data.training_profiles TO authenticated;
GRANT INSERT (owner_id,profile_id,text,source_kind) ON eclipsay_data.source_fragments TO authenticated;

DROP POLICY IF EXISTS eclipsay_draft_insert ON eclipsay_data.training_profiles;
CREATE POLICY eclipsay_draft_insert ON eclipsay_data.training_profiles FOR INSERT TO authenticated
  WITH CHECK (owner_id=eclipsay_data.require_owner() AND status='draft' AND version=1);
DROP POLICY IF EXISTS eclipsay_draft_update ON eclipsay_data.training_profiles;
CREATE POLICY eclipsay_draft_update ON eclipsay_data.training_profiles FOR UPDATE TO authenticated
  USING (owner_id=eclipsay_data.require_owner()) WITH CHECK (owner_id=eclipsay_data.require_owner() AND status='draft');
DROP POLICY IF EXISTS eclipsay_draft_delete ON eclipsay_data.training_profiles;
CREATE POLICY eclipsay_draft_delete ON eclipsay_data.training_profiles FOR DELETE TO authenticated
  USING (owner_id=eclipsay_data.require_owner());
DROP POLICY IF EXISTS eclipsay_fragment_insert ON eclipsay_data.source_fragments;
CREATE POLICY eclipsay_fragment_insert ON eclipsay_data.source_fragments FOR INSERT TO authenticated
  WITH CHECK (owner_id=eclipsay_data.require_owner() AND EXISTS (SELECT 1 FROM eclipsay_data.training_profiles p
    WHERE p.owner_id=eclipsay_data.require_owner() AND p.id=profile_id AND p.status='draft'));
DROP POLICY IF EXISTS eclipsay_fragment_delete ON eclipsay_data.source_fragments;
CREATE POLICY eclipsay_fragment_delete ON eclipsay_data.source_fragments FOR DELETE TO authenticated
  USING (owner_id=eclipsay_data.require_owner());

CREATE INDEX IF NOT EXISTS eclipsay_source_fragments_parent_cursor_idx
  ON eclipsay_data.source_fragments(owner_id,profile_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS eclipsay_turns_parent_cursor_idx
  ON eclipsay_data.turns(owner_id,session_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS eclipsay_evaluations_parent_cursor_idx
  ON eclipsay_data.evaluations(owner_id,session_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS eclipsay_operations_parent_cursor_idx
  ON eclipsay_data.operations(owner_id,session_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS eclipsay_product_events_parent_cursor_idx
  ON eclipsay_data.product_events(owner_id,session_id,created_at DESC,id DESC);

CREATE OR REPLACE FUNCTION public.eclipsay_data_training_profile_create(p_education jsonb,p_experiences jsonb,p_skills jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner(); v_row eclipsay_data.training_profiles;
BEGIN
  IF NOT eclipsay_data.valid_profile_arrays(p_education,p_experiences,p_skills) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM eclipsay_data.profiles WHERE owner_id=v_owner) THEN
    RETURN jsonb_build_object('status','missing');
  END IF;
  INSERT INTO eclipsay_data.training_profiles(owner_id,education,experiences,skills)
    VALUES(v_owner,p_education,p_experiences,p_skills) RETURNING * INTO v_row;
  RETURN jsonb_build_object('status','ok','data',to_jsonb(v_row));
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_data_training_profile_patch(
  p_id uuid,p_expected_version bigint,p_education jsonb,p_experiences jsonb,p_skills jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner(); v_row eclipsay_data.training_profiles;
BEGIN
  IF p_id IS NULL THEN RETURN jsonb_build_object('status','invalid'); END IF;
  SELECT * INTO v_row FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','missing'); END IF;
  IF p_expected_version IS NULL OR p_expected_version<1 OR (p_education IS NULL AND p_experiences IS NULL AND p_skills IS NULL)
    OR NOT eclipsay_data.valid_profile_arrays(COALESCE(p_education,v_row.education),COALESCE(p_experiences,v_row.experiences),COALESCE(p_skills,v_row.skills)) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  IF v_row.status<>'draft' OR v_row.version<>p_expected_version THEN RETURN jsonb_build_object('status','conflict'); END IF;
  UPDATE eclipsay_data.training_profiles SET education=COALESCE(p_education,education),
    experiences=COALESCE(p_experiences,experiences),skills=COALESCE(p_skills,skills)
    WHERE owner_id=v_owner AND id=p_id RETURNING * INTO v_row;
  RETURN jsonb_build_object('status','ok','data',to_jsonb(v_row));
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_data_training_profile_delete(p_id uuid,p_expected_version bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner(); v_row eclipsay_data.training_profiles;
BEGIN
  IF p_id IS NULL THEN RETURN jsonb_build_object('status','invalid'); END IF;
  SELECT * INTO v_row FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','missing'); END IF;
  IF p_expected_version IS NULL OR p_expected_version<1 THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF v_row.status<>'draft' OR v_row.version<>p_expected_version THEN RETURN jsonb_build_object('status','conflict'); END IF;
  DELETE FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=p_id;
  RETURN jsonb_build_object('status','ok','id',p_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_data_source_fragment_create(
  p_profile_id uuid,p_expected_version bigint,p_text text,p_source_kind text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner(); v_parent eclipsay_data.training_profiles;
  v_row eclipsay_data.source_fragments; v_version bigint;
BEGIN
  IF p_profile_id IS NULL THEN RETURN jsonb_build_object('status','invalid'); END IF;
  SELECT * INTO v_parent FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=p_profile_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','missing'); END IF;
  IF p_expected_version IS NULL OR p_expected_version<1 OR p_text IS NULL OR char_length(btrim(p_text)) NOT BETWEEN 1 AND 20000
    OR p_source_kind IS NULL OR p_source_kind NOT IN ('uploaded','pasted','user_edited') THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  IF v_parent.status<>'draft' OR v_parent.version<>p_expected_version THEN RETURN jsonb_build_object('status','conflict'); END IF;
  INSERT INTO eclipsay_data.source_fragments(owner_id,profile_id,text,source_kind)
    VALUES(v_owner,p_profile_id,p_text,p_source_kind) RETURNING * INTO v_row;
  SELECT version INTO v_version FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=p_profile_id;
  RETURN jsonb_build_object('status','ok','data',to_jsonb(v_row),'parent_version',v_version);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_data_source_fragment_delete(p_profile_id uuid,p_id uuid,p_expected_version bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner(); v_parent eclipsay_data.training_profiles; v_version bigint;
BEGIN
  IF p_profile_id IS NULL OR p_id IS NULL THEN RETURN jsonb_build_object('status','invalid'); END IF;
  SELECT * INTO v_parent FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=p_profile_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','missing'); END IF;
  -- A wrong/foreign child never reveals the owned parent's version/status.
  -- The locked parent serializes approved child mutations. FOR UPDATE on the
  -- child would require granting a fragment UPDATE privilege we intentionally
  -- do not expose; the subsequent DELETE takes its row lock itself.
  PERFORM 1 FROM eclipsay_data.source_fragments WHERE owner_id=v_owner AND profile_id=p_profile_id AND id=p_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','missing'); END IF;
  IF p_expected_version IS NULL OR p_expected_version<1 THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF v_parent.status<>'draft' OR v_parent.version<>p_expected_version THEN RETURN jsonb_build_object('status','conflict'); END IF;
  DELETE FROM eclipsay_data.source_fragments WHERE owner_id=v_owner AND profile_id=p_profile_id AND id=p_id;
  SELECT version INTO v_version FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=p_profile_id;
  RETURN jsonb_build_object('status','ok','id',p_id,'parent_version',v_version);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_data_children(
  p_parent_resource text,p_parent_id uuid,p_resource text,p_limit integer,p_before_created_at timestamptz,p_before_id uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner(); v_items jsonb;
BEGIN
  IF p_parent_resource IS NULL OR p_resource IS NULL OR p_parent_id IS NULL
    OR NOT ((p_parent_resource='training_profiles' AND p_resource='source_fragments')
      OR (p_parent_resource='training_sessions' AND p_resource IN ('turns','evaluations','operations','product_events')))
    OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
    OR (p_before_created_at IS NULL)<>(p_before_id IS NULL)
    OR (p_before_created_at IS NOT NULL AND NOT isfinite(p_before_created_at)) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  IF p_parent_resource='training_profiles' THEN
    PERFORM 1 FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=p_parent_id;
  ELSE
    PERFORM 1 FROM eclipsay_data.training_sessions WHERE owner_id=v_owner AND id=p_parent_id;
  END IF;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','missing'); END IF;
  WITH candidates AS (
    SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'profile_id',t.profile_id,'source_kind',t.source_kind) AS item
      FROM eclipsay_data.source_fragments t WHERE p_resource='source_fragments' AND t.owner_id=v_owner AND t.profile_id=p_parent_id
    UNION ALL SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'session_id',t.session_id,'turn_index',t.turn_index,'updated_at',t.updated_at)
      FROM eclipsay_data.turns t WHERE p_resource='turns' AND t.owner_id=v_owner AND t.session_id=p_parent_id
    UNION ALL SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'session_id',t.session_id,'operation_id',t.operation_id,'status',t.status,'evaluation_version',t.evaluation_version,'rubric_version',t.rubric_version,'prompt_version',t.prompt_version,'model_version',t.model_version,'updated_at',t.updated_at)
      FROM eclipsay_data.evaluations t WHERE p_resource='evaluations' AND t.owner_id=v_owner AND t.session_id=p_parent_id
    UNION ALL SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'session_id',t.session_id,'kind',t.kind,'state',t.state,'reserved_at',t.reserved_at,'settled_at',t.settled_at)
      FROM eclipsay_data.operations t WHERE p_resource='operations' AND t.owner_id=v_owner AND t.session_id=p_parent_id
    UNION ALL SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'session_id',t.session_id,'evaluation_id',t.evaluation_id,'operation_id',t.operation_id,'training_profile_id',t.training_profile_id,'kind',t.kind,'occurred_at',t.occurred_at,'is_test',t.is_test)
      FROM eclipsay_data.product_events t WHERE p_resource='product_events' AND t.owner_id=v_owner AND t.session_id=p_parent_id
  ), page AS (
    SELECT * FROM candidates WHERE p_before_created_at IS NULL OR (created_at,id)<(p_before_created_at,p_before_id)
      ORDER BY created_at DESC,id DESC LIMIT p_limit
  )
  SELECT COALESCE(jsonb_agg(item ORDER BY created_at DESC,id DESC),'[]'::jsonb) INTO v_items FROM page;
  RETURN jsonb_build_object('status','ok','items',v_items);
END;
$$;

REVOKE ALL ON FUNCTION eclipsay_data.valid_profile_arrays(jsonb,jsonb,jsonb),
  eclipsay_data.guard_training_profile_write(),eclipsay_data.guard_source_fragment_write()
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION eclipsay_data.valid_profile_arrays(jsonb,jsonb,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.eclipsay_data_training_profile_create(jsonb,jsonb,jsonb),
  public.eclipsay_data_training_profile_patch(uuid,bigint,jsonb,jsonb,jsonb),
  public.eclipsay_data_training_profile_delete(uuid,bigint),
  public.eclipsay_data_source_fragment_create(uuid,bigint,text,text),
  public.eclipsay_data_source_fragment_delete(uuid,uuid,bigint),
  public.eclipsay_data_children(text,uuid,text,integer,timestamptz,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_data_training_profile_create(jsonb,jsonb,jsonb),
  public.eclipsay_data_training_profile_patch(uuid,bigint,jsonb,jsonb,jsonb),
  public.eclipsay_data_training_profile_delete(uuid,bigint),
  public.eclipsay_data_source_fragment_create(uuid,bigint,text,text),
  public.eclipsay_data_source_fragment_delete(uuid,uuid,bigint),
  public.eclipsay_data_children(text,uuid,text,integer,timestamptz,uuid) TO authenticated;

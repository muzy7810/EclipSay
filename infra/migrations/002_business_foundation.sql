-- The migration runner supplies one transaction, advisory lock and version/hash
-- ledger. Do not add BEGIN/COMMIT or reset existing rows here.
-- auth.users.id is bigint in the verified PG environment. The product identity
-- contract is text, so profiles is the business ownership root. Its rows are
-- created only from verified auth.uid(); deleting a provider user does not
-- automatically delete these business rows (lifecycle policy is a later task).
CREATE SCHEMA IF NOT EXISTS eclipsay_data;
REVOKE ALL ON SCHEMA eclipsay_data FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA eclipsay_data TO authenticated;

CREATE OR REPLACE FUNCTION eclipsay_data.require_owner()
RETURNS text LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_role text; v_owner text;
BEGIN
  BEGIN
    v_role := NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
    v_owner := NULLIF(auth.uid()::text, '');
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication required';
  END;
  IF v_role IS DISTINCT FROM 'authenticated' OR v_owner IS NULL OR length(v_owner) > 128 THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication required';
  END IF;
  RETURN v_owner;
END;
$$;
REVOKE ALL ON FUNCTION eclipsay_data.require_owner() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION eclipsay_data.require_owner() TO authenticated;

CREATE TABLE IF NOT EXISTS eclipsay_data.profiles (
  owner_id text PRIMARY KEY CHECK (length(owner_id) BETWEEN 1 AND 128),
  display_name text NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 64
    AND display_name !~ U&'[\0001-\001F\007F]'),
  leaderboard_opt_in boolean NOT NULL DEFAULT false,
  version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(created_at)),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(updated_at) AND updated_at >= created_at)
);

CREATE TABLE IF NOT EXISTS eclipsay_data.training_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL REFERENCES eclipsay_data.profiles(owner_id) ON DELETE CASCADE,
  version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','confirmed')),
  education jsonb NOT NULL DEFAULT '[]'::jsonb,
  experiences jsonb NOT NULL DEFAULT '[]'::jsonb,
  skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- The sources relation is materialized by source_fragments, not duplicated.
  created_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(created_at)),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(updated_at) AND updated_at >= created_at),
  UNIQUE (owner_id,id),
  CHECK (CASE WHEN jsonb_typeof(education) = 'array' THEN jsonb_array_length(education) <= 100 AND octet_length(education::text) <= 200000 ELSE false END),
  CHECK (CASE WHEN jsonb_typeof(experiences) = 'array' THEN jsonb_array_length(experiences) <= 100 AND octet_length(experiences::text) <= 200000 ELSE false END),
  CHECK (CASE WHEN jsonb_typeof(skills) = 'array' THEN jsonb_array_length(skills) <= 100 AND octet_length(skills::text) <= 64000 ELSE false END)
);

CREATE TABLE IF NOT EXISTS eclipsay_data.source_fragments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL REFERENCES eclipsay_data.profiles(owner_id) ON DELETE CASCADE,
  profile_id uuid NOT NULL,
  text text NOT NULL CHECK (char_length(btrim(text)) BETWEEN 1 AND 20000),
  source_kind text NOT NULL CHECK (source_kind IN ('uploaded','pasted','user_edited')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(created_at)),
  UNIQUE (owner_id,id),
  FOREIGN KEY (owner_id,profile_id) REFERENCES eclipsay_data.training_profiles(owner_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS eclipsay_data.training_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL REFERENCES eclipsay_data.profiles(owner_id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('impromptu','concept','defense','speech','ielts')),
  training_language text NOT NULL CHECK (training_language IN ('zh','en')),
  difficulty text NOT NULL CHECK (difficulty IN ('简单','普通','困难')),
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  version bigint NOT NULL DEFAULT 1 CHECK (version >= 1),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(started_at)),
  completed_at timestamptz CHECK (completed_at IS NULL OR isfinite(completed_at)),
  confirmed_profile_id uuid,
  retry_of_session_id uuid,
  background_snapshot jsonb CHECK (background_snapshot IS NULL OR (jsonb_typeof(background_snapshot) = 'object' AND octet_length(background_snapshot::text) <= 200000)),
  job_description text CHECK (job_description IS NULL OR char_length(job_description) <= 10000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(created_at)),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(updated_at) AND updated_at >= created_at),
  UNIQUE (owner_id,id),
  FOREIGN KEY (owner_id,confirmed_profile_id) REFERENCES eclipsay_data.training_profiles(owner_id,id) ON DELETE SET NULL (confirmed_profile_id),
  FOREIGN KEY (owner_id,retry_of_session_id) REFERENCES eclipsay_data.training_sessions(owner_id,id) ON DELETE SET NULL (retry_of_session_id),
  CHECK (retry_of_session_id IS NULL OR retry_of_session_id <> id),
  CHECK ((status = 'completed' AND completed_at IS NOT NULL AND completed_at >= started_at)
    OR (status = 'in_progress' AND completed_at IS NULL)),
  CHECK (mode <> 'ielts' OR training_language = 'en')
);

CREATE TABLE IF NOT EXISTS eclipsay_data.operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL REFERENCES eclipsay_data.profiles(owner_id) ON DELETE CASCADE,
  session_id uuid,
  kind text NOT NULL CHECK (char_length(kind) BETWEEN 1 AND 64),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9._:-]{1,128}$'),
  request_digest text NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  state text NOT NULL DEFAULT 'reserved' CHECK (state IN ('reserved','running','succeeded','failed','unknown','released')),
  reserved_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(reserved_at)),
  settled_at timestamptz CHECK (settled_at IS NULL OR (isfinite(settled_at) AND settled_at >= reserved_at)),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(created_at)),
  UNIQUE (owner_id,id), UNIQUE (owner_id,session_id,id), UNIQUE (owner_id,idempotency_key),
  FOREIGN KEY (owner_id,session_id) REFERENCES eclipsay_data.training_sessions(owner_id,id) ON DELETE CASCADE,
  CHECK ((state IN ('succeeded','failed','released') AND settled_at IS NOT NULL)
    OR (state IN ('reserved','running','unknown') AND settled_at IS NULL))
);

CREATE TABLE IF NOT EXISTS eclipsay_data.turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL REFERENCES eclipsay_data.profiles(owner_id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  turn_index integer NOT NULL CHECK (turn_index BETWEEN 0 AND 99),
  question text NOT NULL CHECK (char_length(btrim(question)) BETWEEN 1 AND 10000),
  confirmed_answer text NOT NULL CHECK (char_length(btrim(confirmed_answer)) BETWEEN 1 AND 20000),
  question_source text NOT NULL CHECK (char_length(question_source) BETWEEN 1 AND 64),
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (CASE WHEN jsonb_typeof(evidence_refs) = 'array' THEN jsonb_array_length(evidence_refs) <= 100 AND octet_length(evidence_refs::text) <= 64000 ELSE false END),
  delivery_observation jsonb CHECK (delivery_observation IS NULL OR (jsonb_typeof(delivery_observation) = 'object' AND octet_length(delivery_observation::text) <= 64000)),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(created_at)),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(updated_at) AND updated_at >= created_at),
  UNIQUE (owner_id,id), UNIQUE (session_id,turn_index),
  FOREIGN KEY (owner_id,session_id) REFERENCES eclipsay_data.training_sessions(owner_id,id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS eclipsay_data.evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL REFERENCES eclipsay_data.profiles(owner_id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  operation_id uuid,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed')),
  evaluation_version integer NOT NULL DEFAULT 1 CHECK (evaluation_version >= 1),
  rubric_version text NOT NULL CHECK (char_length(rubric_version) BETWEEN 1 AND 64),
  prompt_version text NOT NULL CHECK (char_length(prompt_version) BETWEEN 1 AND 64),
  model_version text NOT NULL CHECK (char_length(model_version) BETWEEN 1 AND 128),
  result jsonb CHECK (result IS NULL OR (jsonb_typeof(result) = 'object' AND octet_length(result::text) <= 1000000)),
  error_code text CHECK (error_code IS NULL OR error_code ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(created_at)),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(updated_at) AND updated_at >= created_at),
  UNIQUE (owner_id,id), UNIQUE (owner_id,session_id,id), UNIQUE (owner_id,session_id,evaluation_version),
  FOREIGN KEY (owner_id,session_id) REFERENCES eclipsay_data.training_sessions(owner_id,id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id,session_id,operation_id) REFERENCES eclipsay_data.operations(owner_id,session_id,id) ON DELETE SET NULL (operation_id),
  CHECK ((status = 'succeeded' AND result IS NOT NULL AND error_code IS NULL)
    OR (status = 'pending' AND result IS NULL AND error_code IS NULL)
    OR (status = 'failed' AND result IS NULL AND error_code IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS eclipsay_data.product_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL REFERENCES eclipsay_data.profiles(owner_id) ON DELETE CASCADE,
  session_id uuid,
  evaluation_id uuid,
  operation_id uuid,
  training_profile_id uuid,
  kind text NOT NULL CHECK (kind IN ('session_started','answer_confirmed','session_completed','evaluation_succeeded','evaluation_failed','retry_started','profile_confirmed','leaderboard_joined','leaderboard_left')),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(occurred_at)),
  is_test boolean NOT NULL DEFAULT false,
  -- No raw answer, resume, recording or arbitrary payload column is provided.
  created_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK (isfinite(created_at)),
  UNIQUE (owner_id,id),
  FOREIGN KEY (owner_id,session_id) REFERENCES eclipsay_data.training_sessions(owner_id,id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id,session_id,evaluation_id) REFERENCES eclipsay_data.evaluations(owner_id,session_id,id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id,operation_id) REFERENCES eclipsay_data.operations(owner_id,id) ON DELETE SET NULL (operation_id),
  FOREIGN KEY (owner_id,session_id,operation_id) REFERENCES eclipsay_data.operations(owner_id,session_id,id) ON DELETE SET NULL (operation_id),
  FOREIGN KEY (owner_id,training_profile_id) REFERENCES eclipsay_data.training_profiles(owner_id,id) ON DELETE SET NULL (training_profile_id),
  CHECK (evaluation_id IS NULL OR session_id IS NOT NULL),
  CHECK (kind NOT IN ('session_started','answer_confirmed','session_completed','evaluation_succeeded','evaluation_failed','retry_started') OR session_id IS NOT NULL)
);

CREATE OR REPLACE FUNCTION eclipsay_data.guard_profile_update()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Immutable profile identity';
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS eclipsay_profile_update ON eclipsay_data.profiles;
CREATE TRIGGER eclipsay_profile_update BEFORE UPDATE ON eclipsay_data.profiles
  FOR EACH ROW EXECUTE FUNCTION eclipsay_data.guard_profile_update();

CREATE OR REPLACE FUNCTION eclipsay_data.guard_successful_evaluation()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  -- A deleted operation may clear only its optional link; the score cache,
  -- owner, session and rubric/prompt/model versions must remain immutable.
  IF OLD.status = 'succeeded' AND (to_jsonb(NEW) - 'operation_id') IS DISTINCT FROM (to_jsonb(OLD) - 'operation_id') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Successful evaluation is immutable';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS eclipsay_evaluation_immutable ON eclipsay_data.evaluations;
CREATE TRIGGER eclipsay_evaluation_immutable BEFORE UPDATE ON eclipsay_data.evaluations
  FOR EACH ROW EXECUTE FUNCTION eclipsay_data.guard_successful_evaluation();
REVOKE ALL ON FUNCTION eclipsay_data.guard_profile_update(), eclipsay_data.guard_successful_evaluation()
  FROM PUBLIC, anon, authenticated;

DO $$
DECLARE v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['profiles','training_profiles','source_fragments','training_sessions','turns','evaluations','operations','product_events'] LOOP
    EXECUTE format('ALTER TABLE eclipsay_data.%I ENABLE ROW LEVEL SECURITY',v_table);
    EXECUTE format('REVOKE ALL ON TABLE eclipsay_data.%I FROM PUBLIC, anon, authenticated',v_table);
    EXECUTE format('GRANT SELECT ON TABLE eclipsay_data.%I TO authenticated',v_table);
    EXECUTE format('DROP POLICY IF EXISTS eclipsay_owner_read ON eclipsay_data.%I',v_table);
    EXECUTE format('CREATE POLICY eclipsay_owner_read ON eclipsay_data.%I FOR SELECT TO authenticated USING (owner_id = eclipsay_data.require_owner())',v_table);
    IF v_table <> 'profiles' THEN
      EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON eclipsay_data.%I (owner_id,created_at DESC,id DESC)', 'eclipsay_' || v_table || '_owner_cursor_idx',v_table);
    END IF;
  END LOOP;
END;
$$;
GRANT INSERT (owner_id,display_name), UPDATE (display_name,leaderboard_opt_in) ON eclipsay_data.profiles TO authenticated;
DROP POLICY IF EXISTS eclipsay_profile_insert ON eclipsay_data.profiles;
CREATE POLICY eclipsay_profile_insert ON eclipsay_data.profiles FOR INSERT TO authenticated
  WITH CHECK (owner_id = eclipsay_data.require_owner());
DROP POLICY IF EXISTS eclipsay_profile_update ON eclipsay_data.profiles;
CREATE POLICY eclipsay_profile_update ON eclipsay_data.profiles FOR UPDATE TO authenticated
  USING (owner_id = eclipsay_data.require_owner()) WITH CHECK (owner_id = eclipsay_data.require_owner());

CREATE OR REPLACE FUNCTION public.eclipsay_data_profile_ensure(p_display_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner(); v_row eclipsay_data.profiles;
BEGIN
  IF p_display_name IS NULL OR char_length(btrim(p_display_name)) NOT BETWEEN 1 AND 64
    OR p_display_name ~ U&'[\0001-\001F\007F]' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid profile request';
  END IF;
  INSERT INTO eclipsay_data.profiles (owner_id,display_name) VALUES (v_owner,btrim(p_display_name))
    ON CONFLICT (owner_id) DO NOTHING;
  SELECT * INTO STRICT v_row FROM eclipsay_data.profiles WHERE owner_id = v_owner;
  RETURN jsonb_build_object('status','ok','data',jsonb_build_object('id',v_row.owner_id,'displayName',v_row.display_name,
    'leaderboardOptIn',v_row.leaderboard_opt_in,'version',v_row.version,'createdAt',v_row.created_at,'updatedAt',v_row.updated_at));
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_data_profile_patch(
  p_display_name text, p_leaderboard_opt_in boolean, p_expected_version bigint
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner(); v_row eclipsay_data.profiles;
BEGIN
  IF p_expected_version IS NULL OR p_expected_version < 1 OR (p_display_name IS NULL AND p_leaderboard_opt_in IS NULL)
    OR (p_display_name IS NOT NULL AND (char_length(btrim(p_display_name)) NOT BETWEEN 1 AND 64
      OR p_display_name ~ U&'[\0001-\001F\007F]')) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid profile request';
  END IF;
  UPDATE eclipsay_data.profiles SET display_name = COALESCE(btrim(p_display_name),display_name),
    leaderboard_opt_in = COALESCE(p_leaderboard_opt_in,leaderboard_opt_in)
    WHERE owner_id = v_owner AND version = p_expected_version RETURNING * INTO v_row;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','conflict'); END IF;
  RETURN jsonb_build_object('status','ok','data',jsonb_build_object('id',v_row.owner_id,'displayName',v_row.display_name,
    'leaderboardOptIn',v_row.leaderboard_opt_in,'version',v_row.version,'createdAt',v_row.created_at,'updatedAt',v_row.updated_at));
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_data_get(p_resource text,p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner(); v_data jsonb;
BEGIN
  IF p_id IS NULL THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid data request'; END IF;
  CASE p_resource
    WHEN 'training_profiles' THEN SELECT to_jsonb(t) INTO v_data FROM eclipsay_data.training_profiles t WHERE t.owner_id=v_owner AND t.id=p_id;
    WHEN 'source_fragments' THEN SELECT to_jsonb(t) INTO v_data FROM eclipsay_data.source_fragments t WHERE t.owner_id=v_owner AND t.id=p_id;
    WHEN 'training_sessions' THEN SELECT to_jsonb(t) INTO v_data FROM eclipsay_data.training_sessions t WHERE t.owner_id=v_owner AND t.id=p_id;
    WHEN 'turns' THEN SELECT to_jsonb(t) INTO v_data FROM eclipsay_data.turns t WHERE t.owner_id=v_owner AND t.id=p_id;
    WHEN 'evaluations' THEN SELECT to_jsonb(t) INTO v_data FROM eclipsay_data.evaluations t WHERE t.owner_id=v_owner AND t.id=p_id;
    WHEN 'operations' THEN SELECT to_jsonb(t) INTO v_data FROM eclipsay_data.operations t WHERE t.owner_id=v_owner AND t.id=p_id;
    WHEN 'product_events' THEN SELECT to_jsonb(t) INTO v_data FROM eclipsay_data.product_events t WHERE t.owner_id=v_owner AND t.id=p_id;
    ELSE RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid data request';
  END CASE;
  IF v_data IS NULL THEN RETURN jsonb_build_object('status','missing'); END IF;
  RETURN jsonb_build_object('status','ok','data',v_data);
END;
$$;

CREATE OR REPLACE FUNCTION public.eclipsay_data_list(
  p_resource text,p_limit integer,p_before_created_at timestamptz,p_before_id uuid
)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner(); v_items jsonb;
BEGIN
  IF p_resource IS NULL OR p_resource NOT IN ('training_profiles','source_fragments','training_sessions','turns','evaluations','operations','product_events')
    OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
    OR (p_before_created_at IS NULL) <> (p_before_id IS NULL)
    OR (p_before_created_at IS NOT NULL AND NOT isfinite(p_before_created_at)) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid data request';
  END IF;
  -- Static table/field allowlist only. No caller-controlled SQL identifiers.
  WITH candidates AS (
    SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'status',t.status,'version',t.version,'updated_at',t.updated_at) AS item
      FROM eclipsay_data.training_profiles t WHERE p_resource='training_profiles' AND t.owner_id=v_owner
    UNION ALL SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'profile_id',t.profile_id,'source_kind',t.source_kind)
      FROM eclipsay_data.source_fragments t WHERE p_resource='source_fragments' AND t.owner_id=v_owner
    UNION ALL SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'mode',t.mode,'training_language',t.training_language,'difficulty',t.difficulty,'status',t.status,'version',t.version,'started_at',t.started_at,'completed_at',t.completed_at,'confirmed_profile_id',t.confirmed_profile_id,'retry_of_session_id',t.retry_of_session_id,'updated_at',t.updated_at)
      FROM eclipsay_data.training_sessions t WHERE p_resource='training_sessions' AND t.owner_id=v_owner
    UNION ALL SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'session_id',t.session_id,'turn_index',t.turn_index,'updated_at',t.updated_at)
      FROM eclipsay_data.turns t WHERE p_resource='turns' AND t.owner_id=v_owner
    UNION ALL SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'session_id',t.session_id,'operation_id',t.operation_id,'status',t.status,'evaluation_version',t.evaluation_version,'rubric_version',t.rubric_version,'prompt_version',t.prompt_version,'model_version',t.model_version,'updated_at',t.updated_at)
      FROM eclipsay_data.evaluations t WHERE p_resource='evaluations' AND t.owner_id=v_owner
    UNION ALL SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'session_id',t.session_id,'kind',t.kind,'state',t.state,'reserved_at',t.reserved_at,'settled_at',t.settled_at)
      FROM eclipsay_data.operations t WHERE p_resource='operations' AND t.owner_id=v_owner
    UNION ALL SELECT t.id,t.created_at,jsonb_build_object('id',t.id,'owner_id',t.owner_id,'created_at',t.created_at,'session_id',t.session_id,'evaluation_id',t.evaluation_id,'operation_id',t.operation_id,'training_profile_id',t.training_profile_id,'kind',t.kind,'occurred_at',t.occurred_at,'is_test',t.is_test)
      FROM eclipsay_data.product_events t WHERE p_resource='product_events' AND t.owner_id=v_owner
  ), page AS (
    SELECT * FROM candidates WHERE p_before_created_at IS NULL OR (created_at,id) < (p_before_created_at,p_before_id)
      ORDER BY created_at DESC,id DESC LIMIT p_limit
  )
  SELECT COALESCE(jsonb_agg(item ORDER BY created_at DESC,id DESC),'[]'::jsonb) INTO v_items FROM page;
  RETURN jsonb_build_object('status','ok','items',v_items);
END;
$$;

REVOKE ALL ON FUNCTION public.eclipsay_data_profile_ensure(text),
  public.eclipsay_data_profile_patch(text,boolean,bigint), public.eclipsay_data_get(text,uuid),
  public.eclipsay_data_list(text,integer,timestamptz,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_data_profile_ensure(text),
  public.eclipsay_data_profile_patch(text,boolean,bigint), public.eclipsay_data_get(text,uuid),
  public.eclipsay_data_list(text,integer,timestamptz,uuid) TO authenticated;

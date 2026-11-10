-- G5 weekly practice leaderboard. Effective training means a completed session
-- with at least one non-empty confirmed answer and at least one successful evaluation.
ALTER TABLE eclipsay_data.profiles ADD COLUMN is_test boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS eclipsay_profiles_leaderboard_idx
  ON eclipsay_data.profiles(leaderboard_opt_in,is_test) WHERE leaderboard_opt_in AND NOT is_test;
CREATE INDEX IF NOT EXISTS eclipsay_training_completed_idx
  ON eclipsay_data.training_sessions(completed_at) WHERE status='completed';
CREATE INDEX IF NOT EXISTS eclipsay_evaluation_success_idx
  ON eclipsay_data.evaluations(session_id,evaluation_version DESC) WHERE status='succeeded';

CREATE OR REPLACE FUNCTION public.eclipsay_data_profile_patch(
  p_display_name text, p_leaderboard_opt_in boolean, p_expected_version bigint
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_owner text := eclipsay_data.require_owner(); v_row eclipsay_data.profiles; v_old_opt_in boolean;
BEGIN
  IF p_expected_version IS NULL OR p_expected_version < 1 OR (p_display_name IS NULL AND p_leaderboard_opt_in IS NULL)
    OR (p_display_name IS NOT NULL AND (char_length(btrim(p_display_name)) NOT BETWEEN 1 AND 64
      OR p_display_name ~ U&'[\0001-\001F\007F]')) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid profile request';
  END IF;
  SELECT leaderboard_opt_in INTO v_old_opt_in FROM eclipsay_data.profiles
    WHERE owner_id = v_owner AND version = p_expected_version FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','conflict'); END IF;
  UPDATE eclipsay_data.profiles SET display_name = COALESCE(btrim(p_display_name),display_name),
    leaderboard_opt_in = COALESCE(p_leaderboard_opt_in,leaderboard_opt_in)
    WHERE owner_id = v_owner AND version = p_expected_version RETURNING * INTO v_row;
  IF v_row.leaderboard_opt_in IS DISTINCT FROM v_old_opt_in THEN
    INSERT INTO eclipsay_data.product_events(owner_id,kind)
      VALUES(v_owner,CASE WHEN v_row.leaderboard_opt_in THEN 'leaderboard_joined' ELSE 'leaderboard_left' END);
  END IF;
  RETURN jsonb_build_object('status','ok','data',jsonb_build_object('id',v_row.owner_id,'displayName',v_row.display_name,
    'leaderboardOptIn',v_row.leaderboard_opt_in,'version',v_row.version,'createdAt',v_row.created_at,'updatedAt',v_row.updated_at));
END;
$$;

REVOKE ALL ON FUNCTION public.eclipsay_data_profile_patch(text,boolean,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_data_profile_patch(text,boolean,bigint) TO authenticated;

CREATE OR REPLACE FUNCTION public.eclipsay_leaderboard_get()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_owner text; v_start timestamptz; v_end timestamptz; v_profile eclipsay_data.profiles;
  v_entries jsonb; v_me jsonb;
BEGIN
  v_owner := eclipsay_data.require_owner();
  v_start := date_trunc('week', timezone('Asia/Shanghai', clock_timestamp())) AT TIME ZONE 'Asia/Shanghai';
  v_end := v_start + interval '7 days';
  SELECT * INTO STRICT v_profile FROM eclipsay_data.profiles WHERE owner_id = v_owner;

  WITH effective_days AS (
    SELECT s.owner_id, (timezone('Asia/Shanghai', s.completed_at))::date AS training_day
    FROM eclipsay_data.training_sessions s
    WHERE s.status = 'completed'
      AND s.completed_at >= v_start AND s.completed_at < v_end
      AND EXISTS (
        SELECT 1 FROM eclipsay_data.turns t
        WHERE t.owner_id = s.owner_id AND t.session_id = s.id
          AND char_length(btrim(t.confirmed_answer)) > 0
      )
      AND EXISTS (
        SELECT 1 FROM eclipsay_data.evaluations e
        WHERE e.owner_id = s.owner_id AND e.session_id = s.id AND e.status = 'succeeded'
      )
    GROUP BY s.owner_id, (timezone('Asia/Shanghai', s.completed_at))::date
  ), totals AS (
    SELECT owner_id, count(*)::integer AS training_days
    FROM effective_days GROUP BY owner_id
  ), ranked AS (
    SELECT p.owner_id, p.display_name, COALESCE(t.training_days,0)::integer AS training_days,
      dense_rank() OVER (ORDER BY COALESCE(t.training_days,0) DESC)::integer AS rank
    FROM eclipsay_data.profiles p
    LEFT JOIN totals t ON t.owner_id = p.owner_id
    WHERE p.leaderboard_opt_in AND NOT p.is_test
  )
  SELECT
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'rank', r.rank, 'displayName', r.display_name, 'trainingDays', r.training_days
    ) ORDER BY r.rank, r.display_name, r.owner_id)
      FROM ranked r WHERE r.training_days > 0),'[]'::jsonb),
    (SELECT jsonb_build_object('rank',CASE WHEN r.training_days > 0 THEN r.rank ELSE NULL END,
      'displayName',r.display_name,'trainingDays',r.training_days)
      FROM ranked r WHERE r.owner_id = v_owner)
  INTO v_entries, v_me;

  IF v_me IS NULL THEN
    v_me := jsonb_build_object('rank',NULL,'displayName',v_profile.display_name,'trainingDays',0);
  END IF;
  RETURN jsonb_build_object('status','ok','data',jsonb_build_object(
    'weekStart',v_start,'weekEndExclusive',v_end,'timezone','Asia/Shanghai',
    'profile',jsonb_build_object('displayName',v_profile.display_name,'leaderboardOptIn',v_profile.leaderboard_opt_in,'version',v_profile.version),
    'me',v_me,'entries',v_entries
  ));
END;
$$;

REVOKE ALL ON FUNCTION public.eclipsay_leaderboard_get() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_leaderboard_get() TO authenticated;

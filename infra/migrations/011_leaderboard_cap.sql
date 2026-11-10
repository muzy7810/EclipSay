-- Keep the public leaderboard response bounded. The caller's own rank still
-- comes from the complete ranked set, even when that rank is outside the top 200.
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
      FROM (
        SELECT * FROM ranked r WHERE r.training_days > 0
        ORDER BY r.rank, r.display_name, r.owner_id
        LIMIT 200
      ) r),'[]'::jsonb),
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

-- Operator-only report: one read-only statement over existing account history.
-- Count outcomes by the week the session was started, not the week it finished.
WITH bounds AS (
  SELECT date_trunc('week', timezone('Asia/Shanghai', statement_timestamp()))
         AT TIME ZONE 'Asia/Shanghai' AS end_at
), sessions AS (
  SELECT s.id, s.owner_id, s.mode, s.training_language, s.status,
         date_trunc('week', timezone('Asia/Shanghai', s.created_at))::date AS week_start
  FROM eclipsay_data.training_sessions s
  JOIN eclipsay_data.profiles p ON p.owner_id = s.owner_id
  CROSS JOIN bounds b
  WHERE NOT p.is_test AND s.created_at >= b.end_at - INTERVAL '2016 hours'
    AND s.created_at < b.end_at
), outcomes AS (
  SELECT s.week_start, s.mode, s.training_language, s.owner_id, s.status,
         turns.count AS saved_turns,
         eval.succeeded,
         eval.failed AND NOT eval.succeeded AS failed_without_success
  FROM sessions s
  CROSS JOIN LATERAL (
    SELECT count(*) AS count
    FROM eclipsay_data.turns t
    WHERE t.session_id = s.id AND t.owner_id = s.owner_id
  ) turns
  CROSS JOIN LATERAL (
    SELECT coalesce(bool_or(e.status = 'succeeded'), false) AS succeeded,
           coalesce(bool_or(e.status = 'failed'), false) AS failed
    FROM eclipsay_data.evaluations e
    WHERE e.session_id = s.id AND e.owner_id = s.owner_id
  ) eval
), groups AS (
  SELECT week_start, mode, training_language,
         count(*) AS started,
         count(*) FILTER (WHERE saved_turns > 0) AS answered,
         count(*) FILTER (WHERE status = 'completed') AS completed,
         sum(saved_turns)::bigint AS saved_turns,
         count(*) FILTER (WHERE succeeded) AS scored,
         count(*) FILTER (WHERE failed_without_success) AS score_failed
  FROM outcomes
  GROUP BY week_start, mode, training_language
  HAVING count(DISTINCT owner_id) >= 5
)
SELECT coalesce(jsonb_agg(jsonb_build_array(
  to_char(week_start, 'YYYY-MM-DD'), mode, training_language,
  started, answered, completed, saved_turns, scored, score_failed
) ORDER BY week_start, mode, training_language), '[]'::jsonb) AS report
FROM groups;

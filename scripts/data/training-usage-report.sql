-- Operator-only report: one read-only statement over existing account history.
-- Count outcomes by the week the session was started, not the week it finished.
WITH bounds AS (
  SELECT date_trunc('week', timezone('Asia/Shanghai', statement_timestamp()))::date AS current_week
), sessions AS (
  SELECT s.id, s.owner_id, s.mode, s.training_language, s.status, s.client_state,
         b.current_week,
         date_trunc('week', timezone('Asia/Shanghai', s.created_at))::date AS week_start
  FROM eclipsay_data.training_sessions s
  JOIN eclipsay_data.profiles p ON p.owner_id = s.owner_id
  CROSS JOIN bounds b
  WHERE NOT p.is_test
    AND s.created_at >= ((b.current_week - 84)::timestamp AT TIME ZONE 'Asia/Shanghai')
    AND s.created_at <= statement_timestamp()
), outcomes AS (
  SELECT s.week_start, s.current_week, s.mode, s.training_language, s.owner_id, s.status,
         turns.saved_turns, turns.answered_followups,
         greatest(turns.saved_turns, CASE WHEN jsonb_typeof(s.client_state->'turns') = 'array'
           THEN jsonb_array_length(s.client_state->'turns') ELSE 0 END) AS saved_questions,
         CASE WHEN s.mode IN ('defense','speech')
           AND coalesce(s.client_state->>'plannedFollowUpCount', s.client_state->>'followUpCount') ~ '^(0|[1-9][0-9]?)$'
           THEN coalesce(s.client_state->>'plannedFollowUpCount', s.client_state->>'followUpCount')::int END AS planned_followups,
         s.mode = 'defense' AND s.status = 'completed'
           AND s.client_state->>'completionReason' = 'material_exhausted' AS finished_early,
         latest.has_success,
         eval.failed AND latest.has_success IS NULL AS failed_without_success,
         CASE WHEN jsonb_typeof(latest.score) = 'number' THEN
           CASE WHEN s.mode = 'ielts'
                  AND latest.score::numeric BETWEEN 1 AND 9
                  AND mod(latest.score::numeric * 2, 1) = 0 THEN latest.score::numeric
                WHEN s.mode <> 'ielts'
                  AND latest.score::numeric BETWEEN 0 AND 100
                  AND mod(latest.score::numeric, 1) = 0 THEN latest.score::numeric END
         END AS score
  FROM sessions s
  CROSS JOIN LATERAL (
    SELECT count(*) AS saved_turns, count(*) FILTER (WHERE t.turn_index > 0) AS answered_followups
    FROM eclipsay_data.turns t
    WHERE t.session_id = s.id AND t.owner_id = s.owner_id
  ) turns
  CROSS JOIN LATERAL (
    SELECT EXISTS (SELECT 1 FROM eclipsay_data.evaluations e
      WHERE e.session_id = s.id AND e.owner_id = s.owner_id AND e.status = 'failed') AS failed
  ) eval
  LEFT JOIN LATERAL (
    SELECT true AS has_success,
           CASE WHEN s.mode = 'ielts' THEN e.result->'overallBand'
                ELSE e.result#>'{contentPerformance,totalScore}' END AS score
    FROM eclipsay_data.evaluations e
    WHERE e.session_id = s.id AND e.owner_id = s.owner_id AND e.status = 'succeeded'
    ORDER BY e.evaluation_version DESC
    LIMIT 1
  ) latest ON true
), groups AS (
  SELECT week_start, week_start = current_week AS partial_week, mode, training_language,
         count(*) AS started,
         count(*) FILTER (WHERE saved_turns > 0) AS answered,
         count(*) FILTER (WHERE status = 'completed') AS completed,
         count(*) FILTER (WHERE status = 'in_progress') AS unfinished,
         round(100.0 * count(*) FILTER (WHERE status = 'completed') / count(*), 2) AS completion_pct,
         sum(saved_questions)::bigint AS saved_questions,
         sum(saved_turns)::bigint AS saved_turns,
         sum(planned_followups)::bigint AS planned_followups,
         CASE WHEN mode IN ('defense','speech') THEN sum(greatest(saved_questions-1,0))::bigint END AS saved_followups,
         CASE WHEN mode IN ('defense','speech') THEN sum(answered_followups)::bigint END AS answered_followups,
         CASE WHEN mode = 'defense' THEN count(*) FILTER (WHERE finished_early) END AS finished_early,
         count(*) FILTER (WHERE has_success) AS scored,
         count(*) FILTER (WHERE failed_without_success) AS score_failed,
         CASE WHEN count(DISTINCT owner_id) FILTER (WHERE score IS NOT NULL) >= 5 THEN count(score) END AS score_samples,
         CASE WHEN count(DISTINCT owner_id) FILTER (WHERE score IS NOT NULL) >= 5 THEN round(avg(score), 2) END AS score_mean
  FROM outcomes
  GROUP BY week_start, current_week, mode, training_language
  HAVING count(DISTINCT owner_id) >= 5
)
SELECT coalesce(jsonb_agg(jsonb_build_array(
  to_char(week_start, 'YYYY-MM-DD'), partial_week, mode, training_language,
  started, answered, completed, unfinished, completion_pct, saved_questions, saved_turns,
  planned_followups, saved_followups, answered_followups, finished_early,
  scored, score_failed, CASE WHEN mode = 'ielts' THEN 9 ELSE 100 END, score_samples, score_mean
) ORDER BY week_start, mode, training_language), '[]'::jsonb) AS report
FROM groups;

-- Preserve the six-round plan while allowing a confirmed personalized
-- interview to finish honestly when the selector reports material exhaustion.
-- No rows are deleted or rewritten; only the completed session's round plan is
-- narrowed to the answers that were actually saved.
ALTER FUNCTION public.eclipsay_training_action(text,text,jsonb)
  RENAME TO eclipsay_training_action_g3;
REVOKE ALL ON FUNCTION public.eclipsay_training_action_g3(text,text,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.eclipsay_training_action(p_proof text,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  v_owner text;
  v_id uuid;
  v_session eclipsay_data.training_sessions;
  v_original_state jsonb;
  v_snapshot jsonb;
  v_actual_followups integer;
  v_planned_followups integer;
  v_answers integer;
  v_registered_questions integer;
  v_result jsonb;
BEGIN
  PERFORM eclipsay_quota_private.require_capability(p_proof);
  v_owner:=eclipsay_data.require_owner();
  PERFORM pg_advisory_xact_lock(hashtextextended('training:'||v_owner,0));
  v_id:=(p_input->>'id')::uuid;

  IF p_action='complete' THEN
    SELECT * INTO v_session
      FROM eclipsay_data.training_sessions
      WHERE owner_id=v_owner AND id=v_id
      FOR UPDATE;
    IF FOUND AND v_session.background_snapshot IS NOT NULL
      AND v_session.mode='defense' AND v_session.status='in_progress'
      AND (p_input->>'expectedVersion')::bigint=v_session.version THEN
      v_snapshot:=p_input->'snapshot';
      v_actual_followups:=COALESCE((v_snapshot->>'followUpCount')::integer,-1);
      v_planned_followups:=COALESCE((v_snapshot->>'plannedFollowUpCount')::integer,-1);
      v_answers:=jsonb_array_length(v_snapshot->'turns');
      IF v_snapshot->>'mode'='defense'
        AND v_snapshot->>'stage'='complete'
        AND v_snapshot->>'completionReason'='material_exhausted'
        AND v_planned_followups=5
        AND v_actual_followups BETWEEN 0 AND 4
        AND v_answers=v_actual_followups+1
        AND COALESCE((v_snapshot->>'round')::integer,-1)=v_answers-1
        AND jsonb_array_length(v_session.client_state->'turns')=v_answers
        AND v_snapshot->>'personalized'='true'
        AND NOT EXISTS(
          SELECT 1 FROM jsonb_array_elements(v_snapshot->'turns') turn
          WHERE length(btrim(COALESCE(turn->>'answer','')))=0
        )
        AND COALESCE((v_session.client_state->>'followUpCount')::integer,-1)=5 THEN
        SELECT count(*) INTO v_registered_questions
          FROM eclipsay_data.generated_questions question
          WHERE question.owner_id=v_owner AND question.session_id=v_id
            AND question.turn_index BETWEEN 0 AND v_actual_followups;
        IF v_registered_questions<>v_answers THEN
          RETURN jsonb_build_object('status','invalid');
        END IF;

        v_original_state:=v_session.client_state;
        UPDATE eclipsay_data.training_sessions
          SET client_state=jsonb_set(client_state,'{followUpCount}',to_jsonb(v_actual_followups))
          WHERE owner_id=v_owner AND id=v_id;
        v_result:=public.eclipsay_training_action_g3(p_proof,p_action,p_input);
        IF v_result->>'status'<>'ok' THEN
          UPDATE eclipsay_data.training_sessions SET client_state=v_original_state
            WHERE owner_id=v_owner AND id=v_id;
        END IF;
        RETURN v_result;
      END IF;
    END IF;
  END IF;

  RETURN public.eclipsay_training_action_g3(p_proof,p_action,p_input);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR check_violation OR not_null_violation THEN
  RETURN jsonb_build_object('status','invalid');
END;
$$;
REVOKE ALL ON FUNCTION public.eclipsay_training_action(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_training_action(text,text,jsonb) TO authenticated;

-- G2 lifecycle: server capability + actual authenticated identity, one transaction per mutation.
ALTER TABLE eclipsay_data.training_sessions ADD COLUMN client_state jsonb NOT NULL DEFAULT '{}'::jsonb
 CHECK(jsonb_typeof(client_state)='object' AND octet_length(client_state::text)<=500000);
ALTER TABLE eclipsay_data.evaluations ADD COLUMN execution_token uuid;
ALTER TABLE eclipsay_data.evaluations ADD COLUMN input_version bigint;
CREATE TABLE eclipsay_data.training_mutations (
 owner_id text NOT NULL REFERENCES eclipsay_data.profiles(owner_id) ON DELETE CASCADE,
 idempotency_key text NOT NULL CHECK(idempotency_key ~ '^[A-Za-z0-9._:-]{1,128}$'),
 request_digest text NOT NULL, session_id uuid, response jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(owner_id,idempotency_key)
);
ALTER TABLE eclipsay_data.training_mutations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON eclipsay_data.training_mutations FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION eclipsay_data.training_detail(p_owner text,p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('session',to_jsonb(s)-'client_state','snapshot',s.client_state||jsonb_build_object('id',s.id,'turns',
 (SELECT jsonb_agg((j.value-'answer'-'deliveryObservation'-'soe') || CASE WHEN t.id IS NOT NULL THEN jsonb_build_object('answer',t.confirmed_answer) || CASE WHEN t.delivery_observation IS NOT NULL THEN jsonb_build_object('deliveryObservation',t.delivery_observation) ELSE '{}'::jsonb END ELSE '{}'::jsonb END ORDER BY j.ordinality)
 FROM jsonb_array_elements(s.client_state->'turns') WITH ORDINALITY j(value,ordinality)
 LEFT JOIN eclipsay_data.turns t ON t.owner_id=p_owner AND t.session_id=s.id AND t.turn_index=j.ordinality-1)),
 'turns',COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY turn_index) FROM eclipsay_data.turns t WHERE t.owner_id=p_owner AND t.session_id=s.id),'[]'::jsonb),
 'evaluations',COALESCE((SELECT jsonb_agg(to_jsonb(e)-'execution_token' ORDER BY evaluation_version) FROM eclipsay_data.evaluations e WHERE e.owner_id=p_owner AND e.session_id=s.id),'[]'::jsonb))
 FROM eclipsay_data.training_sessions s WHERE s.owner_id=p_owner AND s.id=p_id;
$$;
REVOKE ALL ON FUNCTION eclipsay_data.training_detail(text,uuid) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.eclipsay_training_action(p_proof text,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 v_owner text; v_id uuid; v_key text; v_digest text; v_old eclipsay_data.training_mutations;
 v_session eclipsay_data.training_sessions; v_snapshot jsonb; v_turn jsonb; v_index integer;
 v_response jsonb; v_detail jsonb; v_eval eclipsay_data.evaluations; v_token uuid;
 v_mode text; v_language text; v_difficulty text; v_retry uuid; v_count integer; v_items jsonb;
BEGIN
 PERFORM eclipsay_quota_private.require_capability(p_proof);
 v_owner:=eclipsay_data.require_owner();
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>700000 THEN RETURN jsonb_build_object('status','invalid'); END IF;
 -- Serializes one owner's mutations, including same-key creation across processes.
 PERFORM pg_advisory_xact_lock(hashtextextended('training:'||v_owner,0));
 UPDATE eclipsay_data.evaluations SET status='failed',error_code='EVALUATION_UNKNOWN',updated_at=clock_timestamp()
 WHERE owner_id=v_owner AND status='pending' AND created_at<clock_timestamp()-interval '3 minutes';
 IF p_action='list' THEN
  IF COALESCE((p_input->>'limit')::integer,20) NOT BETWEEN 1 AND 50 OR
   ((p_input->>'beforeCreatedAt') IS NULL) <> ((p_input->>'beforeId') IS NULL) THEN RETURN jsonb_build_object('status','invalid'); END IF;
  WITH page AS(SELECT s.id,s.created_at FROM eclipsay_data.training_sessions s WHERE s.owner_id=v_owner
   AND (p_input->>'mode' IS NULL OR s.mode=p_input->>'mode')
   AND (p_input->>'beforeCreatedAt' IS NULL OR (s.created_at,s.id)<((p_input->>'beforeCreatedAt')::timestamptz,(p_input->>'beforeId')::uuid))
   ORDER BY s.created_at DESC,s.id DESC LIMIT COALESCE((p_input->>'limit')::integer,20))
  SELECT COALESCE(jsonb_agg(eclipsay_data.training_detail(v_owner,id) ORDER BY created_at DESC,id DESC),'[]'::jsonb) INTO v_items FROM page;
  RETURN jsonb_build_object('status','ok','data',jsonb_build_object('items',v_items,'nextCursor',CASE WHEN jsonb_array_length(v_items)=COALESCE((p_input->>'limit')::integer,20)
   THEN jsonb_build_object('beforeCreatedAt',v_items->-1->'session'->>'created_at','beforeId',v_items->-1->'session'->>'id') ELSE NULL END));
 END IF;
 v_id:=(p_input->>'id')::uuid;
 IF p_action NOT IN ('create','import') THEN
  SELECT * INTO v_session FROM eclipsay_data.training_sessions WHERE owner_id=v_owner AND id=v_id FOR UPDATE;
  IF NOT FOUND THEN
   IF p_action='delete' AND EXISTS(SELECT 1 FROM eclipsay_data.training_mutations WHERE owner_id=v_owner AND session_id=v_id AND response->>'deleted'='true') THEN
    RETURN jsonb_build_object('status','ok','data',jsonb_build_object('id',v_id,'deleted',true));
   END IF;
   RETURN jsonb_build_object('status','missing');
  END IF;
 END IF;
 -- Expired pending is visible as unknown; it never grants execution again.
 UPDATE eclipsay_data.evaluations SET status='failed',error_code='EVALUATION_UNKNOWN',updated_at=clock_timestamp()
 WHERE owner_id=v_owner AND session_id=v_id AND status='pending' AND created_at<clock_timestamp()-interval '3 minutes';
 IF p_action='get' THEN RETURN jsonb_build_object('status','ok','data',eclipsay_data.training_detail(v_owner,v_id)); END IF;
 IF p_action='evaluation_finish' THEN
  SELECT * INTO v_eval FROM eclipsay_data.evaluations WHERE owner_id=v_owner AND session_id=v_id AND id=(p_input->>'evaluationId')::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','missing'); END IF;
  IF v_eval.execution_token IS DISTINCT FROM (p_input->>'token')::uuid THEN RETURN jsonb_build_object('status','conflict'); END IF;
  IF v_eval.status='succeeded' THEN RETURN jsonb_build_object('status','ok','data',eclipsay_data.training_detail(v_owner,v_id)); END IF;
  IF v_eval.status<>'pending' OR v_eval.input_version<>v_session.version THEN RETURN jsonb_build_object('status','conflict'); END IF;
  UPDATE eclipsay_data.evaluations SET status=CASE WHEN p_input->'result' IS NOT NULL AND p_input->'result'<>'null'::jsonb THEN 'succeeded' ELSE 'failed' END,
   result=NULLIF(p_input->'result','null'::jsonb),error_code=CASE WHEN p_input->'result' IS NOT NULL AND p_input->'result'<>'null'::jsonb THEN NULL ELSE COALESCE(p_input->>'errorCode','EVALUATION_FAILED') END,updated_at=clock_timestamp()
   WHERE id=v_eval.id;
  INSERT INTO eclipsay_data.product_events(owner_id,session_id,evaluation_id,kind) VALUES(v_owner,v_id,v_eval.id,CASE WHEN p_input->'result' IS NOT NULL AND p_input->'result'<>'null'::jsonb THEN 'evaluation_succeeded' ELSE 'evaluation_failed' END);
  RETURN jsonb_build_object('status','ok','data',eclipsay_data.training_detail(v_owner,v_id));
 END IF;
 v_key:=p_input->>'key';
 IF v_key IS NULL OR v_key !~ '^[A-Za-z0-9._:-]{1,128}$' THEN RETURN jsonb_build_object('status','invalid'); END IF;
 v_digest:=encode(sha256(convert_to(p_action||':'||(p_input-'key')::text,'UTF8')),'hex');
 SELECT * INTO v_old FROM eclipsay_data.training_mutations WHERE owner_id=v_owner AND idempotency_key=v_key;
 IF NOT FOUND AND p_action='import' THEN
  SELECT * INTO v_old FROM eclipsay_data.training_mutations WHERE owner_id=v_owner AND request_digest=v_digest ORDER BY created_at LIMIT 1;
 END IF;
 IF FOUND THEN
  IF v_old.request_digest<>v_digest THEN RETURN jsonb_build_object('status','conflict'); END IF;
  IF v_old.session_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM eclipsay_data.training_sessions WHERE owner_id=v_owner AND id=v_old.session_id) AND p_action<>'delete' THEN RETURN jsonb_build_object('status','missing'); END IF;
  IF p_action='evaluation_start' THEN
   RETURN jsonb_build_object('status','ok','data',jsonb_build_object('execute',false,'token',NULL,'evaluation',
    (SELECT to_jsonb(e)-'execution_token' FROM eclipsay_data.evaluations e WHERE e.id=(v_old.response->'evaluation'->>'id')::uuid AND e.owner_id=v_owner),
    'detail',eclipsay_data.training_detail(v_owner,v_id)));
  END IF;
  RETURN jsonb_build_object('status','ok','data',v_old.response);
 END IF;
 IF p_action IN ('create','import') THEN
  v_snapshot:=p_input->'snapshot'; v_mode:=v_snapshot->>'mode'; v_language:=v_snapshot->>'trainingLanguage'; v_difficulty:=COALESCE(v_snapshot->>'difficulty','普通');
  IF jsonb_typeof(v_snapshot) IS DISTINCT FROM 'object' OR v_mode NOT IN ('impromptu','concept','defense','speech','ielts') OR v_language NOT IN ('zh','en') OR jsonb_typeof(v_snapshot->'turns') IS DISTINCT FROM 'array' OR jsonb_array_length(v_snapshot->'turns') NOT BETWEEN 1 AND 100 THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF v_snapshot->>'retryOfSessionId' IS NOT NULL THEN
   v_retry:=(v_snapshot->>'retryOfSessionId')::uuid;
   IF NOT EXISTS(SELECT 1 FROM eclipsay_data.training_sessions WHERE owner_id=v_owner AND id=v_retry) THEN RETURN jsonb_build_object('status','missing'); END IF;
  END IF;
  INSERT INTO eclipsay_data.profiles(owner_id,display_name) VALUES(v_owner,'EclipSay用户') ON CONFLICT DO NOTHING;
  INSERT INTO eclipsay_data.training_sessions(owner_id,mode,training_language,difficulty,retry_of_session_id,client_state)
   VALUES(v_owner,v_mode,v_language,v_difficulty,v_retry,v_snapshot) RETURNING * INTO v_session;
  v_id:=v_session.id;
  IF p_action='import' THEN
   v_index:=0;
   FOR v_turn IN SELECT value FROM jsonb_array_elements(v_snapshot->'turns') LOOP
    IF length(btrim(COALESCE(v_turn->>'answer','')))>0 THEN
     INSERT INTO eclipsay_data.turns(owner_id,session_id,turn_index,question,confirmed_answer,question_source,delivery_observation)
      VALUES(v_owner,v_id,v_index,v_turn->>'question',v_turn->>'answer','guest_import',NULL);
    END IF;v_index:=v_index+1;
   END LOOP;
   IF ((v_mode='ielts' AND v_snapshot->>'phase'='complete') OR (v_mode<>'ielts' AND v_snapshot->>'stage'='complete' AND jsonb_array_length(v_snapshot->'turns')=COALESCE((v_snapshot->>'followUpCount')::integer,0)+1)) AND
    (SELECT count(*) FROM eclipsay_data.turns WHERE session_id=v_id)=jsonb_array_length(v_snapshot->'turns') THEN
    UPDATE eclipsay_data.training_sessions SET status='completed',completed_at=clock_timestamp() WHERE id=v_id;
   END IF;
  END IF;
  INSERT INTO eclipsay_data.product_events(owner_id,session_id,kind) VALUES(v_owner,v_id,CASE WHEN v_retry IS NULL THEN 'session_started' ELSE 'retry_started' END);
 ELSIF p_action='delete' THEN
  IF (p_input->>'expectedVersion')::bigint IS DISTINCT FROM v_session.version THEN RETURN jsonb_build_object('status','conflict'); END IF;
  DELETE FROM eclipsay_data.training_sessions WHERE owner_id=v_owner AND id=v_id;
  -- Remove material-bearing cached responses, retain tombstones and digests.
  UPDATE eclipsay_data.training_mutations SET response=jsonb_build_object('id',v_id,'deleted',true) WHERE owner_id=v_owner AND session_id=v_id;
  v_response:=jsonb_build_object('id',v_id,'deleted',true);
 ELSIF p_action='evaluation_start' THEN
  IF (p_input->>'expectedVersion')::bigint IS DISTINCT FROM v_session.version OR v_session.status<>'completed' THEN RETURN jsonb_build_object('status','conflict'); END IF;
  SELECT * INTO v_eval FROM eclipsay_data.evaluations WHERE owner_id=v_owner AND session_id=v_id ORDER BY evaluation_version DESC LIMIT 1;
  IF FOUND AND (v_eval.status IN ('pending','succeeded') OR v_eval.error_code='EVALUATION_UNKNOWN') THEN
   v_response:=jsonb_build_object('execute',false,'token',NULL,'evaluation',to_jsonb(v_eval)-'execution_token','detail',eclipsay_data.training_detail(v_owner,v_id));
  ELSE
   v_token:=gen_random_uuid();
   INSERT INTO eclipsay_data.evaluations(owner_id,session_id,evaluation_version,rubric_version,prompt_version,model_version,execution_token,input_version)
    VALUES(v_owner,v_id,COALESCE(v_eval.evaluation_version,0)+1,COALESCE(p_input->>'rubricVersion',CASE WHEN v_session.mode='ielts' THEN 'ielts-speaking-practice-v5' ELSE 'ordinary-r1' END),COALESCE(p_input->>'promptVersion','r1'),COALESCE(p_input->>'modelVersion','configured'),v_token,v_session.version) RETURNING * INTO v_eval;
   v_response:=jsonb_build_object('execute',true,'token',v_token,'evaluation',to_jsonb(v_eval)-'execution_token','detail',eclipsay_data.training_detail(v_owner,v_id));
  END IF;
 ELSE
  IF p_action NOT IN ('turn','complete') THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF (p_input->>'expectedVersion')::bigint IS DISTINCT FROM v_session.version OR v_session.status<>'in_progress' THEN RETURN jsonb_build_object('status','conflict'); END IF;
  v_snapshot:=COALESCE(p_input->'snapshot',v_session.client_state);
  -- Preserve the plan, allowing newly generated ordinary follow-up questions.
  IF v_snapshot->>'followUpCount' IS DISTINCT FROM v_session.client_state->>'followUpCount'
   OR (v_session.mode='ielts' AND (v_snapshot->'questionSet' IS DISTINCT FROM v_session.client_state->'questionSet' OR jsonb_array_length(v_snapshot->'turns')<>jsonb_array_length(v_session.client_state->'turns'))) THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF v_session.mode='ielts' AND EXISTS(SELECT 1 FROM jsonb_array_elements(v_session.client_state->'turns') WITH ORDINALITY t(value,n) WHERE t.value->>'question' IS DISTINCT FROM v_snapshot->'turns'->(t.n::integer-1)->>'question') THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF v_snapshot->>'mode' IS DISTINCT FROM v_session.mode OR v_snapshot->>'trainingLanguage' IS DISTINCT FROM v_session.training_language OR jsonb_typeof(v_snapshot->'turns') IS DISTINCT FROM 'array' OR jsonb_array_length(v_snapshot->'turns') NOT BETWEEN 1 AND 100 THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF p_action='turn' THEN
   v_index:=(p_input->>'index')::integer;v_turn:=v_snapshot->'turns'->v_index;
   IF v_index IS NULL OR v_index NOT BETWEEN 0 AND 99 OR v_turn IS NULL OR EXISTS(SELECT 1 FROM eclipsay_data.turns t WHERE t.session_id=v_id AND t.turn_index=v_index) OR
    (SELECT count(*) FROM eclipsay_data.turns WHERE session_id=v_id)<>v_index THEN RETURN jsonb_build_object('status','conflict'); END IF;
   IF EXISTS(SELECT 1 FROM eclipsay_data.turns t WHERE t.session_id=v_id AND (v_snapshot->'turns'->t.turn_index->>'answer' IS DISTINCT FROM t.confirmed_answer OR v_snapshot->'turns'->t.turn_index->>'question' IS DISTINCT FROM t.question)) THEN RETURN jsonb_build_object('status','invalid'); END IF;
   INSERT INTO eclipsay_data.turns(owner_id,session_id,turn_index,question,confirmed_answer,question_source,delivery_observation)
    VALUES(v_owner,v_id,v_index,v_turn->>'question',v_turn->>'answer','user_confirmed',NULLIF(v_turn->'deliveryObservation','null'::jsonb));
   INSERT INTO eclipsay_data.product_events(owner_id,session_id,kind) VALUES(v_owner,v_id,'answer_confirmed');
  ELSE
   -- A complete snapshot must retain the entire saved plan; clients cannot
   -- shorten a multi-round exercise to manufacture completion.
   IF (v_session.mode='ielts' AND (v_snapshot->>'phase' IS DISTINCT FROM 'complete' OR jsonb_array_length(v_snapshot->'turns')<>jsonb_array_length(v_session.client_state->'turns')))
    OR (v_session.mode<>'ielts' AND (v_snapshot->>'stage' IS DISTINCT FROM 'complete' OR jsonb_array_length(v_snapshot->'turns')<>COALESCE((v_session.client_state->>'followUpCount')::integer,0)+1)) THEN RETURN jsonb_build_object('status','invalid'); END IF;
   IF (SELECT count(*) FROM eclipsay_data.turns WHERE session_id=v_id)<>jsonb_array_length(v_snapshot->'turns') OR EXISTS(SELECT 1 FROM eclipsay_data.turns t WHERE t.session_id=v_id AND (v_snapshot->'turns'->t.turn_index->>'answer' IS DISTINCT FROM t.confirmed_answer OR v_snapshot->'turns'->t.turn_index->>'question' IS DISTINCT FROM t.question)) THEN RETURN jsonb_build_object('status','invalid'); END IF;
   INSERT INTO eclipsay_data.product_events(owner_id,session_id,kind) VALUES(v_owner,v_id,'session_completed');
  END IF;
  UPDATE eclipsay_data.training_sessions SET client_state=v_snapshot,version=version+1,updated_at=clock_timestamp(),
   status=CASE WHEN p_action='complete' THEN 'completed' ELSE status END,completed_at=CASE WHEN p_action='complete' THEN clock_timestamp() ELSE completed_at END WHERE id=v_id;
 END IF;
 IF v_response IS NULL THEN v_response:=eclipsay_data.training_detail(v_owner,v_id); END IF;
 INSERT INTO eclipsay_data.training_mutations(owner_id,idempotency_key,request_digest,session_id,response) VALUES(v_owner,v_key,v_digest,v_id,v_response);
 RETURN jsonb_build_object('status','ok','data',v_response);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR check_violation OR not_null_violation THEN
 RETURN jsonb_build_object('status','invalid');
END;
$$;
REVOKE ALL ON FUNCTION public.eclipsay_training_action(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_training_action(text,text,jsonb) TO authenticated;

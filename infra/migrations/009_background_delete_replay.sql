-- Restore same-owner same-key deletion replay after the profile is removed.
CREATE OR REPLACE FUNCTION public.eclipsay_background_action(p_proof text,p_action text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_owner text;v_id uuid;v_profile eclipsay_data.training_profiles;v_source jsonb;v_item jsonb;v_ref text;v_result jsonb;v_key text;v_digest text;v_old eclipsay_data.training_mutations;v_question eclipsay_data.generated_questions;v_session_id uuid;
BEGIN
 PERFORM eclipsay_quota_private.require_capability(p_proof);v_owner:=eclipsay_data.require_owner();
 IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR octet_length(p_input::text)>700000 THEN RETURN jsonb_build_object('status','invalid');END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('training:'||v_owner,0));
 v_id:=(p_input->>'id')::uuid;
 -- Deletion responses survive the removed profile, and are replayed only for
 -- the same authenticated owner, key and exact canonical request digest.
 IF p_action='delete' THEN
  v_key:=p_input->>'key';
  SELECT * INTO v_old FROM eclipsay_data.training_mutations WHERE owner_id=v_owner AND idempotency_key=v_key;
  IF FOUND THEN
   v_digest:=encode(sha256(convert_to('background:'||p_action||':'||(p_input-'key')::text,'UTF8')),'hex');
   IF v_old.request_digest<>v_digest THEN RETURN jsonb_build_object('status','conflict');END IF;
   IF v_old.response->>'deleted'='true' AND v_old.response->>'id'=v_id::text THEN
    RETURN jsonb_build_object('status','ok','data',v_old.response);
   END IF;
  END IF;
 END IF;
 IF p_action='list' THEN
  RETURN jsonb_build_object('status','ok','data',COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY updated_at DESC) FROM (SELECT id,version,status,created_at,updated_at FROM eclipsay_data.training_profiles WHERE owner_id=v_owner ORDER BY updated_at DESC LIMIT 50)p),'[]'::jsonb));
 END IF;
 IF p_action='question_lookup' THEN
  IF p_input->>'scope'='session' THEN
   IF NOT EXISTS(SELECT 1 FROM eclipsay_data.training_sessions WHERE owner_id=v_owner AND id=v_id) THEN RETURN jsonb_build_object('status','missing');END IF;
  ELSE
   IF NOT EXISTS(SELECT 1 FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=v_id) THEN RETURN jsonb_build_object('status','missing');END IF;
  END IF;
  SELECT q.* INTO v_question FROM eclipsay_data.generated_questions q JOIN eclipsay_data.training_mutations m ON m.owner_id=q.owner_id AND m.response->>'id'=q.id::text
   WHERE q.owner_id=v_owner AND m.idempotency_key=p_input->>'key';
  IF NOT FOUND THEN RETURN jsonb_build_object('status','ok','data',NULL);END IF;
  IF v_question.request_digest IS DISTINCT FROM p_input->>'requestDigest' THEN RETURN jsonb_build_object('status','conflict');END IF;
  IF (p_input->>'scope'='session' AND v_question.session_id IS DISTINCT FROM v_id) OR (p_input->>'scope'='profile' AND v_question.profile_id IS DISTINCT FROM v_id) THEN RETURN jsonb_build_object('status','missing');END IF;
  RETURN jsonb_build_object('status','ok','data',to_jsonb(v_question)-'owner_id'-'request_digest');
 END IF;
 IF p_action='question_history' THEN
  IF NOT EXISTS(SELECT 1 FROM eclipsay_data.training_sessions WHERE owner_id=v_owner AND id=v_id) THEN RETURN jsonb_build_object('status','missing');END IF;
  RETURN jsonb_build_object('status','ok','data',COALESCE((SELECT jsonb_agg(jsonb_build_object('focus',focus,'turn_index',turn_index,'question',question) ORDER BY turn_index) FROM eclipsay_data.generated_questions WHERE owner_id=v_owner AND session_id=v_id),'[]'::jsonb));
 END IF;
 IF p_action<>'parse' AND p_action<>'question_register' THEN
  SELECT * INTO v_profile FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=v_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','missing');END IF;
 END IF;
 IF p_action='get' THEN RETURN jsonb_build_object('status','ok','data',eclipsay_data.background_detail(v_owner,v_id));END IF;
 v_key:=p_input->>'key';IF v_key IS NULL OR v_key!~'^[A-Za-z0-9._:-]{1,128}$' THEN RETURN jsonb_build_object('status','invalid');END IF;
 v_digest:=encode(sha256(convert_to('background:'||p_action||':'||(p_input-'key')::text,'UTF8')),'hex');
 SELECT * INTO v_old FROM eclipsay_data.training_mutations WHERE owner_id=v_owner AND idempotency_key=v_key;
 IF FOUND THEN
  IF v_old.request_digest<>v_digest THEN RETURN jsonb_build_object('status','conflict');END IF;
  IF v_old.response->>'deleted'='true' THEN RETURN jsonb_build_object('status','missing');END IF;
  RETURN jsonb_build_object('status','ok','data',v_old.response);
 END IF;
 IF p_action IN ('parse','save') THEN
  IF p_action='save' AND (p_input->>'expectedVersion')::bigint IS DISTINCT FROM v_profile.version THEN RETURN jsonb_build_object('status','conflict');END IF;
  IF NOT eclipsay_data.valid_profile_arrays(p_input->'fields'->'education',p_input->'fields'->'experiences',p_input->'fields'->'skills') OR jsonb_typeof(p_input->'sources') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'sources') NOT BETWEEN 1 AND 100 THEN RETURN jsonb_build_object('status','invalid');END IF;
  -- Every declared source must be supplied inside this owner-scoped transaction.
  FOR v_item IN SELECT value FROM jsonb_array_elements((p_input->'fields'->'education')||(p_input->'fields'->'experiences')||(p_input->'fields'->'skills')) LOOP
   IF jsonb_typeof(v_item->'sourceIds') IS DISTINCT FROM 'array' OR jsonb_array_length(v_item->'sourceIds')<1 THEN RETURN jsonb_build_object('status','invalid');END IF;
   FOR v_ref IN SELECT jsonb_array_elements_text(v_item->'sourceIds') LOOP
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'sources') s WHERE s->>'id'=v_ref) THEN RETURN jsonb_build_object('status','invalid');END IF;
   END LOOP;
  END LOOP;
  IF p_action='parse' THEN
   INSERT INTO eclipsay_data.profiles(owner_id,display_name) VALUES(v_owner,'EclipSay用户') ON CONFLICT DO NOTHING;
   INSERT INTO eclipsay_data.training_profiles(owner_id,education,experiences,skills) VALUES(v_owner,p_input->'fields'->'education',p_input->'fields'->'experiences',p_input->'fields'->'skills') RETURNING id INTO v_id;
  ELSE
   UPDATE eclipsay_data.training_profiles SET education=p_input->'fields'->'education',experiences=p_input->'fields'->'experiences',skills=p_input->'fields'->'skills',status=CASE WHEN p_input->>'confirm'='true' THEN 'confirmed' ELSE 'draft' END WHERE id=v_id;
   DELETE FROM eclipsay_data.source_fragments WHERE owner_id=v_owner AND profile_id=v_id;
  END IF;
  FOR v_source IN SELECT value FROM jsonb_array_elements(p_input->'sources') LOOP
   INSERT INTO eclipsay_data.source_fragments(id,owner_id,profile_id,text,source_kind) VALUES((v_source->>'id')::uuid,v_owner,v_id,v_source->>'text',v_source->>'source_kind');
  END LOOP;
  IF p_input->>'confirm'='true' THEN INSERT INTO eclipsay_data.product_events(owner_id,training_profile_id,kind) VALUES(v_owner,v_id,'profile_confirmed');END IF;
  v_result:=eclipsay_data.background_detail(v_owner,v_id);
 ELSIF p_action='delete' THEN
  IF (p_input->>'expectedVersion')::bigint IS DISTINCT FROM v_profile.version THEN RETURN jsonb_build_object('status','conflict');END IF;
  IF p_input->>'deleteRelatedHistory'='true' THEN
   UPDATE eclipsay_data.training_mutations SET response=jsonb_build_object('deleted',true) WHERE owner_id=v_owner AND session_id IN (SELECT id FROM eclipsay_data.training_sessions WHERE owner_id=v_owner AND (confirmed_profile_id=v_id OR background_snapshot->>'profileId'=v_id::text));
   DELETE FROM eclipsay_data.training_sessions WHERE owner_id=v_owner AND (confirmed_profile_id=v_id OR background_snapshot->>'profileId'=v_id::text);
  END IF;
  DELETE FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=v_id;
  UPDATE eclipsay_data.training_mutations SET response=jsonb_build_object('deleted',true) WHERE owner_id=v_owner AND profile_id=v_id;
  v_result:=jsonb_build_object('id',v_id,'deleted',true,'historyRetained',p_input->>'deleteRelatedHistory'<>'true');
 ELSIF p_action='question_register' THEN
  IF p_input->>'sessionId' IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM eclipsay_data.training_sessions WHERE owner_id=v_owner AND id=(p_input->>'sessionId')::uuid AND background_snapshot IS NOT NULL AND status='in_progress' AND version=(p_input->>'expectedVersion')::bigint) THEN RETURN jsonb_build_object('status','missing');END IF;
  ELSE
   IF NOT EXISTS(SELECT 1 FROM eclipsay_data.training_profiles WHERE owner_id=v_owner AND id=(p_input->>'profileId')::uuid AND status='confirmed' AND version=(p_input->>'profileVersion')::bigint) THEN RETURN jsonb_build_object('status','conflict');END IF;
  END IF;
  INSERT INTO eclipsay_data.generated_questions(id,owner_id,profile_id,profile_version,session_id,turn_index,question,source_refs,focus,job_digest,request_digest)
   VALUES((p_input->>'questionId')::uuid,v_owner,(p_input->>'profileId')::uuid,(p_input->>'profileVersion')::bigint,(p_input->>'sessionId')::uuid,(p_input->>'turnIndex')::integer,p_input->>'question',p_input->'sourceRefs',p_input->>'focus',p_input->>'jobDigest',p_input->>'requestDigest') RETURNING * INTO v_question;
  v_session_id:=v_question.session_id;v_id:=v_question.profile_id;v_result:=to_jsonb(v_question)-'owner_id';
 ELSE RETURN jsonb_build_object('status','invalid');END IF;
 INSERT INTO eclipsay_data.training_mutations(owner_id,idempotency_key,request_digest,profile_id,session_id,response) VALUES(v_owner,v_key,v_digest,v_id,v_session_id,v_result);
 RETURN jsonb_build_object('status','ok','data',v_result);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR check_violation OR not_null_violation OR unique_violation THEN RETURN jsonb_build_object('status','invalid');
END;$$;
REVOKE ALL ON FUNCTION public.eclipsay_background_action(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_background_action(text,text,jsonb) TO authenticated;


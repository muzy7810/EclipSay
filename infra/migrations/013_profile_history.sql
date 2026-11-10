-- Additive profile media only; never delete or rewrite old sessions/profiles.
ALTER TABLE eclipsay_data.profiles ADD COLUMN avatar_png text NOT NULL DEFAULT ''
 CHECK (avatar_png='' OR (octet_length(avatar_png)<=87406 AND avatar_png ~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$'));
CREATE OR REPLACE FUNCTION public.eclipsay_data_avatar_get()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_owner text:=eclipsay_data.require_owner();v_profile eclipsay_data.profiles;
BEGIN
 SELECT * INTO STRICT v_profile FROM eclipsay_data.profiles WHERE owner_id=v_owner;
 RETURN jsonb_build_object('status','ok','data',jsonb_build_object('avatarData',v_profile.avatar_png,'version',v_profile.version));
END; $$;
CREATE OR REPLACE FUNCTION public.eclipsay_data_avatar_patch(p_avatar text,p_expected_version bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_owner text:=eclipsay_data.require_owner();v_profile eclipsay_data.profiles;v_bytes bytea;w bigint;h bigint;
BEGIN
 IF p_avatar IS NULL OR p_expected_version IS NULL OR p_expected_version<1 OR octet_length(p_avatar)>87406 THEN RETURN jsonb_build_object('status','invalid');END IF;
 IF p_avatar<>'' THEN
  IF p_avatar !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$' THEN RETURN jsonb_build_object('status','invalid');END IF;
  BEGIN
   v_bytes:=decode(substring(p_avatar from 23),'base64');
   IF octet_length(v_bytes)<45 OR octet_length(v_bytes)>65536 OR encode(substring(v_bytes from 1 for 8),'hex')<>'89504e470d0a1a0a'
    OR encode(substring(v_bytes from 13 for 4),'hex')<>'49484452' THEN RETURN jsonb_build_object('status','invalid');END IF;
   w:=get_byte(v_bytes,16)::bigint*16777216+get_byte(v_bytes,17)*65536+get_byte(v_bytes,18)*256+get_byte(v_bytes,19);
   h:=get_byte(v_bytes,20)::bigint*16777216+get_byte(v_bytes,21)*65536+get_byte(v_bytes,22)*256+get_byte(v_bytes,23);
   IF w NOT BETWEEN 1 AND 128 OR h NOT BETWEEN 1 AND 128 THEN RETURN jsonb_build_object('status','invalid');END IF;
  EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('status','invalid');END;
 END IF;
 UPDATE eclipsay_data.profiles SET avatar_png=p_avatar WHERE owner_id=v_owner AND version=p_expected_version RETURNING * INTO v_profile;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','conflict');END IF;
 RETURN jsonb_build_object('status','ok','data',jsonb_build_object('avatarData',v_profile.avatar_png,'version',v_profile.version));
END; $$;
REVOKE ALL ON FUNCTION public.eclipsay_data_avatar_get() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.eclipsay_data_avatar_patch(text,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_data_avatar_get() TO authenticated;
GRANT EXECUTE ON FUNCTION public.eclipsay_data_avatar_patch(text,bigint) TO authenticated;

-- Match JavaScript trim/phone normalization, including non-breaking and full-width spaces.
CREATE OR REPLACE FUNCTION eclipsay_data.valid_public_nickname(p_name text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
 SELECT char_length(p_name)<=64
  AND char_length(btrim(p_name,E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))>0
  AND btrim(p_name,E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')<>'EclipSay用户'
  AND p_name !~ U&'[\0001-\001F\007F]' AND p_name !~ '[@＠]'
  AND translate(p_name,E' ().+-\t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF','') !~ '[0-9]{7,}'
$$;
REVOKE ALL ON FUNCTION eclipsay_data.valid_public_nickname(text) FROM PUBLIC,anon,authenticated;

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
          AND char_length(btrim(t.confirmed_answer,E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) > 0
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
      AND eclipsay_data.valid_public_nickname(p.display_name)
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
    jsonb_build_object('rank',(SELECT rank FROM ranked WHERE owner_id=v_owner AND training_days>0),
      'displayName',v_profile.display_name,'trainingDays',COALESCE((SELECT training_days FROM totals WHERE owner_id=v_owner),0))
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

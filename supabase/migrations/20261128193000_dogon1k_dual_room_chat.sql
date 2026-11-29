-- DOGON1K exclusive dual-room access and room-separated public chat.
ALTER TABLE public.community_messages ADD COLUMN IF NOT EXISTS room_key text;
UPDATE public.community_messages SET room_key=CASE WHEN upper(btrim(callsign)) ~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$' THEN '11m' ELSE 'ham' END WHERE room_key IS NULL;
ALTER TABLE public.community_messages ALTER COLUMN room_key SET DEFAULT 'ham', ALTER COLUMN room_key SET NOT NULL;
ALTER TABLE public.community_messages DROP CONSTRAINT IF EXISTS community_messages_room_key_check;
ALTER TABLE public.community_messages ADD CONSTRAINT community_messages_room_key_check CHECK(room_key IN ('ham','11m'));
CREATE INDEX IF NOT EXISTS community_messages_room_created_idx ON public.community_messages(room_key,created_at);
CREATE OR REPLACE FUNCTION public.post_community_message(p_callsign text,p_token uuid,p_body text,p_reply_to_callsign text,p_room text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $function$
DECLARE v_callsign text:=upper(btrim(coalesce(p_callsign,''))); v_body text:=btrim(coalesce(p_body,'')); v_room text:=lower(btrim(coalesce(p_room,''))); v_message public.community_messages%rowtype;
BEGIN
 IF p_token IS NULL OR length(v_body)<1 OR length(v_body)>500 THEN RETURN jsonb_build_object('ok',false,'reason','invalid_message'); END IF;
 IF v_room NOT IN ('ham','11m') THEN RETURN jsonb_build_object('ok',false,'reason','invalid_room'); END IF;
 IF NOT public.community_identity_authorized(v_callsign,p_token) THEN RETURN jsonb_build_object('ok',false,'reason','identity_mismatch'); END IF;
 IF public.community_is_blocked(v_callsign) THEN RETURN jsonb_build_object('ok',false,'reason','blocked'); END IF;
 IF EXISTS(SELECT 1 FROM public.community_moderation_roles WHERE callsign=v_callsign AND role='technical') OR v_callsign='LU1TSB/4RC978' THEN RETURN jsonb_build_object('ok',false,'reason','technical_identity'); END IF;
 IF v_callsign<>'DOGON1K' THEN
  IF EXISTS(SELECT 1 FROM public.community_account_identities WHERE upper(callsign)=v_callsign) THEN
   IF NOT EXISTS(SELECT 1 FROM public.community_account_identities WHERE upper(callsign)=v_callsign AND identity_type=v_room) THEN RETURN jsonb_build_object('ok',false,'reason','wrong_room'); END IF;
  ELSIF (v_room='11m')<>(v_callsign ~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$') THEN RETURN jsonb_build_object('ok',false,'reason','wrong_room');
  END IF;
 END IF;
 INSERT INTO public.community_messages(user_id,callsign,body,reply_to_callsign,room_key) VALUES(NULL,v_callsign,v_body,nullif(upper(btrim(coalesce(p_reply_to_callsign,''))),''),v_room) RETURNING * INTO v_message;
 RETURN jsonb_build_object('ok',true,'message',to_jsonb(v_message));
END;$function$;
REVOKE ALL ON FUNCTION public.post_community_message(text,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.post_community_message(text,uuid,text,text,text) TO anon,authenticated;
CREATE OR REPLACE FUNCTION public.post_community_message(p_callsign text,p_token uuid,p_body text,p_reply_to_callsign text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $function$
SELECT public.post_community_message(p_callsign,p_token,p_body,p_reply_to_callsign,CASE WHEN upper(btrim(coalesce(p_callsign,''))) ~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$' THEN '11m' ELSE 'ham' END);$function$;
CREATE OR REPLACE FUNCTION public.lb_voice_queue_action(p_callsign text,p_token uuid,p_room text,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions' AS $function$
declare v_call text:=upper(btrim(coalesce(p_callsign,''))); v_room text:=lower(coalesce(p_room,'')); v_action text:=lower(coalesce(p_action,'')); v_state public.lb_voice_room_state%rowtype; v_next public.lb_voice_queue%rowtype; v_position integer:=0; v_muted boolean:=false;
begin
 if v_room not in ('ham','11m') or v_action not in ('state','request','cancel','release') then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
 if p_token is null or not public.community_identity_authorized(v_call,p_token) then return jsonb_build_object('ok',false,'reason','identity_mismatch'); end if;
 if exists(select 1 from public.community_sanctions s where s.active and s.sanction_type='block' and upper(btrim(s.target_callsign))=v_call) then return jsonb_build_object('ok',false,'reason','blocked'); end if;
 if v_call<>'DOGON1K' then
  if exists(select 1 from public.community_account_identities i where upper(btrim(i.callsign))=v_call) then
   if not exists(select 1 from public.community_account_identities i where upper(btrim(i.callsign))=v_call and i.identity_type=v_room) then return jsonb_build_object('ok',false,'reason','wrong_room'); end if;
  elsif (v_room='11m')<>(v_call ~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$') then return jsonb_build_object('ok',false,'reason','wrong_room');
  end if;
 end if;
 select exists(select 1 from public.lb_voice_mutes m where m.room_key=v_room and m.callsign=v_call and m.expires_at>now()) into v_muted;
 if v_action='request' and v_muted then return jsonb_build_object('ok',false,'reason','muted'); end if;
 insert into public.lb_voice_room_state(room_key) values(v_room) on conflict do nothing;
 select * into v_state from public.lb_voice_room_state where room_key=v_room for update;
 delete from public.lb_voice_queue q where q.room_key=v_room and q.last_seen_at<now()-interval '120 seconds';
 if v_action='state' then update public.lb_voice_queue set last_seen_at=now() where room_key=v_room and device_token=p_token; end if;
 if v_state.active_token is not null and (v_state.active_until is null or v_state.active_until<=now()) then update public.lb_voice_room_state set active_callsign=null,active_token=null,active_until=null,courtesy_until=null,updated_at=now() where room_key=v_room returning * into v_state; end if;
 if v_action='request' then
  if v_state.active_token=p_token then return jsonb_build_object('ok',true,'status','transmitting','active_callsign',v_state.active_callsign,'active_until',v_state.active_until,'courtesy_until',null); end if;
  insert into public.lb_voice_queue(room_key,callsign,device_token,last_seen_at) values(v_room,v_call,p_token,now()) on conflict(room_key,device_token) do update set last_seen_at=now();
 elsif v_action='cancel' then delete from public.lb_voice_queue where room_key=v_room and device_token=p_token;
 elsif v_action='release' then
  if v_state.active_token=p_token then update public.lb_voice_room_state set active_callsign=null,active_token=null,active_until=null,courtesy_until=null,updated_at=now() where room_key=v_room returning * into v_state; end if;
  delete from public.lb_voice_queue where room_key=v_room and device_token=p_token;
 end if;
 if v_state.active_token is null then
  loop
   select q.* into v_next from public.lb_voice_queue q where q.room_key=v_room and not exists(select 1 from public.lb_voice_mutes m where m.room_key=v_room and m.callsign=q.callsign and m.expires_at>now()) order by q.requested_at,q.id limit 1 for update skip locked;
   exit when not found; delete from public.lb_voice_queue where id=v_next.id;
   if public.community_identity_authorized(v_next.callsign,v_next.device_token) then update public.lb_voice_room_state set active_callsign=v_next.callsign,active_token=v_next.device_token,active_until=now()+interval '30 seconds',courtesy_until=null,updated_at=now() where room_key=v_room returning * into v_state; exit; end if;
  end loop;
 end if;
 select count(*)::integer into v_position from public.lb_voice_queue q where q.room_key=v_room and (q.requested_at,q.id)<=(select x.requested_at,x.id from public.lb_voice_queue x where x.room_key=v_room and x.device_token=p_token limit 1);
 return jsonb_build_object('ok',true,'status',case when v_state.active_token=p_token then 'transmitting' when exists(select 1 from public.lb_voice_queue where room_key=v_room and device_token=p_token) then 'queued' else 'listening' end,'active_callsign',v_state.active_callsign,'active_until',v_state.active_until,'courtesy_until',null,'queue_position',case when exists(select 1 from public.lb_voice_queue where room_key=v_room and device_token=p_token) then v_position else 0 end,'queue',coalesce((select jsonb_agg(jsonb_build_object('callsign',q.callsign,'requested_at',q.requested_at) order by q.requested_at,q.id) from public.lb_voice_queue q where q.room_key=v_room),'[]'::jsonb));
end;$function$;

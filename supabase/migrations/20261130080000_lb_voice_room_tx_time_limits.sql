-- Configurable per-room maximum PTT duration. Active leases keep their original expiry.
create table if not exists public.lb_voice_room_settings (
  room_key text primary key check (room_key in ('ham','11m')),
  max_tx_seconds integer not null default 60 check (max_tx_seconds in (30,60,90,120,150,180)),
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table public.lb_voice_room_settings enable row level security;
revoke all on table public.lb_voice_room_settings from public, anon, authenticated;
insert into public.lb_voice_room_settings(room_key,max_tx_seconds)
values ('ham',60),('11m',60) on conflict(room_key) do nothing;

create or replace function public.lb_voice_get_room_settings(p_callsign text,p_token uuid,p_room text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_call text := upper(btrim(coalesce(p_callsign,'')));
  v_room text := lower(btrim(coalesce(p_room,'')));
  v_seconds integer;
  v_updated_by text;
  v_updated_at timestamptz;
  v_is_admin boolean;
begin
  if v_room not in ('ham','11m') or not public.community_identity_authorized(v_call,p_token) then
    return jsonb_build_object('ok',false,'reason','identity_mismatch');
  end if;
  v_is_admin := (v_room='ham' and v_call='LU1TSB') or (v_room='11m' and v_call='34RC879');
  insert into public.lb_voice_room_settings(room_key) values(v_room) on conflict(room_key) do nothing;
  select max_tx_seconds,updated_by,updated_at into v_seconds,v_updated_by,v_updated_at
  from public.lb_voice_room_settings where room_key=v_room;
  return jsonb_build_object('ok',true,'room',v_room,'max_tx_seconds',v_seconds,'updated_by',v_updated_by,'updated_at',v_updated_at,'is_admin',v_is_admin);
end;
$function$;

create or replace function public.lb_voice_set_room_tx_limit(p_callsign text,p_token uuid,p_room text,p_seconds integer)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_call text := upper(btrim(coalesce(p_callsign,'')));
  v_room text := lower(btrim(coalesce(p_room,'')));
begin
  if v_room not in ('ham','11m') or not public.community_identity_authorized(v_call,p_token) then
    return jsonb_build_object('ok',false,'reason','identity_mismatch');
  end if;
  if not ((v_room='ham' and v_call='LU1TSB') or (v_room='11m' and v_call='34RC879')) then
    return jsonb_build_object('ok',false,'reason','admin_required');
  end if;
  if p_seconds not in (30,60,90,120,150,180) then
    return jsonb_build_object('ok',false,'reason','invalid_duration');
  end if;
  insert into public.lb_voice_room_settings(room_key,max_tx_seconds,updated_by,updated_at)
  values(v_room,p_seconds,v_call,now())
  on conflict(room_key) do update set max_tx_seconds=excluded.max_tx_seconds,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
  return jsonb_build_object('ok',true,'room',v_room,'max_tx_seconds',p_seconds,'updated_by',v_call,'updated_at',now());
end;
$function$;

revoke all on function public.lb_voice_get_room_settings(text,uuid,text) from public;
revoke all on function public.lb_voice_set_room_tx_limit(text,uuid,text,integer) from public;
grant execute on function public.lb_voice_get_room_settings(text,uuid,text) to anon,authenticated,service_role;
grant execute on function public.lb_voice_set_room_tx_limit(text,uuid,text,integer) to anon,authenticated,service_role;

create or replace function public.lb_voice_queue_action(
  p_callsign text,p_token uuid,p_room text,p_action text,p_lease_id uuid,p_legacy boolean
) returns jsonb language plpgsql security definer set search_path to 'public','extensions'
as $function$
declare
  v_call text := upper(btrim(coalesce(p_callsign,'')));
  v_room text := lower(coalesce(p_room,''));
  v_action text := lower(coalesce(p_action,''));
  v_state public.lb_voice_room_state%rowtype;
  v_muted boolean := false;
  v_max_tx_seconds integer := 60;
begin
  if v_room not in ('ham','11m') or v_action not in ('state','request','cancel','release') then return jsonb_build_object('ok',false,'reason','invalid_request'); end if;
  if p_token is null or not public.community_identity_authorized(v_call,p_token) then return jsonb_build_object('ok',false,'reason','identity_mismatch'); end if;
  if exists(select 1 from public.community_sanctions s where s.active and s.sanction_type='block' and upper(btrim(s.target_callsign))=v_call) then
    return jsonb_build_object('ok',false,'reason','blocked');
  end if;
  if v_call <> 'DOGON1K' then
    if exists(select 1 from public.community_account_identities i where upper(btrim(i.callsign))=v_call) then
      if not exists(select 1 from public.community_account_identities i where upper(btrim(i.callsign))=v_call and i.identity_type=v_room) then return jsonb_build_object('ok',false,'reason','wrong_room'); end if;
    elsif (v_room='11m') <> (v_call ~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$') then return jsonb_build_object('ok',false,'reason','wrong_room');
    end if;
  end if;
  select exists(select 1 from public.lb_voice_mutes m where m.room_key=v_room and m.callsign=v_call and m.expires_at>now()) into v_muted;
  if v_action='request' and v_muted then return jsonb_build_object('ok',false,'reason','muted'); end if;
  insert into public.lb_voice_room_state(room_key) values(v_room) on conflict do nothing;
  select * into v_state from public.lb_voice_room_state where room_key=v_room for update;
  if v_state.active_token is not null and (v_state.active_until is null or v_state.active_until<=now()) then
    update public.lb_voice_room_state set active_callsign=null,active_token=null,active_until=null,active_lease_id=null,active_lease_legacy=false,courtesy_until=null,updated_at=now()
    where room_key=v_room returning * into v_state;
  end if;
  if v_action='request' then
    if v_state.active_token is not null and v_state.active_token<>p_token then
      return jsonb_build_object('ok',true,'status','occupied','active_callsign',v_state.active_callsign,'active_until',v_state.active_until,'queue_position',0,'queue','[]'::jsonb);
    end if;
    if v_state.active_token is null then
      select max_tx_seconds into v_max_tx_seconds from public.lb_voice_room_settings where room_key=v_room;
      v_max_tx_seconds := coalesce(v_max_tx_seconds,60);
      update public.lb_voice_room_state set active_callsign=v_call,active_token=p_token,active_until=now()+make_interval(secs=>v_max_tx_seconds),
        active_lease_id=gen_random_uuid(),active_lease_legacy=coalesce(p_legacy,false),courtesy_until=null,updated_at=now()
      where room_key=v_room returning * into v_state;
    elsif not coalesce(p_legacy,false) and v_state.active_lease_legacy then
      -- A modern client taking over a legacy lease must not extend the current turn.
      update public.lb_voice_room_state set active_lease_id=gen_random_uuid(),active_lease_legacy=false,updated_at=now()
      where room_key=v_room returning * into v_state;
    end if;
  elsif v_action='release' then
    if p_lease_id is not null and v_state.active_token=p_token and v_state.active_lease_id=p_lease_id then
      update public.lb_voice_room_state set active_callsign=null,active_token=null,active_until=null,active_lease_id=null,active_lease_legacy=false,courtesy_until=null,updated_at=now()
      where room_key=v_room returning * into v_state;
    end if;
  end if;
  return jsonb_build_object('ok',true,'status',case when v_state.active_token=p_token then 'transmitting' else 'listening' end,
    'active_callsign',v_state.active_callsign,'active_until',v_state.active_until,'courtesy_until',null,
    'lease_id',case when v_state.active_token=p_token then v_state.active_lease_id else null end,'queue_position',0,'queue','[]'::jsonb);
end;
$function$;

create table if not exists private.community_access_incidents (
  id uuid primary key default gen_random_uuid(),
  callsign text not null,
  stage text not null check (stage in ('recovery_attempted','recovery_storage_unavailable','recovery_failed','recovery_readback_failed','recovery_persist_failed','recovery_succeeded','historical_confirmed','historical_data_anomaly')),
  reason text not null default '',
  platform text not null default 'other' check (platform in ('android','ios','desktop','other')),
  source text not null default 'client' check (source in ('client','admin_history','data_audit')),
  status text not null default 'pending' check (status in ('pending','review','resolved')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text
);
create index if not exists community_access_incidents_callsign_created_idx on private.community_access_incidents(callsign, created_at desc);
create index if not exists community_access_incidents_created_idx on private.community_access_incidents(created_at desc);
revoke all on private.community_access_incidents from public, anon, authenticated;

create or replace function public.record_community_access_incident(p_callsign text,p_stage text,p_reason text default '',p_platform text default 'other')
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_callsign text := upper(btrim(coalesce(p_callsign,'')));
  v_stage text := lower(btrim(coalesce(p_stage,'')));
  v_reason text := left(regexp_replace(coalesce(p_reason,''), '[^a-zA-Z0-9_ -]', '', 'g'), 80);
  v_platform text := lower(btrim(coalesce(p_platform,'other')));
begin
  if v_stage not in ('recovery_attempted','recovery_storage_unavailable','recovery_failed','recovery_readback_failed','recovery_persist_failed','recovery_succeeded') then return jsonb_build_object('ok',true); end if;
  if v_platform not in ('android','ios','desktop','other') then v_platform := 'other'; end if;
  if length(v_callsign)<3 or length(v_callsign)>24 then return jsonb_build_object('ok',true); end if;
  if not exists(select 1 from public.community_call_signs s where upper(btrim(s.callsign))=v_callsign) then return jsonb_build_object('ok',true); end if;
  if (select count(*) from private.community_access_incidents i where i.callsign=v_callsign and i.created_at>now()-interval '5 minutes')>=30 then return jsonb_build_object('ok',true); end if;
  if exists(select 1 from private.community_access_incidents i where i.callsign=v_callsign and i.stage=v_stage and i.created_at>now()-interval '20 seconds') then return jsonb_build_object('ok',true); end if;
  insert into private.community_access_incidents(callsign,stage,reason,platform,source) values(v_callsign,v_stage,v_reason,v_platform,'client');
  return jsonb_build_object('ok',true);
end;
$function$;

create or replace function public.admin_list_community_access_incidents(p_callsign text,p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_actor text:=upper(btrim(coalesce(p_callsign,''))); v_result jsonb;
begin
  if p_token is null or coalesce(public.community_actor_role(v_actor,p_token),'')<>'admin' then return jsonb_build_object('ok',false,'reason','not_authorized'); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'callsign',g.callsign,'attempts',g.attempts,'first_at',g.first_at,'last_at',g.last_at,'status',g.status,
    'last_stage',g.last_stage,'last_reason',g.last_reason,'platform',g.platform,
    'events',(select coalesce(jsonb_agg(jsonb_build_object('stage',h.stage,'reason',h.reason,'platform',h.platform,'source',h.source,'status',h.status,'created_at',h.created_at) order by h.created_at desc),'[]'::jsonb)
      from (select i.stage,i.reason,i.platform,i.source,i.status,i.created_at from private.community_access_incidents i where i.callsign=g.callsign order by i.created_at desc limit 12) h)
  ) order by g.last_at desc),'[]'::jsonb) into v_result
  from (select i.callsign,count(*)::integer attempts,min(i.created_at) first_at,max(i.created_at) last_at,
    (array_agg(i.status order by i.created_at desc))[1] status,
    (array_agg(i.stage order by i.created_at desc))[1] last_stage,
    (array_agg(i.reason order by i.created_at desc))[1] last_reason,
    (array_agg(i.platform order by i.created_at desc))[1] platform
    from private.community_access_incidents i group by i.callsign order by max(i.created_at) desc limit 200) g;
  return jsonb_build_object('ok',true,'incidents',v_result);
end;
$function$;

create or replace function public.admin_update_community_access_incident(p_callsign text,p_token uuid,p_target_callsign text,p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_actor text:=upper(btrim(coalesce(p_callsign,''))); v_target text:=upper(btrim(coalesce(p_target_callsign,''))); v_status text:=lower(btrim(coalesce(p_status,'')));
begin
  if p_token is null or coalesce(public.community_actor_role(v_actor,p_token),'')<>'admin' then return jsonb_build_object('ok',false,'reason','not_authorized'); end if;
  if v_status not in ('pending','review','resolved') or length(v_target)<3 then return jsonb_build_object('ok',false,'reason','invalid'); end if;
  update private.community_access_incidents set status=v_status,resolved_at=case when v_status='resolved' then now() else null end,resolved_by=case when v_status='resolved' then v_actor else null end where callsign=v_target;
  return jsonb_build_object('ok',true,'updated',found);
end;
$function$;

revoke all on function public.record_community_access_incident(text,text,text,text) from public;
grant execute on function public.record_community_access_incident(text,text,text,text) to anon,authenticated;
revoke all on function public.admin_list_community_access_incidents(text,uuid) from public;
grant execute on function public.admin_list_community_access_incidents(text,uuid) to anon,authenticated;
revoke all on function public.admin_update_community_access_incident(text,uuid,text,text) from public;
grant execute on function public.admin_update_community_access_incident(text,uuid,text,text) to anon,authenticated;

insert into private.community_access_incidents(callsign,stage,reason,platform,source,status)
select 'LU5TBD','historical_confirmed','user_reported_rewelcome_after_admin_recovery','other','admin_history','pending'
where not exists(select 1 from private.community_access_incidents where callsign='LU5TBD' and stage='historical_confirmed');
insert into private.community_access_incidents(callsign,stage,reason,platform,source,status)
select v.callsign,'historical_data_anomaly','registered_callsign_without_device_row','other','data_audit','review'
from (values('5EK318'),('4RC978')) v(callsign)
where not exists(select 1 from private.community_access_incidents i where i.callsign=v.callsign and i.stage='historical_data_anomaly');

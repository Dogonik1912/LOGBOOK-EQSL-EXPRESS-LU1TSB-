-- Synchronized, private contest archives. Access is only through the authenticated
-- server endpoint, which validates the LogBook identity token before using service_role.
create schema if not exists private;

create table if not exists private.logbook_contest_archives (
  owner_callsign text not null references public.community_call_signs(callsign) on delete cascade,
  log_id text not null check (length(log_id) between 1 and 128),
  station_callsign text not null check (length(station_callsign) between 3 and 40),
  station_type text not null check (station_type in ('ham','11m')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  client_updated_at timestamptz not null default now(),
  server_received_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (owner_callsign, log_id)
);
alter table private.logbook_contest_archives enable row level security;
revoke all on table private.logbook_contest_archives from public, anon, authenticated;
grant usage on schema private to service_role;
grant all on table private.logbook_contest_archives to service_role;
create index if not exists logbook_contest_archives_owner_updated_idx
  on private.logbook_contest_archives (owner_callsign, client_updated_at desc);
comment on table private.logbook_contest_archives is
  'Private per-account contest logs synchronized across LogBook devices through authenticated server API.';

create or replace function private.logbook_contest_archives_list(p_owner_callsign text)
returns table (log_id text, station_callsign text, station_type text, payload jsonb, client_updated_at timestamptz, deleted_at timestamptz)
language sql stable security invoker set search_path = public, private, pg_temp
as $function$
  select a.log_id, a.station_callsign, a.station_type, a.payload, a.client_updated_at, a.deleted_at
  from private.logbook_contest_archives a
  where a.owner_callsign = upper(btrim(coalesce(p_owner_callsign, '')))
  order by a.client_updated_at desc limit 1000;
$function$;

create or replace function public.logbook_contest_archive_upsert(
  p_owner_callsign text, p_log_id text, p_station_callsign text, p_station_type text,
  p_payload jsonb, p_client_updated_at timestamptz
)
returns boolean language plpgsql security invoker set search_path = public, private, pg_temp
as $function$
declare v_saved boolean := false;
begin
  insert into private.logbook_contest_archives (owner_callsign, log_id, station_callsign, station_type, payload, client_updated_at, server_received_at, deleted_at)
  values (upper(btrim(p_owner_callsign)), p_log_id, upper(btrim(p_station_callsign)), p_station_type, p_payload, coalesce(p_client_updated_at, now()), now(), null)
  on conflict (owner_callsign, log_id) do update set
    station_callsign = excluded.station_callsign, station_type = excluded.station_type,
    payload = excluded.payload, client_updated_at = excluded.client_updated_at,
    server_received_at = now(), deleted_at = null
  where private.logbook_contest_archives.client_updated_at <= excluded.client_updated_at
  returning true into v_saved;
  return coalesce(v_saved, false);
end;
$function$;

create or replace function public.logbook_contest_archive_delete(p_owner_callsign text, p_log_id text)
returns timestamptz language plpgsql security invoker set search_path = public, private, pg_temp
as $function$
declare v_deleted timestamptz;
begin
  update private.logbook_contest_archives set deleted_at = now(), client_updated_at = now(), server_received_at = now()
  where owner_callsign = upper(btrim(p_owner_callsign)) and log_id = p_log_id
  returning deleted_at into v_deleted;
  return v_deleted;
end;
$function$;

revoke all on function private.logbook_contest_archives_list(text) from public, anon, authenticated;
revoke all on function public.logbook_contest_archive_upsert(text,text,text,text,jsonb,timestamptz) from public, anon, authenticated;
revoke all on function public.logbook_contest_archive_delete(text,text) from public, anon, authenticated;
grant execute on function private.logbook_contest_archives_list(text) to service_role;
grant execute on function public.logbook_contest_archive_upsert(text,text,text,text,jsonb,timestamptz) to service_role;
grant execute on function public.logbook_contest_archive_delete(text,text) to service_role;

-- Synchronized, private contest archives. Access is only through the authenticated
-- server endpoint, which validates the LogBook identity token before using service_role.
create table if not exists public.logbook_contest_archives (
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
alter table public.logbook_contest_archives enable row level security;
revoke all on table public.logbook_contest_archives from anon, authenticated;
grant all on table public.logbook_contest_archives to service_role;
create index if not exists logbook_contest_archives_owner_updated_idx
  on public.logbook_contest_archives (owner_callsign, client_updated_at desc);
comment on table public.logbook_contest_archives is
  'Private per-account contest logs synchronized across LogBook devices through authenticated server API.';

-- Durable QSO storage used by the FT8 Bridge sync endpoint.
-- Existing localStorage records remain untouched; this is an additive server-side store.

create table if not exists public.logbook_qsos (
  callsign text not null check (callsign = upper(btrim(callsign)) and length(callsign) between 3 and 24),
  client_qso_id text not null check (length(client_qso_id) between 1 and 128),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  client_updated_at timestamptz not null default now(),
  server_received_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (callsign, client_qso_id)
);

create index if not exists logbook_qsos_station_received_idx
  on public.logbook_qsos (callsign, server_received_at desc)
  where deleted_at is null;

alter table public.logbook_qsos enable row level security;
revoke all on public.logbook_qsos from anon, authenticated;

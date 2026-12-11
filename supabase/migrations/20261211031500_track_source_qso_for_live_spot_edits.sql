alter table public.live_qso_spots
  add column if not exists source_qso_id text;

create unique index if not exists live_qso_spots_station_source_qso_uidx
  on public.live_qso_spots (station_callsign, source_qso_id);

comment on column public.live_qso_spots.source_qso_id is
  'Local LogBook QSO ID used to replace a previously published spot when that QSO is edited.';

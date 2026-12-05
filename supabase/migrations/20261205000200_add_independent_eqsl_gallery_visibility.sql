alter table public.community_profile_eqsl_gallery add column if not exists is_visible boolean not null default true;
create index if not exists community_profile_eqsl_gallery_visible_idx on public.community_profile_eqsl_gallery (recipient_callsign, station_type, received_at desc) where is_visible = true;

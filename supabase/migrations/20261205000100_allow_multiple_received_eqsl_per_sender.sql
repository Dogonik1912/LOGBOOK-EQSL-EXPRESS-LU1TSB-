alter table public.community_profile_eqsl_gallery
  drop constraint if exists community_profile_eqsl_gallery_pkey;

-- Una fila por tarjeta compartida, no una fila por pareja de estaciones.
-- Los registros existentes permanecen intactos; source_share_id ya identifica cada entrega.
alter table public.community_profile_eqsl_gallery
  add constraint community_profile_eqsl_gallery_pkey
  primary key (recipient_callsign, source_share_id);

create index if not exists community_profile_eqsl_gallery_recipient_type_received_idx
  on public.community_profile_eqsl_gallery (recipient_callsign, station_type, received_at desc);

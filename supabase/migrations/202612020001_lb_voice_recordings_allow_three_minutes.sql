alter table public.lb_voice_recordings drop constraint if exists lb_voice_recordings_duration_ms_check;

alter table public.lb_voice_recordings
  add constraint lb_voice_recordings_duration_ms_check
  check (duration_ms >= 1 and duration_ms <= 180000);

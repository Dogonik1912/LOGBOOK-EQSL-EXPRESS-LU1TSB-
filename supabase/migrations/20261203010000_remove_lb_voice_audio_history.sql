-- Remove LB COMUNICACION audio history and its scheduled maintenance.
do $$
declare v_job record;
begin
  for v_job in select jobid from cron.job where jobname = 'lb-voice-daily-cleanup'
  loop
    perform cron.unschedule(v_job.jobid);
  end loop;
end $$;

drop function if exists public.lb_voice_has_consent(text, uuid);
drop function if exists public.lb_voice_accept_consent(text, uuid);

drop table if exists public.lb_voice_recording_personal_hidden;
drop table if exists public.lb_voice_recording_personal_reads;
drop table if exists public.lb_voice_recording_reads;
drop table if exists public.lb_voice_recording_preferences;
drop table if exists public.lb_voice_recordings;
drop table if exists public.lb_voice_cleanup_state;
drop table if exists public.lb_voice_consents;

delete from vault.secrets where name = 'lb_voice_publishable_key';

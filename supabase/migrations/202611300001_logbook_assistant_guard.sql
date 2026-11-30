create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.logbook_assistant_guard (
  user_key text primary key,
  off_topic_count integer not null default 0 check (off_topic_count between 0 and 3),
  window_started_at timestamptz,
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table private.logbook_assistant_guard enable row level security;
revoke all on table private.logbook_assistant_guard from public, anon, authenticated;
grant select, insert, update on table private.logbook_assistant_guard to service_role;

create or replace function public.logbook_assistant_guard(p_user_key text, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  current_state private.logbook_assistant_guard%rowtype;
  now_at timestamptz := clock_timestamp();
  next_count integer;
  next_window timestamptz;
  next_block timestamptz;
begin
  if p_user_key is null or length(trim(p_user_key)) < 3 or length(p_user_key) > 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid_user');
  end if;
  if p_action not in ('status', 'off_topic') then
    return jsonb_build_object('ok', false, 'error', 'invalid_action');
  end if;
  if p_action = 'status' then
    select * into current_state from private.logbook_assistant_guard where user_key = p_user_key;
    if not found then
      return jsonb_build_object('ok', true, 'blocked', false, 'warning_count', 0);
    end if;
    if current_state.blocked_until is not null and current_state.blocked_until <= now_at then
      update private.logbook_assistant_guard
      set off_topic_count = 0, window_started_at = null, blocked_until = null, updated_at = now_at
      where user_key = p_user_key;
      return jsonb_build_object('ok', true, 'blocked', false, 'warning_count', 0);
    end if;
    return jsonb_build_object(
      'ok', true,
      'blocked', current_state.blocked_until is not null and current_state.blocked_until > now_at,
      'warning_count', current_state.off_topic_count,
      'blocked_until', current_state.blocked_until
    );
  end if;
  insert into private.logbook_assistant_guard(user_key) values (p_user_key)
  on conflict (user_key) do nothing;
  select * into current_state from private.logbook_assistant_guard
  where user_key = p_user_key for update;
  if current_state.blocked_until is not null and current_state.blocked_until > now_at then
    return jsonb_build_object('ok', true, 'blocked', true,
      'warning_count', current_state.off_topic_count, 'blocked_until', current_state.blocked_until);
  end if;
  if current_state.window_started_at is null or current_state.window_started_at <= now_at - interval '24 hours' then
    next_count := 1;
    next_window := now_at;
  else
    next_count := least(current_state.off_topic_count + 1, 3);
    next_window := current_state.window_started_at;
  end if;
  next_block := case when next_count >= 3 then now_at + interval '24 hours' else null end;
  update private.logbook_assistant_guard
  set off_topic_count = next_count, window_started_at = next_window,
      blocked_until = next_block, updated_at = now_at
  where user_key = p_user_key;
  return jsonb_build_object('ok', true, 'blocked', next_block is not null,
    'warning_count', next_count, 'blocked_until', next_block);
end;
$function$;

revoke all on function public.logbook_assistant_guard(text, text) from public, anon, authenticated;
grant execute on function public.logbook_assistant_guard(text, text) to service_role;

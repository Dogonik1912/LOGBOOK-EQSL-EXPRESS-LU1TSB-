-- Shared Mónica assistant memory across validated devices.
-- Access is mediated by token-checked RPCs; direct table access remains disabled.
create table if not exists public.logbook_assistant_memory (
  callsign text primary key check (char_length(callsign) between 3 and 24),
  messages jsonb not null default '[]'::jsonb check (jsonb_typeof(messages) = 'array'),
  learnings jsonb not null default '[]'::jsonb check (jsonb_typeof(learnings) = 'array'),
  updated_at timestamptz not null default now()
);

alter table public.logbook_assistant_memory enable row level security;
revoke all on table public.logbook_assistant_memory from public, anon, authenticated;

create or replace function public.logbook_assistant_memory_get(p_callsign text, p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_callsign text := upper(btrim(coalesce(p_callsign, '')));
  v_row public.logbook_assistant_memory%rowtype;
begin
  if p_token is null or not public.community_identity_authorized(v_callsign, p_token) then
    return jsonb_build_object('ok', false, 'reason', 'identity_mismatch');
  end if;

  select * into v_row
  from public.logbook_assistant_memory
  where callsign = v_callsign;

  if not found then
    return jsonb_build_object('ok', true, 'messages', '[]'::jsonb, 'learnings', '[]'::jsonb, 'updated_at', null);
  end if;

  return jsonb_build_object(
    'ok', true,
    'messages', v_row.messages,
    'learnings', v_row.learnings,
    'updated_at', v_row.updated_at
  );
end;
$$;

create or replace function public.logbook_assistant_memory_save(
  p_callsign text,
  p_token uuid,
  p_messages jsonb,
  p_learnings jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_callsign text := upper(btrim(coalesce(p_callsign, '')));
  v_old_messages jsonb := '[]'::jsonb;
  v_old_learnings jsonb := '[]'::jsonb;
  v_messages jsonb := '[]'::jsonb;
  v_learnings jsonb := '[]'::jsonb;
begin
  if p_token is null or not public.community_identity_authorized(v_callsign, p_token) then
    return jsonb_build_object('ok', false, 'reason', 'identity_mismatch');
  end if;
  if jsonb_typeof(coalesce(p_messages, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_learnings, '[]'::jsonb)) <> 'array'
     or pg_column_size(coalesce(p_messages, '[]'::jsonb)) > 30000
     or pg_column_size(coalesce(p_learnings, '[]'::jsonb)) > 12000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_payload');
  end if;

  select messages, learnings into v_old_messages, v_old_learnings
  from public.logbook_assistant_memory
  where callsign = v_callsign;
  v_old_messages := coalesce(v_old_messages, '[]'::jsonb);
  v_old_learnings := coalesce(v_old_learnings, '[]'::jsonb);

  with candidates as (
    select value as item
    from jsonb_array_elements(v_old_messages || coalesce(p_messages, '[]'::jsonb))
    where jsonb_typeof(value) = 'object'
      and length(coalesce(value->>'id', '')) between 1 and 80
      and value->>'role' in ('user', 'assistant')
      and length(coalesce(value->>'text', '')) <= 1000
  ), deduplicated as (
    select distinct on (item->>'id') item
    from candidates
    order by item->>'id', coalesce(item->>'createdAt', '') desc
  ), latest as (
    select item
    from deduplicated
    order by coalesce(item->>'createdAt', '') desc, item->>'id' desc
    limit 40
  )
  select coalesce(jsonb_agg(item order by coalesce(item->>'createdAt', ''), item->>'id'), '[]'::jsonb)
  into v_messages
  from latest;

  with candidates as (
    select value as item
    from jsonb_array_elements(v_old_learnings || coalesce(p_learnings, '[]'::jsonb))
    where jsonb_typeof(value) = 'object'
      and length(coalesce(value->>'id', '')) between 1 and 80
      and length(coalesce(value->>'question', '')) between 1 and 300
      and length(coalesce(value->>'answer', '')) between 1 and 1000
  ), deduplicated as (
    select distinct on (item->>'id') item
    from candidates
    order by item->>'id', coalesce(item->>'savedAt', '') desc
  ), latest as (
    select item
    from deduplicated
    order by coalesce(item->>'savedAt', '') desc, item->>'id' desc
    limit 6
  )
  select coalesce(jsonb_agg(item order by coalesce(item->>'savedAt', ''), item->>'id'), '[]'::jsonb)
  into v_learnings
  from latest;

  insert into public.logbook_assistant_memory(callsign, messages, learnings, updated_at)
  values (v_callsign, v_messages, v_learnings, now())
  on conflict (callsign) do update
    set messages = excluded.messages,
        learnings = excluded.learnings,
        updated_at = excluded.updated_at;

  return jsonb_build_object('ok', true, 'messages', v_messages, 'learnings', v_learnings);
end;
$$;

revoke all on function public.logbook_assistant_memory_get(text, uuid) from public;
revoke all on function public.logbook_assistant_memory_save(text, uuid, jsonb, jsonb) from public;
grant execute on function public.logbook_assistant_memory_get(text, uuid) to anon, authenticated;
grant execute on function public.logbook_assistant_memory_save(text, uuid, jsonb, jsonb) to anon, authenticated;

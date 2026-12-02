create table if not exists public.community_new_registration_notices (
  id bigint generated always as identity primary key,
  callsign text not null unique,
  identity_type text not null check (identity_type in ('ham', '11m')),
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.community_new_registration_notices enable row level security;
revoke all on public.community_new_registration_notices from public, anon, authenticated;

create or replace function public.capture_new_community_registration()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_callsign text := upper(btrim(new.callsign));
  v_type text;
begin
  v_type := case
    when v_callsign ~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$' then '11m'
    else 'ham'
  end;
  insert into public.community_new_registration_notices(callsign, identity_type)
  values (v_callsign, v_type)
  on conflict (callsign) do nothing;
  return new;
end;
$$;

drop trigger if exists community_new_registration_notice_after_insert on public.community_call_signs;
create trigger community_new_registration_notice_after_insert
after insert on public.community_call_signs
for each row execute function public.capture_new_community_registration();

create or replace function public.get_new_community_registration_notices(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_callsign text;
  v_unread bigint;
  v_list jsonb;
begin
  if p_token is null then raise exception 'forbidden'; end if;
  select upper(btrim(d.callsign)) into v_callsign
  from public.community_call_sign_devices d
  where d.identity_token = p_token
  limit 1;
  if v_callsign is distinct from 'LU1TSB' then raise exception 'forbidden'; end if;

  select count(*) into v_unread
  from public.community_new_registration_notices
  where not is_read;

  select coalesce(jsonb_agg(jsonb_build_object(
    'callsign', callsign,
    'identity_type', identity_type
  ) order by id desc), '[]'::jsonb)
  into v_list
  from public.community_new_registration_notices;

  return jsonb_build_object('unread_count', v_unread, 'callsigns', v_list);
end;
$$;

create or replace function public.mark_new_community_registration_notices_seen(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_callsign text;
begin
  if p_token is null then raise exception 'forbidden'; end if;
  select upper(btrim(d.callsign)) into v_callsign
  from public.community_call_sign_devices d
  where d.identity_token = p_token
  limit 1;
  if v_callsign is distinct from 'LU1TSB' then raise exception 'forbidden'; end if;

  update public.community_new_registration_notices
  set is_read = true
  where not is_read;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.get_new_community_registration_notices(uuid) from public;
revoke all on function public.mark_new_community_registration_notices_seen(uuid) from public;
grant execute on function public.get_new_community_registration_notices(uuid) to anon, authenticated;
grant execute on function public.mark_new_community_registration_notices_seen(uuid) to anon, authenticated;

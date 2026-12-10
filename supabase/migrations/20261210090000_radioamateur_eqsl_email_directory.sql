-- Shared eQSL email directory for verified ham identities only.
alter table public.community_call_sign_profiles add column if not exists email text;

create table if not exists public.community_eqsl_email_directory (
  callsign text not null,
  email text not null,
  source text not null default 'eqsl_mailto',
  submitted_by text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint community_eqsl_email_directory_pk primary key (callsign, email),
  constraint community_eqsl_email_directory_email_check check (
    email = btrim(email) and length(email) <= 254 and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  constraint community_eqsl_email_directory_source_check check (source in ('profile','eqsl_mailto','historical_qso'))
);
create unique index if not exists community_eqsl_email_one_primary_per_callsign
  on public.community_eqsl_email_directory(callsign) where is_primary;
alter table public.community_eqsl_email_directory enable row level security;
revoke all on public.community_eqsl_email_directory from anon, authenticated;

create or replace function public.community_is_ham_identity_for_token(p_callsign text, p_token uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp
as $$
  select p_token is not null
    and public.community_identity_authorized(upper(btrim(coalesce(p_callsign,''))), p_token)
    and exists (
      select 1 from jsonb_array_elements(public.community_account_identities(p_token)) as identity_row
      where upper(btrim(identity_row->>'callsign')) = upper(btrim(coalesce(p_callsign,'')))
        and identity_row->>'identity_type' = 'ham'
    );
$$;

create or replace function public.save_community_eqsl_email(p_callsign text, p_token uuid, p_email text)
returns jsonb language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_call text := upper(btrim(coalesce(p_callsign,'')));
  v_email text := lower(btrim(coalesce(p_email,'')));
begin
  if not public.community_is_ham_identity_for_token(v_call, p_token) then
    return jsonb_build_object('ok',false,'reason','ham_identity_required');
  end if;
  if v_email <> '' and (length(v_email)>254 or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    return jsonb_build_object('ok',false,'reason','invalid_email');
  end if;
  if v_email = '' then
    update public.community_eqsl_email_directory set is_primary=false, updated_at=now()
      where callsign=v_call and is_primary;
    update public.community_call_sign_profiles set email=null, updated_at=now() where callsign=v_call;
    return jsonb_build_object('ok',true,'cleared',true);
  end if;
  insert into public.community_call_sign_profiles(callsign,email,updated_at)
    values(v_call,v_email,now())
    on conflict(callsign) do update set email=excluded.email, updated_at=now();
  update public.community_eqsl_email_directory set is_primary=false, updated_at=now()
    where callsign=v_call and is_primary and email<>v_email;
  insert into public.community_eqsl_email_directory(callsign,email,source,submitted_by,is_primary,updated_at)
    values(v_call,v_email,'profile',v_call,true,now())
    on conflict(callsign,email) do update set source='profile', submitted_by=v_call, is_primary=true, updated_at=now();
  return jsonb_build_object('ok',true);
end;
$$;

create or replace function public.record_community_eqsl_recipient_email(
  p_sender_callsign text, p_token uuid, p_recipient_callsign text, p_email text
)
returns jsonb language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_sender text := upper(btrim(coalesce(p_sender_callsign,'')));
  v_recipient text := upper(btrim(coalesce(p_recipient_callsign,'')));
  v_email text := lower(btrim(coalesce(p_email,'')));
  v_primary_exists boolean;
  v_target_ham boolean;
begin
  if not public.community_is_ham_identity_for_token(v_sender,p_token) then
    return jsonb_build_object('ok',false,'reason','ham_identity_required');
  end if;
  select exists (
    select 1 from public.community_account_identities i
    where upper(btrim(i.callsign))=v_recipient and i.identity_type='ham'
  ) or (
    exists(select 1 from public.community_call_signs c where upper(btrim(c.callsign))=v_recipient)
    and v_recipient ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$'
    and v_recipient !~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$'
  ) into v_target_ham;
  if not v_target_ham then return jsonb_build_object('ok',false,'reason','ham_recipient_required'); end if;
  if length(v_email)>254 or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    return jsonb_build_object('ok',false,'reason','invalid_email');
  end if;
  select exists(select 1 from public.community_eqsl_email_directory d where d.callsign=v_recipient and d.is_primary)
    into v_primary_exists;
  insert into public.community_eqsl_email_directory(callsign,email,source,submitted_by,is_primary,updated_at)
    values(v_recipient,v_email,'eqsl_mailto',v_sender,not v_primary_exists,now())
    on conflict(callsign,email) do update set updated_at=now();
  return jsonb_build_object('ok',true);
end;
$$;

create or replace function public.lookup_community_eqsl_email(
  p_callsign text, p_token uuid, p_target_callsign text
)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_call text := upper(btrim(coalesce(p_callsign,'')));
  v_target text := upper(btrim(coalesce(p_target_callsign,'')));
  v_email text;
  v_target_ham boolean;
begin
  if not public.community_is_ham_identity_for_token(v_call,p_token) then
    return jsonb_build_object('ok',false,'reason','ham_identity_required');
  end if;
  select exists (
    select 1 from public.community_account_identities i
    where upper(btrim(i.callsign))=v_target and i.identity_type='ham'
  ) or (
    exists(select 1 from public.community_call_signs c where upper(btrim(c.callsign))=v_target)
    and v_target ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$'
    and v_target !~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$'
  ) into v_target_ham;
  if not v_target_ham then return jsonb_build_object('ok',false,'reason','ham_recipient_required'); end if;
  select d.email into v_email from public.community_eqsl_email_directory d
    where d.callsign=v_target order by d.is_primary desc,d.updated_at desc limit 1;
  return jsonb_build_object('ok',true,'email',v_email);
end;
$$;

create or replace function public.backfill_community_eqsl_emails(p_token uuid, p_records jsonb)
returns jsonb language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  item jsonb;
  v_sender text;
  v_recipient text;
  v_email text;
  v_added integer := 0;
begin
  if p_token is null or jsonb_typeof(p_records) <> 'array' then
    return jsonb_build_object('ok',false,'reason','invalid_payload');
  end if;
  for item in select value from jsonb_array_elements(p_records) limit 500 loop
    v_sender := upper(btrim(coalesce(item->>'stationCallsign','')));
    v_recipient := upper(btrim(coalesce(item->>'callsign','')));
    v_email := lower(btrim(coalesce(item->>'email','')));
    if not public.community_is_ham_identity_for_token(v_sender,p_token)
       or not coalesce((item->>'qslSent')::boolean,false)
       or length(v_email)>254
       or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
       or v_recipient !~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$'
       or v_recipient ~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$'
       or not exists(select 1 from public.community_call_signs c where upper(btrim(c.callsign))=v_recipient)
    then continue; end if;
    insert into public.community_eqsl_email_directory(callsign,email,source,submitted_by,is_primary,updated_at)
      values(v_recipient,v_email,'historical_qso',v_sender,
        not exists(select 1 from public.community_eqsl_email_directory d where d.callsign=v_recipient and d.is_primary),now())
      on conflict(callsign,email) do update set updated_at=now();
    v_added := v_added + 1;
  end loop;
  return jsonb_build_object('ok',true,'processed',v_added);
end;
$$;

grant execute on function public.community_is_ham_identity_for_token(text,uuid) to anon, authenticated;
grant execute on function public.save_community_eqsl_email(text,uuid,text) to anon, authenticated;
grant execute on function public.record_community_eqsl_recipient_email(text,uuid,text,text) to anon, authenticated;
grant execute on function public.lookup_community_eqsl_email(text,uuid,text) to anon, authenticated;
grant execute on function public.backfill_community_eqsl_emails(uuid,jsonb) to anon, authenticated;

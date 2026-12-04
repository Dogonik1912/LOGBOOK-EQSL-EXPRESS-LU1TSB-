-- Direct access by registered callsign on up to two installations.
-- A third installation must be authorized with a one-time code from either active device.
create or replace function public.register_community_callsign(p_callsign text, p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_callsign text := upper(trim(coalesce(p_callsign, '')));
  v_existing_token uuid;
  v_existing_callsign text;
  v_division integer;
  v_valid_11m boolean := false;
  v_valid_ham boolean := false;
  v_device_count integer;
begin
  if p_token is null or length(v_callsign) < 3 or length(v_callsign) > 24 then
    return jsonb_build_object('ok', false, 'reason', 'invalid_format');
  end if;
  if public.community_is_blocked(v_callsign) then
    return jsonb_build_object('ok', false, 'reason', 'blocked');
  end if;
  if v_callsign ~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$' then
    v_division := substring(v_callsign from '^([0-9]{1,3})')::integer;
    v_valid_11m := v_division between 1 and 99;
  end if;
  v_valid_ham := v_callsign ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,4}(/[A-Z0-9]{1,4})?$';
  if v_callsign <> 'DOGON1K' and not (v_valid_11m or v_valid_ham) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_format');
  end if;
  if exists (select 1 from public.community_call_sign_devices d where upper(btrim(d.callsign)) = v_callsign and d.identity_token = p_token) then
    return jsonb_build_object('ok', true, 'callsign', v_callsign);
  end if;
  select callsign into v_existing_callsign from public.community_call_signs where identity_token = p_token limit 1;
  if v_existing_callsign is not null and upper(v_existing_callsign) <> v_callsign then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  select identity_token into v_existing_token from public.community_call_signs where upper(callsign) = v_callsign limit 1 for update;
  if v_existing_token is not null then
    select count(*) into v_device_count from public.community_call_sign_devices where upper(btrim(callsign)) = v_callsign;
    if v_device_count >= 2 then
      return jsonb_build_object('ok', false, 'reason', 'device_limit');
    end if;
    insert into public.community_call_sign_devices(callsign, identity_token) values (v_callsign, p_token)
    on conflict (callsign, identity_token) do nothing;
    return jsonb_build_object('ok', true, 'callsign', v_callsign);
  end if;
  begin
    insert into public.community_call_signs(callsign, identity_token) values (v_callsign, p_token);
    insert into public.community_call_sign_devices(callsign, identity_token) values (v_callsign, p_token);
  exception when unique_violation then
    select identity_token into v_existing_token from public.community_call_signs where upper(callsign) = v_callsign limit 1;
    if v_existing_token = p_token then
      insert into public.community_call_sign_devices(callsign, identity_token) values (v_callsign, p_token)
      on conflict (callsign, identity_token) do nothing;
      return jsonb_build_object('ok', true, 'callsign', v_callsign);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'taken');
  end;
  return jsonb_build_object('ok', true, 'callsign', v_callsign);
end;
$function$;

create or replace function public.issue_community_device_recovery(p_callsign text, p_authorized_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_callsign text := upper(trim(coalesce(p_callsign, '')));
  v_code text;
  v_count integer;
begin
  if p_authorized_token is null or v_callsign = '' then
    return jsonb_build_object('ok', false, 'reason', 'not_authorized');
  end if;
  if not exists (select 1 from public.community_call_sign_devices d where upper(btrim(d.callsign)) = v_callsign and d.identity_token = p_authorized_token) then
    return jsonb_build_object('ok', false, 'reason', 'not_authorized');
  end if;
  select count(*) into v_count from public.community_call_sign_devices d where upper(btrim(d.callsign)) = v_callsign;
  if v_count <> 2 then
    return jsonb_build_object('ok', false, 'reason', 'device_state');
  end if;
  v_code := upper(encode(extensions.gen_random_bytes(4), 'hex'));
  delete from private.community_device_recovery_challenges c where c.callsign = v_callsign and c.consumed_at is null;
  insert into private.community_device_recovery_challenges(callsign, authorized_token, code_hash, expires_at)
  values (v_callsign, p_authorized_token, encode(extensions.digest(v_code || ':' || p_authorized_token::text, 'sha256'), 'hex'), now() + interval '10 minutes');
  return jsonb_build_object('ok', true, 'callsign', v_callsign, 'code', v_code, 'expires_in_seconds', 600);
end;
$function$;

create or replace function public.redeem_community_device_recovery(p_callsign text, p_code text, p_new_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_callsign text := upper(trim(coalesce(p_callsign, '')));
  v_code text := upper(trim(coalesce(p_code, '')));
  v_canonical_token uuid;
  v_challenge private.community_device_recovery_challenges%rowtype;
  v_count integer;
begin
  if p_new_token is null or v_callsign = '' or v_code !~ '^[A-F0-9]{8}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;
  select s.identity_token into v_canonical_token from public.community_call_signs s where upper(btrim(s.callsign)) = v_callsign for update;
  if v_canonical_token is null or p_new_token = v_canonical_token then
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;
  if exists (select 1 from public.community_call_sign_devices d where upper(btrim(d.callsign)) = v_callsign and d.identity_token = p_new_token) then
    return jsonb_build_object('ok', true, 'callsign', v_callsign, 'already_registered', true);
  end if;
  if exists (select 1 from public.community_call_sign_devices d where d.identity_token = p_new_token and upper(btrim(d.callsign)) <> v_callsign) then
    return jsonb_build_object('ok', false, 'reason', 'device_in_use');
  end if;
  select c.* into v_challenge from private.community_device_recovery_challenges c
  where c.callsign = v_callsign and c.consumed_at is null order by c.created_at desc limit 1 for update;
  if not found or v_challenge.expires_at <= now() or v_challenge.attempts >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'expired_or_invalid');
  end if;
  if not exists (select 1 from public.community_call_sign_devices d where upper(btrim(d.callsign)) = v_callsign and d.identity_token = v_challenge.authorized_token)
     or v_challenge.code_hash <> encode(extensions.digest(v_code || ':' || v_challenge.authorized_token::text, 'sha256'), 'hex') then
    update private.community_device_recovery_challenges set attempts = attempts + 1 where id = v_challenge.id;
    return jsonb_build_object('ok', false, 'reason', 'invalid_code');
  end if;
  select count(*) into v_count from public.community_call_sign_devices d where upper(btrim(d.callsign)) = v_callsign;
  if v_count <> 2 then
    return jsonb_build_object('ok', false, 'reason', 'device_state');
  end if;
  update private.community_device_recovery_challenges set consumed_at = now() where id = v_challenge.id;
  delete from public.community_call_sign_devices d where upper(btrim(d.callsign)) = v_callsign and d.identity_token <> v_canonical_token;
  insert into public.community_call_sign_devices (callsign, identity_token) values (v_callsign, p_new_token)
  on conflict (callsign, identity_token) do nothing;
  return jsonb_build_object('ok', true, 'callsign', v_callsign);
end;
$function$;

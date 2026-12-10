-- Permite que identidades 11m guarden su propio correo eQSL desde Ajustes.
-- El correo queda vinculado al indicativo 11m; no se mezcla con una identidad ham.
-- Habilita guardar correo eQSL tanto para identidades ham como 11m,
-- manteniendo cada dirección asociada al indicativo de su propia identidad.
create or replace function public.save_community_eqsl_email(p_callsign text, p_token uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_call text := upper(btrim(coalesce(p_callsign,'')));
  v_email text := lower(btrim(coalesce(p_email,'')));
  v_identity_type text;
begin
  if p_token is null or not public.community_identity_authorized(v_call,p_token) then
    return jsonb_build_object('ok',false,'reason','identity_not_authorized');
  end if;

  select identity_row->>'identity_type' into v_identity_type
  from jsonb_array_elements(public.community_account_identities(p_token)) as identity_row
  where upper(btrim(identity_row->>'callsign')) = v_call
  limit 1;

  if v_identity_type not in ('ham','11m') or v_identity_type is null then
    return jsonb_build_object('ok',false,'reason','supported_identity_required');
  end if;

  if v_email <> '' and (length(v_email)>254 or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then
    return jsonb_build_object('ok',false,'reason','invalid_email');
  end if;

  if v_email = '' then
    update public.community_eqsl_email_directory set is_primary=false, updated_at=now()
      where callsign=v_call and is_primary;
    update public.community_call_sign_profiles set email=null, updated_at=now()
      where callsign=v_call;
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
$function$;

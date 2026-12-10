-- Permite consultar y registrar correos eQSL también para identidades exclusivamente 11m.
-- Las cuentas dobles pueden reutilizar el correo guardado en su identidad ham.

create or replace function public.lookup_community_eqsl_email(p_callsign text, p_token uuid, p_target_callsign text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_call text := upper(btrim(coalesce(p_callsign,'')));
  v_target text := upper(btrim(coalesce(p_target_callsign,'')));
  v_email text;
  v_sender_type text;
  v_target_account uuid;
  v_target_ham text;
begin
  if p_token is null or not public.community_identity_authorized(v_call,p_token) then
    return jsonb_build_object('ok',false,'reason','identity_not_authorized');
  end if;

  select identity_row->>'identity_type' into v_sender_type
  from jsonb_array_elements(public.community_account_identities(p_token)) as identity_row
  where upper(btrim(identity_row->>'callsign')) = v_call
  limit 1;

  if v_sender_type = 'ham' then
    if not public.community_is_ham_identity_for_token(v_call,p_token) then
      return jsonb_build_object('ok',false,'reason','ham_identity_required');
    end if;
    if not (
      exists (select 1 from public.community_account_identities i where upper(btrim(i.callsign))=v_target and i.identity_type='ham')
      or (exists(select 1 from public.community_call_signs c where upper(btrim(c.callsign))=v_target)
        and v_target ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$'
        and v_target !~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$')
    ) then
      return jsonb_build_object('ok',false,'reason','ham_recipient_required');
    end if;
    v_target_ham := v_target;
  elsif v_sender_type = '11m' then
    select i.account_id into v_target_account
    from public.community_account_identities i
    where upper(btrim(i.callsign))=v_target and i.identity_type='11m'
    limit 1;
    if v_target_account is null then
      return jsonb_build_object('ok',false,'reason','11m_recipient_required');
    end if;
    select d.email into v_email
    from public.community_eqsl_email_directory d
    where d.callsign=v_target
    order by d.is_primary desc,d.updated_at desc
    limit 1;
    if v_email is null then
      select i.callsign into v_target_ham
      from public.community_account_identities i
      where i.account_id=v_target_account and i.identity_type='ham'
      order by i.is_primary desc,i.created_at asc
      limit 1;
      if v_target_ham is not null then
        select d.email into v_email
        from public.community_eqsl_email_directory d
        where d.callsign=upper(btrim(v_target_ham))
        order by d.is_primary desc,d.updated_at desc
        limit 1;
      end if;
    end if;
    return jsonb_build_object('ok',true,'email',v_email);
  else
    return jsonb_build_object('ok',false,'reason','supported_identity_required');
  end if;

  select d.email into v_email
  from public.community_eqsl_email_directory d
  where d.callsign=upper(btrim(v_target_ham))
  order by d.is_primary desc,d.updated_at desc
  limit 1;
  return jsonb_build_object('ok',true,'email',v_email);
end;
$function$;

create or replace function public.record_community_eqsl_recipient_email(p_sender_callsign text, p_token uuid, p_recipient_callsign text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sender text := upper(btrim(coalesce(p_sender_callsign,'')));
  v_recipient text := upper(btrim(coalesce(p_recipient_callsign,'')));
  v_email text := lower(btrim(coalesce(p_email,'')));
  v_sender_type text;
  v_primary_exists boolean;
begin
  if p_token is null or not public.community_identity_authorized(v_sender,p_token) then
    return jsonb_build_object('ok',false,'reason','identity_not_authorized');
  end if;
  select identity_row->>'identity_type' into v_sender_type
  from jsonb_array_elements(public.community_account_identities(p_token)) as identity_row
  where upper(btrim(identity_row->>'callsign'))=v_sender
  limit 1;

  if v_sender_type = 'ham' then
    if not public.community_is_ham_identity_for_token(v_sender,p_token) then
      return jsonb_build_object('ok',false,'reason','ham_identity_required');
    end if;
    if not (
      exists(select 1 from public.community_account_identities i where upper(btrim(i.callsign))=v_recipient and i.identity_type='ham')
      or (exists(select 1 from public.community_call_signs c where upper(btrim(c.callsign))=v_recipient)
        and v_recipient ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$'
        and v_recipient !~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$')
    ) then
      return jsonb_build_object('ok',false,'reason','ham_recipient_required');
    end if;
  elsif v_sender_type = '11m' then
    if not exists(select 1 from public.community_account_identities i where upper(btrim(i.callsign))=v_recipient and i.identity_type='11m') then
      return jsonb_build_object('ok',false,'reason','11m_recipient_required');
    end if;
  else
    return jsonb_build_object('ok',false,'reason','supported_identity_required');
  end if;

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
$function$;

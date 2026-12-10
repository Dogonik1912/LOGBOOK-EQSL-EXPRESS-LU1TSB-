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
  v_sender_type text;
  v_target_account uuid;
  v_target_ham text;
begin
  if p_token is null
     or not public.community_identity_authorized(v_call,p_token) then
    return jsonb_build_object('ok',false,'reason','identity_not_authorized');
  end if;

  select identity_row->>'identity_type'
    into v_sender_type
  from jsonb_array_elements(public.community_account_identities(p_token)) as identity_row
  where upper(btrim(identity_row->>'callsign')) = v_call
  limit 1;

  if v_sender_type = 'ham' then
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

    if not v_target_ham then
      return jsonb_build_object('ok',false,'reason','ham_recipient_required');
    end if;
    v_target_ham := v_target;
  elsif v_sender_type = '11m' then
    select i.account_id into v_target_account
    from public.community_account_identities i
    where upper(btrim(i.callsign))=v_target and i.identity_type='11m'
    limit 1;

    if v_target_account is null then
      return jsonb_build_object('ok',false,'reason','dual_identity_required');
    end if;

    select i.callsign into v_target_ham
    from public.community_account_identities i
    where i.account_id=v_target_account and i.identity_type='ham'
    order by i.is_primary desc, i.created_at asc
    limit 1;

    if v_target_ham is null then
      return jsonb_build_object('ok',false,'reason','dual_identity_required');
    end if;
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
$$;

grant execute on function public.lookup_community_eqsl_email(text,uuid,text) to anon, authenticated;

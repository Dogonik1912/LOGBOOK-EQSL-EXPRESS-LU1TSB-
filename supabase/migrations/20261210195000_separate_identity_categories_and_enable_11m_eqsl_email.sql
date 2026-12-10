-- Keep private messages and eQSL email directory strictly separated by identity category.
-- A dual account may switch between its own ham and 11m identities; cross-category
-- communication is never allowed.

create or replace function public.community_account_identities(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_temp'
as $function$
declare v_root text; v_account uuid; v_result jsonb;
begin
  if p_token is null then raise exception 'forbidden'; end if;
  select d.callsign into v_root from public.community_call_sign_devices d where d.identity_token=p_token limit 1;
  if v_root is null then raise exception 'forbidden'; end if;
  select i.account_id into v_account from public.community_account_identities i where upper(btrim(i.callsign))=upper(btrim(v_root)) limit 1;
  if v_account is null then
    return jsonb_build_array(jsonb_build_object(
      'callsign',v_root,
      'identity_type',case when upper(btrim(v_root)) ~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$' then '11m' else 'ham' end,
      'is_primary',true
    ));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('callsign',i.callsign,'identity_type',i.identity_type,'is_primary',i.is_primary)
    order by i.is_primary desc,i.identity_type),'[]'::jsonb)
    into v_result from public.community_account_identities i where i.account_id=v_account;
  return v_result;
end;
$function$;

create or replace function public.send_community_private_message(p_callsign text,p_token uuid,p_recipient_callsign text,p_body text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare
  v_sender text:=upper(btrim(coalesce(p_callsign,'')));
  v_recipient text:=upper(btrim(coalesce(p_recipient_callsign,'')));
  v_body text:=btrim(coalesce(p_body,''));
  v_sender_type text; v_recipient_type text;
  v_message public.community_private_messages%rowtype;
begin
  if not public.community_identity_authorized(v_sender,p_token) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  select i.identity_type into v_sender_type from public.community_account_identities i where upper(btrim(i.callsign))=v_sender limit 1;
  v_sender_type:=coalesce(v_sender_type,case when v_sender ~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$' then '11m' when v_sender ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$' then 'ham' end);
  select i.identity_type into v_recipient_type from public.community_account_identities i where upper(btrim(i.callsign))=v_recipient limit 1;
  v_recipient_type:=coalesce(v_recipient_type,case when v_recipient ~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$' then '11m' when v_recipient ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$' then 'ham' end);
  if length(v_recipient)<3 or v_recipient=v_sender or v_recipient_type is null then return jsonb_build_object('ok',false,'reason','recipient_not_found'); end if;
  if v_sender_type is null or v_sender_type<>v_recipient_type then return jsonb_build_object('ok',false,'reason','category_mismatch'); end if;
  if length(v_body)<1 or length(v_body)>2000 then return jsonb_build_object('ok',false,'reason','invalid_body'); end if;
  if v_sender='LU1TSB/4RC978' then return jsonb_build_object('ok',false,'reason','technical_identity'); end if;
  if exists(select 1 from public.community_sanctions s where s.active=true and s.sanction_type='block' and upper(btrim(s.target_callsign)) in (v_sender,v_recipient)) then
    return jsonb_build_object('ok',false,'reason','blocked');
  end if;
  insert into public.community_private_messages(sender_callsign,recipient_callsign,body) values(v_sender,v_recipient,v_body) returning * into v_message;
  return jsonb_build_object('ok',true,'message',jsonb_build_object('id',v_message.id,'sender_callsign',v_message.sender_callsign,'recipient_callsign',v_message.recipient_callsign,'body',v_message.body,'created_at',v_message.created_at,'read_at',v_message.read_at));
end;
$function$;

create or replace function public.community_private_conversations(p_callsign text,p_token uuid)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_actor text:=upper(btrim(coalesce(p_callsign,''))); v_actor_type text; v_result jsonb;
begin
  if not public.community_identity_authorized(v_actor,p_token) then raise exception 'forbidden'; end if;
  select i.identity_type into v_actor_type from public.community_account_identities i where upper(btrim(i.callsign))=v_actor limit 1;
  v_actor_type:=coalesce(v_actor_type,case when v_actor ~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$' then '11m' when v_actor ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$' then 'ham' end);
  if v_actor_type is null then return '[]'::jsonb; end if;
  update public.community_private_messages m set delivered_at=now()
    where upper(m.recipient_callsign)=v_actor and m.delivered_at is null
      and coalesce((select i.identity_type from public.community_account_identities i where upper(btrim(i.callsign))=upper(m.sender_callsign) limit 1),
        case when upper(m.sender_callsign) ~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$' then '11m' when upper(m.sender_callsign) ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$' then 'ham' end)=v_actor_type;
  select coalesce(jsonb_agg(jsonb_build_object('other_callsign',c.other_callsign,'last_body',c.last_body,'last_at',c.last_at,'unread_count',c.unread_count) order by c.last_at desc),'[]'::jsonb) into v_result
  from (
    select case when upper(m.sender_callsign)=v_actor then upper(m.recipient_callsign) else upper(m.sender_callsign) end as other_callsign,
      (array_agg(m.body order by m.created_at desc))[1] as last_body,max(m.created_at) as last_at,
      count(*) filter(where upper(m.recipient_callsign)=v_actor and m.read_at is null) as unread_count
    from public.community_private_messages m
    where (upper(m.sender_callsign)=v_actor or upper(m.recipient_callsign)=v_actor)
      and coalesce((select i.identity_type from public.community_account_identities i
        where upper(btrim(i.callsign))=case when upper(m.sender_callsign)=v_actor then upper(m.recipient_callsign) else upper(m.sender_callsign) end limit 1),
        case when (case when upper(m.sender_callsign)=v_actor then upper(m.recipient_callsign) else upper(m.sender_callsign) end) ~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$' then '11m'
          when (case when upper(m.sender_callsign)=v_actor then upper(m.recipient_callsign) else upper(m.sender_callsign) end) ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$' then 'ham' end)=v_actor_type
    group by case when upper(m.sender_callsign)=v_actor then upper(m.recipient_callsign) else upper(m.sender_callsign) end
  ) c;
  return v_result;
end;
$function$;

create or replace function public.community_private_messages(p_callsign text,p_token uuid,p_other_callsign text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_actor text:=upper(btrim(coalesce(p_callsign,''))); v_other text:=upper(btrim(coalesce(p_other_callsign,''))); v_actor_type text; v_other_type text; v_result jsonb;
begin
  if not public.community_identity_authorized(v_actor,p_token) then raise exception 'forbidden'; end if;
  if length(v_other)<3 or v_other=v_actor then raise exception 'invalid_recipient'; end if;
  select i.identity_type into v_actor_type from public.community_account_identities i where upper(btrim(i.callsign))=v_actor limit 1;
  v_actor_type:=coalesce(v_actor_type,case when v_actor ~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$' then '11m' when v_actor ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$' then 'ham' end);
  select i.identity_type into v_other_type from public.community_account_identities i where upper(btrim(i.callsign))=v_other limit 1;
  v_other_type:=coalesce(v_other_type,case when v_other ~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$' then '11m' when v_other ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$' then 'ham' end);
  if v_actor_type is null or v_other_type is null or v_actor_type<>v_other_type then return '[]'::jsonb; end if;
  update public.community_private_messages set delivered_at=coalesce(delivered_at,now()),read_at=coalesce(read_at,now()) where upper(recipient_callsign)=v_actor and upper(sender_callsign)=v_other and read_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender_callsign',m.sender_callsign,'recipient_callsign',m.recipient_callsign,'body',m.body,'created_at',m.created_at,'delivered_at',m.delivered_at,'read_at',m.read_at) order by m.created_at asc),'[]'::jsonb) into v_result
  from (select id,sender_callsign,recipient_callsign,body,created_at,delivered_at,read_at from public.community_private_messages
    where (upper(sender_callsign)=v_actor and upper(recipient_callsign)=v_other) or (upper(sender_callsign)=v_other and upper(recipient_callsign)=v_actor)
    order by created_at desc limit 200) m;
  return v_result;
end;
$function$;

create or replace function public.lookup_community_eqsl_email(p_callsign text,p_token uuid,p_target_callsign text)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_temp'
as $function$
declare v_call text:=upper(btrim(coalesce(p_callsign,''))); v_target text:=upper(btrim(coalesce(p_target_callsign,''))); v_email text; v_sender_type text; v_target_account uuid; v_target_ham text;
begin
  if p_token is null or not public.community_identity_authorized(v_call,p_token) then return jsonb_build_object('ok',false,'reason','identity_not_authorized'); end if;
  select identity_row->>'identity_type' into v_sender_type from jsonb_array_elements(public.community_account_identities(p_token)) as identity_row where upper(btrim(identity_row->>'callsign'))=v_call limit 1;
  if v_sender_type='ham' then
    if not public.community_is_ham_identity_for_token(v_call,p_token) then return jsonb_build_object('ok',false,'reason','ham_identity_required'); end if;
    if not (exists(select 1 from public.community_account_identities i where upper(btrim(i.callsign))=v_target and i.identity_type='ham')
      or (exists(select 1 from public.community_call_signs c where upper(btrim(c.callsign))=v_target) and v_target ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$' and v_target !~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$'))
      then return jsonb_build_object('ok',false,'reason','ham_recipient_required'); end if;
    select d.email into v_email from public.community_eqsl_email_directory d where d.callsign=v_target order by d.is_primary desc,d.updated_at desc limit 1;
    return jsonb_build_object('ok',true,'email',v_email);
  elsif v_sender_type='11m' then
    if not (exists(select 1 from public.community_account_identities i where upper(btrim(i.callsign))=v_target and i.identity_type='11m')
      or (exists(select 1 from public.community_call_signs c where upper(btrim(c.callsign))=v_target) and v_target ~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$'))
      then return jsonb_build_object('ok',false,'reason','11m_recipient_required'); end if;
    select d.email into v_email from public.community_eqsl_email_directory d where d.callsign=v_target order by d.is_primary desc,d.updated_at desc limit 1;
    if v_email is null then
      select i.account_id into v_target_account from public.community_account_identities i where upper(btrim(i.callsign))=v_target and i.identity_type='11m' limit 1;
      if v_target_account is not null then
        select i.callsign into v_target_ham from public.community_account_identities i where i.account_id=v_target_account and i.identity_type='ham' order by i.is_primary desc,i.created_at asc limit 1;
        if v_target_ham is not null then select d.email into v_email from public.community_eqsl_email_directory d where d.callsign=upper(btrim(v_target_ham)) order by d.is_primary desc,d.updated_at desc limit 1; end if;
      end if;
    end if;
    return jsonb_build_object('ok',true,'email',v_email);
  end if;
  return jsonb_build_object('ok',false,'reason','supported_identity_required');
end;
$function$;

create or replace function public.record_community_eqsl_recipient_email(p_sender_callsign text,p_token uuid,p_recipient_callsign text,p_email text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_sender text:=upper(btrim(coalesce(p_sender_callsign,''))); v_recipient text:=upper(btrim(coalesce(p_recipient_callsign,''))); v_email text:=lower(btrim(coalesce(p_email,''))); v_sender_type text; v_primary_exists boolean;
begin
  if p_token is null or not public.community_identity_authorized(v_sender,p_token) then return jsonb_build_object('ok',false,'reason','identity_not_authorized'); end if;
  select identity_row->>'identity_type' into v_sender_type from jsonb_array_elements(public.community_account_identities(p_token)) as identity_row where upper(btrim(identity_row->>'callsign'))=v_sender limit 1;
  if v_sender_type='ham' then
    if not public.community_is_ham_identity_for_token(v_sender,p_token) then return jsonb_build_object('ok',false,'reason','ham_identity_required'); end if;
    if not (exists(select 1 from public.community_account_identities i where upper(btrim(i.callsign))=v_recipient and i.identity_type='ham')
      or (exists(select 1 from public.community_call_signs c where upper(btrim(c.callsign))=v_recipient) and v_recipient ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,7}(/[A-Z0-9]{1,5})?$' and v_recipient !~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$'))
      then return jsonb_build_object('ok',false,'reason','ham_recipient_required'); end if;
  elsif v_sender_type='11m' then
    if not (exists(select 1 from public.community_account_identities i where upper(btrim(i.callsign))=v_recipient and i.identity_type='11m')
      or (exists(select 1 from public.community_call_signs c where upper(btrim(c.callsign))=v_recipient) and v_recipient ~ '^(DOGON1K|[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4})$'))
      then return jsonb_build_object('ok',false,'reason','11m_recipient_required'); end if;
  else return jsonb_build_object('ok',false,'reason','supported_identity_required'); end if;
  if length(v_email)>254 or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$' then return jsonb_build_object('ok',false,'reason','invalid_email'); end if;
  select exists(select 1 from public.community_eqsl_email_directory d where d.callsign=v_recipient and d.is_primary) into v_primary_exists;
  insert into public.community_eqsl_email_directory(callsign,email,source,submitted_by,is_primary,updated_at)
    values(v_recipient,v_email,'eqsl_mailto',v_sender,not v_primary_exists,now())
    on conflict(callsign,email) do update set updated_at=now();
  return jsonb_build_object('ok',true);
end;
$function$;

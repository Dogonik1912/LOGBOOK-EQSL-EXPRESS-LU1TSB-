-- Distinguish a message delivered to the recipient's active inbox from one actually read.
ALTER TABLE public.community_private_messages
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz;

CREATE OR REPLACE FUNCTION public.community_private_conversations(
  p_callsign text,
  p_token uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor text := upper(btrim(coalesce(p_callsign,'')));
  v_result jsonb;
BEGIN
  IF NOT public.community_identity_authorized(v_actor,p_token) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- The recipient's authenticated app polling its inbox confirms server delivery.
  UPDATE public.community_private_messages
  SET delivered_at = now()
  WHERE upper(recipient_callsign) = v_actor
    AND delivered_at IS NULL;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'other_callsign',c.other_callsign,
    'last_body',c.last_body,
    'last_at',c.last_at,
    'unread_count',c.unread_count
  ) ORDER BY c.last_at DESC),'[]'::jsonb)
  INTO v_result
  FROM (
    SELECT
      CASE WHEN upper(m.sender_callsign)=v_actor THEN upper(m.recipient_callsign) ELSE upper(m.sender_callsign) END AS other_callsign,
      (array_agg(m.body ORDER BY m.created_at DESC))[1] AS last_body,
      max(m.created_at) AS last_at,
      count(*) FILTER (WHERE upper(m.recipient_callsign)=v_actor AND m.read_at IS NULL) AS unread_count
    FROM public.community_private_messages m
    WHERE upper(m.sender_callsign)=v_actor OR upper(m.recipient_callsign)=v_actor
    GROUP BY CASE WHEN upper(m.sender_callsign)=v_actor THEN upper(m.recipient_callsign) ELSE upper(m.sender_callsign) END
  ) c;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.community_private_messages(
  p_callsign text,
  p_token uuid,
  p_other_callsign text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor text := upper(btrim(coalesce(p_callsign,'')));
  v_other text := upper(btrim(coalesce(p_other_callsign,'')));
  v_result jsonb;
BEGIN
  IF NOT public.community_identity_authorized(v_actor,p_token) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF length(v_other)<3 OR v_other=v_actor THEN
    RAISE EXCEPTION 'invalid_recipient';
  END IF;

  -- Opening the conversation marks incoming messages as both delivered and read.
  UPDATE public.community_private_messages
  SET delivered_at = coalesce(delivered_at, now()),
      read_at = coalesce(read_at, now())
  WHERE upper(recipient_callsign)=v_actor
    AND upper(sender_callsign)=v_other
    AND read_at IS NULL;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',m.id,
    'sender_callsign',m.sender_callsign,
    'recipient_callsign',m.recipient_callsign,
    'body',m.body,
    'created_at',m.created_at,
    'delivered_at',m.delivered_at,
    'read_at',m.read_at
  ) ORDER BY m.created_at ASC),'[]'::jsonb)
  INTO v_result
  FROM (
    SELECT id,sender_callsign,recipient_callsign,body,created_at,delivered_at,read_at
    FROM public.community_private_messages
    WHERE (upper(sender_callsign)=v_actor AND upper(recipient_callsign)=v_other)
       OR (upper(sender_callsign)=v_other AND upper(recipient_callsign)=v_actor)
    ORDER BY created_at DESC
    LIMIT 200
  ) m;

  RETURN v_result;
END;
$function$;

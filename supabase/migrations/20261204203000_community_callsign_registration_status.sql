CREATE OR REPLACE FUNCTION public.register_community_callsign(p_callsign text, p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_callsign text := upper(trim(coalesce(p_callsign, '')));
  v_existing_token uuid;
  v_existing_callsign text;
  v_division integer;
  v_valid_11m boolean := false;
  v_valid_ham boolean := false;
  v_device_count integer;
BEGIN
  IF p_token IS NULL OR length(v_callsign) < 3 OR length(v_callsign) > 24 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_format');
  END IF;

  IF public.community_is_blocked(v_callsign) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'blocked');
  END IF;

  IF v_callsign ~ '^[0-9]{1,3}[A-Z]{1,4}[0-9]{1,4}$' THEN
    v_division := substring(v_callsign from '^([0-9]{1,3})')::integer;
    v_valid_11m := v_division BETWEEN 1 AND 99;
  END IF;

  v_valid_ham := v_callsign ~ '^[A-Z0-9]{1,3}[0-9][A-Z]{1,4}(/[A-Z0-9]{1,4})?$';

  IF v_callsign <> 'DOGON1K' AND NOT (v_valid_11m OR v_valid_ham) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_format');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.community_call_sign_devices d
    WHERE upper(btrim(d.callsign)) = v_callsign AND d.identity_token = p_token
  ) THEN
    RETURN jsonb_build_object('ok', true, 'callsign', v_callsign, 'is_new', false);
  END IF;

  SELECT callsign INTO v_existing_callsign
  FROM public.community_call_signs
  WHERE identity_token = p_token
  LIMIT 1;

  IF v_existing_callsign IS NOT NULL AND upper(v_existing_callsign) <> v_callsign THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'locked');
  END IF;

  SELECT identity_token INTO v_existing_token
  FROM public.community_call_signs
  WHERE upper(callsign) = v_callsign
  LIMIT 1
  FOR UPDATE;

  IF v_existing_token IS NOT NULL THEN
    SELECT count(*) INTO v_device_count
    FROM public.community_call_sign_devices
    WHERE upper(btrim(callsign)) = v_callsign;

    IF v_device_count >= 2 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'device_limit');
    END IF;

    INSERT INTO public.community_call_sign_devices(callsign, identity_token)
    VALUES (v_callsign, p_token)
    ON CONFLICT (callsign, identity_token) DO NOTHING;

    RETURN jsonb_build_object('ok', true, 'callsign', v_callsign, 'is_new', false);
  END IF;

  BEGIN
    INSERT INTO public.community_call_signs(callsign, identity_token)
    VALUES (v_callsign, p_token);

    INSERT INTO public.community_call_sign_devices(callsign, identity_token)
    VALUES (v_callsign, p_token);
  EXCEPTION WHEN unique_violation THEN
    SELECT identity_token INTO v_existing_token
    FROM public.community_call_signs
    WHERE upper(callsign) = v_callsign
    LIMIT 1;

    IF v_existing_token = p_token THEN
      INSERT INTO public.community_call_sign_devices(callsign, identity_token)
      VALUES (v_callsign, p_token)
      ON CONFLICT (callsign, identity_token) DO NOTHING;
      RETURN jsonb_build_object('ok', true, 'callsign', v_callsign, 'is_new', false);
    END IF;

    RETURN jsonb_build_object('ok', false, 'reason', 'taken');
  END;

  RETURN jsonb_build_object('ok', true, 'callsign', v_callsign, 'is_new', true);
END;
$function$;
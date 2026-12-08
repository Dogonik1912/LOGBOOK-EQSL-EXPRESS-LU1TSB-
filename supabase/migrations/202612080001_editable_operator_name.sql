CREATE OR REPLACE FUNCTION public.save_community_profile_qra_operator(
  p_callsign text,
  p_token uuid,
  p_qra_operator text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_callsign text := upper(btrim(coalesce(p_callsign, '')));
  v_qra text := btrim(regexp_replace(coalesce(p_qra_operator, ''), '[[:space:]]+', ' ', 'g'));
  v_authorized boolean := false;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.community_call_signs s
    WHERE upper(btrim(s.callsign)) = v_callsign AND s.identity_token = p_token
  ) OR EXISTS (
    SELECT 1 FROM public.community_call_sign_devices d
    WHERE upper(btrim(d.callsign)) = v_callsign AND d.identity_token = p_token
  ) INTO v_authorized;

  IF p_token IS NULL OR NOT v_authorized OR v_callsign = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'forbidden');
  END IF;
  IF char_length(v_qra) > 80 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'too_long');
  END IF;

  INSERT INTO public.community_call_sign_profiles(callsign, qra_operator, updated_at)
  VALUES (v_callsign, NULL, now())
  ON CONFLICT (callsign) DO NOTHING;

  UPDATE public.community_call_sign_profiles
  SET qra_operator = NULLIF(v_qra, ''),
      qra_operator_accepted_at = CASE
        WHEN v_qra = '' THEN NULL
        ELSE coalesce(qra_operator_accepted_at, now())
      END,
      updated_at = now()
  WHERE upper(btrim(callsign)) = v_callsign;

  RETURN jsonb_build_object(
    'ok', true,
    'callsign', v_callsign,
    'qra_operator', v_qra,
    'accepted', (v_qra <> '')
  );
END;
$function$;

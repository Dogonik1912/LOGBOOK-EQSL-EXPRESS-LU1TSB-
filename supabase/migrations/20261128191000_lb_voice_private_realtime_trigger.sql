-- Keep the room-state Broadcast trigger function outside the exposed public API schema.
CREATE OR REPLACE FUNCTION private.lb_voice_broadcast_queue_state()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_room text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_room := OLD.room_key;
  ELSE
    v_room := NEW.room_key;
  END IF;
  PERFORM realtime.send(
    jsonb_build_object('room',v_room,'changed_at',now()),
    'queue-state',
    'lb-comunica:' || v_room,
    false
  );
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS lb_voice_room_state_broadcast ON public.lb_voice_room_state;
CREATE TRIGGER lb_voice_room_state_broadcast
AFTER INSERT OR UPDATE ON public.lb_voice_room_state
FOR EACH ROW EXECUTE FUNCTION private.lb_voice_broadcast_queue_state();

DROP TRIGGER IF EXISTS lb_voice_queue_broadcast ON public.lb_voice_queue;
CREATE TRIGGER lb_voice_queue_broadcast
AFTER INSERT OR DELETE ON public.lb_voice_queue
FOR EACH ROW EXECUTE FUNCTION private.lb_voice_broadcast_queue_state();

DROP FUNCTION IF EXISTS public.lb_voice_broadcast_queue_state();

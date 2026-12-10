import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, MessageCircle, RefreshCw, Send, Inbox, Trash2, ShieldAlert, X } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import { parseDistanceShareImage } from '../services/distanceShare';
import { DistanceShareMessage } from './DistanceShareMessage';
import { InfoHelpButton } from './InfoHelpButton';
import { flagForCallsign, is11MeterStationIdentifier } from '../services/callsignCountry';

const profileFlag = (callsign: string) => flagForCallsign(callsign, undefined, is11MeterStationIdentifier(callsign));

type PrivateMessage = {
  id: string;
  sender_callsign: string;
  recipient_callsign: string;
  body: string;
  created_at: string;
  read_at: string | null;
  delivered_at: string | null;
};

type AccountIdentity = { callsign: string; identity_type: 'ham' | '11m'; is_primary: boolean };

type PrivateConversation = {
  other_callsign: string;
  last_body: string;
  last_at: string;
  unread_count: number;
};

const getIdentityToken = () => {
  const existing = localStorage.getItem('community_chat_identity_token');
  if (existing) return existing;
  const created = crypto.randomUUID();
  localStorage.setItem('community_chat_identity_token', created);
  return created;
};

const syncWeeklyPrivateConversationReset = () => {
  const now = new Date();
  const daysSinceMonday = (now.getUTCDay() + 6) % 7;
  const scheduled = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() - daysSinceMonday,
    0,
    5,
  ));
  if (now.getTime() < scheduled.getTime()) scheduled.setUTCDate(scheduled.getUTCDate() - 7);
  const cycle = scheduled.toISOString().slice(0, 10);
  if (localStorage.getItem('community_chat_cleanup_cycle') === cycle) return;

  // These keys only remember locally hidden conversation entries; message bodies
  // are never persisted in localStorage. Reset the hidden entries each cleanup cycle.
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);
    if (key?.startsWith('community_private_hidden_')) localStorage.removeItem(key);
  }
  localStorage.setItem('community_chat_cleanup_cycle', cycle);
  localStorage.setItem('community_private_unread_count', '0');
  window.dispatchEvent(new CustomEvent('community-private-unread-count-updated', { detail: { count: 0 } }));
};

export const PrivateMessages: React.FC = () => {
  const [callsign, setCallsign] = useState(() => (localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase());
  const [accountIdentities, setAccountIdentities] = useState<AccountIdentity[]>([]);
  const [identityToken, setIdentityToken] = useState(getIdentityToken);
  const [deviceSyncNotifications, setDeviceSyncNotifications] = useState<Array<{id:string;callsign:string;code:string;expires_at:string}>>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [recipientDraft, setRecipientDraft] = useState('');
  const [activeRecipient, setActiveRecipient] = useState('');
  const [conversations, setConversations] = useState<PrivateConversation[]>([]);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const previousUnreadRef = useRef<number | null>(null);
  const [messages, setMessages] = useState<PrivateMessage[]>([]);
  const [profilePhotos, setProfilePhotos] = useState<Record<string, string>>({});
  const [moderationRole, setModerationRole] = useState<string | null>(null);
  const [profileTarget, setProfileTarget] = useState('');
  const [blockingProfile, setBlockingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingConversation, setDeletingConversation] = useState('');
  const [deletingMessage, setDeletingMessage] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const privateSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let active = true;
    const loadIdentities = async () => {
      const root = (localStorage.getItem('community_chat_sd') || '').trim().toUpperCase();
      if (!supabase || !root || !identityToken) return;
      const { data, error } = await supabase.rpc('community_account_identities', { p_token: identityToken });
      if (!active || error || !Array.isArray(data)) return;
      const options = data.filter((item: any) => item && typeof item.callsign === 'string').map((item: any) => ({
        callsign: String(item.callsign).trim().toUpperCase(),
        identity_type: item.identity_type === '11m' ? '11m' as const : 'ham' as const,
        is_primary: item.is_primary === true,
      }));
      if (!options.length) return;
      setAccountIdentities(options);
      const saved = (localStorage.getItem('community_chat_active_callsign') || '').trim().toUpperCase();
      const selected = options.find((item) => item.callsign === saved) || options.find((item) => item.is_primary) || options[0];
      localStorage.setItem('community_chat_active_callsign', selected.callsign);
      setCallsign(selected.callsign);
    };
    void loadIdentities();
    const syncActive = () => setCallsign((localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase());
    window.addEventListener('user-profile-updated', loadIdentities);
    window.addEventListener('community-active-identity-changed', syncActive);
    return () => { active = false; window.removeEventListener('user-profile-updated', loadIdentities); window.removeEventListener('community-active-identity-changed', syncActive); };
  }, [identityToken]);

  useEffect(() => {
    const updateToken = (event: Event) => {
      const next = String((event as CustomEvent<{ token?: string }>).detail?.token || localStorage.getItem('community_chat_identity_token') || '');
      if (next) setIdentityToken(next);
    };
    window.addEventListener('community-identity-token-updated', updateToken);
    return () => window.removeEventListener('community-identity-token-updated', updateToken);
  }, []);

  useEffect(() => {
    let active = true;
    const loadDeviceSyncInbox = async () => {
      if (!supabase || !identityToken) return;
      const { data, error } = await supabase.rpc('community_device_sync_inbox', { p_authorized_token: identityToken });
      if (!active || error) return;
      setDeviceSyncNotifications(Array.isArray(data) ? data.filter((item:any) => item && item.id && item.code && item.expires_at) : []);
    };
    void loadDeviceSyncInbox();
    const refreshWhenVisible = () => { if (!document.hidden) void loadDeviceSyncInbox(); };
    const poll = window.setInterval(refreshWhenVisible, 60000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    window.addEventListener('logbook-app-resumed', refreshWhenVisible);
    return () => {
      active = false;
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      window.removeEventListener('logbook-app-resumed', refreshWhenVisible);
    };
  }, [identityToken]);

  const refreshConversations = useCallback(async () => {
    syncWeeklyPrivateConversationReset();
    if (!supabase || !callsign || !identityToken) return;
    const { data, error: rpcError } = await supabase.rpc('community_private_conversations', {
      p_callsign: callsign,
      p_token: identityToken,
    });
    if (rpcError) {
      // Un fallo puntual de red no significa que el sistema esté sin configurar.
      // No mostrar el aviso de configuración: conservar la bandeja y permitir reintentar.
      setError('');
      return;
    }
    // Normalize the JSON returned by the Supabase RPC before rendering the inbox.
    const rawConversations = Array.isArray(data)
      ? data
      : Array.isArray((data as { conversations?: unknown[] } | null)?.conversations)
        ? (data as { conversations: unknown[] }).conversations
        : [];
    const nextConversations = rawConversations
      .filter((item): item is PrivateConversation => Boolean(item && typeof item === 'object' && (item as PrivateConversation).other_callsign))
      .map((item) => ({
        ...item,
        other_callsign: String(item.other_callsign).trim().toUpperCase(),
        last_body: String(item.last_body || ''),
        last_at: String(item.last_at || ''),
        unread_count: Number(item.unread_count) || 0,
      }))
      .sort((a, b) => new Date(b.last_at).getTime() - new Date(a.last_at).getTime())
      .filter((item) => {
        try {
          const hidden = JSON.parse(localStorage.getItem(`community_private_hidden_${callsign.trim().toUpperCase()}`) || '[]');
          return !Array.isArray(hidden) || !hidden.includes(item.other_callsign);
        } catch { return true; }
      });
    const nextUnread = nextConversations.reduce((total, item) => total + (Number(item.unread_count) || 0), 0);
    setConversations(nextConversations);
    setUnreadTotal(nextUnread);
    localStorage.setItem('community_private_unread_count', String(nextUnread));
    window.dispatchEvent(new CustomEvent('community-private-unread-count-updated', { detail: { count: nextUnread } }));
    if (previousUnreadRef.current !== null && nextUnread > previousUnreadRef.current && localStorage.getItem('eqsl_sound_alerts') !== 'false') {
      try {
        const AudioContextClass = window.AudioContext;
        if (AudioContextClass) {
          const audio = new AudioContextClass();
          const oscillator = audio.createOscillator();
          const gain = audio.createGain();
          oscillator.type = 'sine';
          oscillator.frequency.setValueAtTime(880, audio.currentTime);
          oscillator.frequency.setValueAtTime(1175, audio.currentTime + 0.12);
          gain.gain.setValueAtTime(0.0001, audio.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.12, audio.currentTime + 0.025);
          gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.32);
          oscillator.connect(gain);
          gain.connect(audio.destination);
          oscillator.start();
          oscillator.stop(audio.currentTime + 0.34);
          oscillator.onended = () => { void audio.close().catch(() => {}); };
        }
      } catch { /* El navegador puede bloquear audio hasta que el usuario interactúe. */ }
    }
    previousUnreadRef.current = nextUnread;
    const badgeNavigator = navigator as Navigator & { setAppBadge?: (contents?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    const combined = (Number(localStorage.getItem('eqsl_unread_count')) || 0) + nextUnread;
    try {
      if (combined > 0) void badgeNavigator.setAppBadge?.(combined).catch(() => {});
      else void badgeNavigator.clearAppBadge?.().catch(() => {});
    } catch { /* Insignia no admitida por todos los navegadores. */ }
  }, [callsign, identityToken]);

  const refreshMessages = useCallback(async (otherCallsign: string) => {
    syncWeeklyPrivateConversationReset();
    if (!supabase || !callsign || !identityToken || !otherCallsign) return;
    const { data, error: rpcError } = await supabase.rpc('community_private_messages', {
      p_callsign: callsign,
      p_token: identityToken,
      p_other_callsign: otherCallsign,
    });
    if (rpcError) {
      // Evitar atribuir fallos transitorios a una migración/configuración ya comprobada.
      setError('No se pudo cargar esta conversación ahora. Volvé a intentarlo.');
      return;
    }
    setMessages(Array.isArray(data) ? data as PrivateMessage[] : []);
    setError('');
  }, [callsign, identityToken]);

  // Revalidar bandeja, conversación abierta y avisos privados al recuperar la aplicación.
  useEffect(() => {
    const refreshAfterResume = () => {
      if (document.hidden) return;
      void refreshConversations();
      if (activeRecipient) void refreshMessages(activeRecipient);
    };
    window.addEventListener('logbook-app-resumed', refreshAfterResume);
    return () => window.removeEventListener('logbook-app-resumed', refreshAfterResume);
  }, [activeRecipient, refreshConversations, refreshMessages, identityToken]);

  const photoCallsigns = Array.from(new Set([
    callsign,
    activeRecipient,
    ...conversations.map((conversation) => conversation.other_callsign),
    ...messages.flatMap((message) => [message.sender_callsign, message.recipient_callsign]),
  ].map((value) => (value || '').trim().toUpperCase()).filter(Boolean))).sort().join('|');

  useEffect(() => {
    const client = supabase;
    if (!client || !photoCallsigns || !isOpen) {
      setProfilePhotos({});
      return;
    }
    let active = true;
    const loadPhotos = async () => {
      const { data, error: photoError } = await client.rpc('community_profile_photos', {
        p_callsigns: photoCallsigns.split('|'),
      });
      if (!active || photoError) return;
      const next: Record<string, string> = {};
      (data || []).forEach((row: { callsign: string; photo_data_url: string }) => {
        if (row?.callsign && row?.photo_data_url) next[String(row.callsign).trim().toUpperCase()] = row.photo_data_url;
      });
      setProfilePhotos(next);
    };
    void loadPhotos();
    const poll = window.setInterval(() => { if (!document.hidden) void loadPhotos(); }, 60000);
    const refresh = () => { void loadPhotos(); };
    window.addEventListener('user-profile-updated', refresh);
    return () => {
      active = false;
      window.clearInterval(poll);
      window.removeEventListener('user-profile-updated', refresh);
    };
  }, [photoCallsigns, isOpen]);

  useEffect(() => {
    let active = true;
    const loadRole = async () => {
      if (!supabase || !callsign || !identityToken) {
        if (active) setModerationRole(null);
        return;
      }
      const { data, error: roleError } = await supabase.rpc('community_actor_role', {
        p_callsign: callsign.trim().toUpperCase(),
        p_token: identityToken,
      });
      if (!active) return;
      setModerationRole(roleError ? null : (data === 'admin' || data === 'moderator' ? data : null));
    };
    void loadRole();
    return () => { active = false; };
  }, [callsign, identityToken]);

  const blockProfileAccount = async () => {
    const target = profileTarget.trim().toUpperCase();
    if (!supabase || moderationRole !== 'admin' || !target || target === callsign || blockingProfile) return;
    if (!window.confirm(`¿Bloquear a ${target} de LogBook eQSL EXPRESS? No podrá volver a acceder con ese indicativo. También se eliminarán sus mensajes del chat público y no podrá enviar ni recibir nuevos mensajes privados.`)) return;
    setBlockingProfile(true);
    setProfileNotice('');
    setError('');
    try {
      const { data, error: actionError } = await supabase.rpc('community_moderation_action', {
        p_callsign: callsign,
        p_token: identityToken,
        p_action: 'block',
        p_target_callsign: target,
        p_sanction_type: 'block',
        p_duration_minutes: null,
        p_reason: 'Bloqueo integral desde el perfil en mensajes privados',
      });
      if (actionError || !data?.ok) {
        console.error('[Mensajes privados] No se pudo bloquear la cuenta', actionError || data);
        setProfileNotice(data?.reason === 'forbidden'
          ? 'No se verificaron los permisos de administración de este dispositivo.'
          : 'No se pudo aplicar el bloqueo. Volvé a intentarlo.');
        return;
      }
      setProfileNotice(`${target} quedó bloqueado de LogBook eQSL EXPRESS.`);
      setConversations((current) => current.filter((item) => item.other_callsign !== target));
      if (activeRecipient === target) {
        setActiveRecipient('');
        setMessages([]);
      }
      setProfileTarget('');
      await refreshConversations();
    } finally {
      setBlockingProfile(false);
    }
  };

  useEffect(() => {
    const syncCallsign = () => setCallsign((localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase());
    window.addEventListener('user-profile-updated', syncCallsign);
    window.addEventListener('storage', syncCallsign);
    return () => {
      window.removeEventListener('user-profile-updated', syncCallsign);
      window.removeEventListener('storage', syncCallsign);
    };
  }, []);

  useEffect(() => {
    const openPrivateInbox = () => setIsOpen(true);
    const onServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_PRIVATE_MESSAGES') openPrivateInbox();
    };
    if (new URLSearchParams(window.location.search).has('open_private_messages')) setIsOpen(true);
    navigator.serviceWorker?.addEventListener('message', onServiceWorkerMessage);
    window.addEventListener('open-private-messages', openPrivateInbox);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onServiceWorkerMessage);
      window.removeEventListener('open-private-messages', openPrivateInbox);
    };
  }, []);

  useEffect(() => {
    if (!callsign || !supabase) {
      setUnreadTotal(0);
      localStorage.setItem('community_private_unread_count', '0');
      return;
    }
    void refreshConversations();
    const refreshWhenVisible = () => {
      if (document.hidden) return;
      void refreshConversations();
      if (isOpen && activeRecipient) void refreshMessages(activeRecipient);
    };
    const poll = window.setInterval(refreshWhenVisible, isOpen ? 15000 : 60000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    window.addEventListener('logbook-app-resumed', refreshWhenVisible);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      window.removeEventListener('logbook-app-resumed', refreshWhenVisible);
    };
  }, [isOpen, callsign, activeRecipient, refreshConversations, refreshMessages]);

  useEffect(() => {
    if (isOpen && activeRecipient) {
      // El panel está antes del chat comunitario: al abrirlo desde la lista
      // inferior, llevarlo a la vista para que el toque sea visible.
      privateSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (activeRecipient && isOpen) {
      void refreshMessages(activeRecipient).then(() => refreshConversations());
      setNotice('');
    }
  }, [activeRecipient, isOpen, refreshMessages, refreshConversations]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, isOpen, activeRecipient]);

  const openConversation = (rawRecipient: string) => {
    const recipient = rawRecipient.trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
    if (recipient.length < 3) {
      setError('Ingresá un indicativo válido de al menos 3 caracteres.');
      return;
    }
    if (recipient === callsign) {
      setError('No podés iniciar una conversación privada con tu propio indicativo.');
      return;
    }
    setError('');
    setRecipientDraft(recipient);
    setActiveRecipient(recipient);
  };

  // Permite abrir la bandeja privada desde cualquier foto o indicativo de la aplicación.
  useEffect(() => {
    const handleOpenPrivateMessage = (event: Event) => {
      const detail = (event as CustomEvent<{ callsign?: string }>).detail;
      const recipient = String(detail?.callsign || '').trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
      if (recipient.length < 3) return;
      if (recipient === callsign) {
        setIsOpen(true);
        setError('No podés iniciar una conversación privada con tu propio indicativo.');
        return;
      }
      setIsOpen(true);
      window.dispatchEvent(new CustomEvent('private-messages-layout', { detail: { open: true } }));
      setRecipientDraft(recipient);
      setActiveRecipient(recipient);
      setError('');
      setNotice('');
    };
    window.addEventListener('open-private-message', handleOpenPrivateMessage);
    return () => window.removeEventListener('open-private-message', handleOpenPrivateMessage);
  }, [callsign]);

  const deleteConversation = async (otherCallsign: string) => {
    if (!supabase || !callsign || !identityToken || deletingConversation) return;
    const confirmed = window.confirm(`¿Ocultar la conversación con ${otherCallsign} de tu bandeja? Los mensajes no se borrarán y la otra persona conservará su conversación.`);
    if (!confirmed) return;
    setDeletingConversation(otherCallsign);
    setError('');
    try {
      // La eliminación es solo para este usuario/dispositivo: no borrar mensajes compartidos del servidor.
      const hiddenKey = `community_private_hidden_${callsign.trim().toUpperCase()}`;
      const hidden = new Set<string>(JSON.parse(localStorage.getItem(hiddenKey) || '[]'));
      hidden.add(otherCallsign.trim().toUpperCase());
      localStorage.setItem(hiddenKey, JSON.stringify(Array.from(hidden)));
      setConversations((current) => current.filter((item) => item.other_callsign !== otherCallsign));
      if (activeRecipient === otherCallsign) {
        setActiveRecipient('');
        setMessages([]);
      }
      await refreshConversations();
    } finally {
      setDeletingConversation('');
    }
  };

  const deleteOwnMessage = async (messageId: string) => {
    if (!supabase || !callsign || !identityToken || deletingMessage) return;
    if (!window.confirm('¿Eliminar este mensaje enviado por vos? No se borrará ningún otro mensaje.')) return;
    setDeletingMessage(messageId);
    setError('');
    try {
      const { data, error: rpcError } = await supabase.rpc('delete_community_private_message', {
        p_callsign: callsign,
        p_token: identityToken,
        p_message_id: messageId,
      });
      if (rpcError) throw rpcError;
      if (!data?.ok) {
        setError(data?.reason === 'forbidden'
          ? 'No se pudo validar tu identidad para eliminar el mensaje.'
          : 'El mensaje ya no existe o no fue enviado por tu indicativo.');
        return;
      }
      setMessages((current) => current.filter((message) => message.id !== messageId));
      await refreshConversations();
    } catch (err) {
      console.error('[Mensajes privados] No se pudo eliminar el mensaje', err);
      setError('No se pudo eliminar el mensaje. Volvé a intentarlo.');
    } finally {
      setDeletingMessage('');
    }
  };

  const sendMessage = async () => {
    const body = draft.trim();
    if (!supabase || !callsign || !activeRecipient || !body || sending) return;
    setSending(true);
    setError('');
    setNotice('');
    try {
      const { data, error: rpcError } = await supabase.rpc('send_community_private_message', {
        p_callsign: callsign,
        p_token: identityToken,
        p_recipient_callsign: activeRecipient,
        p_body: body,
      });
      if (rpcError) {
        console.error('[Mensajes privados] Falló send_community_private_message', {
          code: rpcError.code,
          message: rpcError.message,
          details: rpcError.details,
          hint: rpcError.hint,
          callsign,
          recipient: activeRecipient,
        });
        setError(`Error del servidor al enviar el mensaje (${rpcError.code || 'sin código'}): ${rpcError.message || 'respuesta sin detalle'}`);
        return;
      }
      if (!data?.ok) {
        const reason = String(data?.reason || 'unknown');
        const reasons: Record<string, string> = {
          forbidden: 'El servidor no pudo validar la identidad de tu indicativo en los mensajes privados.',
          recipient_not_found: 'El servidor no encuentra registrado el indicativo destinatario para mensajes privados.',
          category_mismatch: 'No se pueden enviar mensajes entre radioaficionados y usuarios de 11 metros. Elegí un indicativo de tu misma categoría.',
          invalid_recipient: 'El indicativo destinatario no es válido para una conversación privada.',
          invalid_body: 'El mensaje está vacío o supera el límite permitido.',
          unknown: 'El servidor rechazó el envío sin indicar el motivo.',
        };
        console.warn('[Mensajes privados] El servidor rechazó el envío', {
          reason,
          callsign,
          recipient: activeRecipient,
        });
        setError(reasons[reason] || `El servidor rechazó el envío. Motivo informado: ${reason}`);
        return;
      }
      setDraft('');
      // Enviar push en segundo plano solo después de que Supabase confirme el mensaje.
      // La entrega del mensaje no falla si el servicio push no está configurado.
      void fetch('/api/push-subscription', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'notify-private',
          token: identityToken,
          callsign,
          recipient: activeRecipient,
          messageId: String(data.message?.id || ''),
        }),
      }).catch(() => {});
      await refreshMessages(activeRecipient);
      await refreshConversations();
    } finally {
      setSending(false);
    }
  };

  return (
    <section ref={privateSectionRef} className={`lb-main-section-shell min-w-0 overflow-hidden rounded-xl border border-violet-300 bg-violet-950 p-2.5 text-white sm:p-3 shadow-sm ${isOpen ? 'sm:col-span-2' : ''}`} aria-label="Mensajes privados">
      <div className="lb-main-section-row">
        <InfoHelpButton
          title="Mensajes privados"
          highlight="Los mensajes se traducen automáticamente al idioma que tenga seleccionado cada usuario en su aplicación. Puedes escribir en tu propio idioma y comunicarte con operadores de otros países."
          summary="Este apartado permite mantener conversaciones privadas con otros usuarios de LogBook, sin que los mensajes sean visibles para el resto de la comunidad."
          steps={[
            "Entra en Mensajes privados.",
            "Busca o selecciona al usuario con el que deseas comunicarte.",
            "Abre la conversación y escribe tu mensaje en tu propio idioma.",
            "Envía el mensaje: el destinatario lo recibirá traducido al idioma que tenga seleccionado.",
            "Las respuestas también se mostrarán en tu idioma seleccionado."
          ]}
          purpose="Te permite conversar, intercambiar información, coordinar contactos y comunicarte con operadores de otros países sin que el idioma sea una barrera."
        />
        <button type="button" onClick={() => { const next = !isOpen; setIsOpen(next); window.dispatchEvent(new CustomEvent("private-messages-layout", { detail: { open: next } })); }} className="lb-main-section-toggle flex min-h-[56px] min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={isOpen}>
          <span className="lb-main-section-icon relative"><MessageCircle />
            {(unreadTotal > 0 || deviceSyncNotifications.length > 0) && <span className="lb-counter-badge absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-violet-950 px-1 text-[10px] font-black">{unreadTotal + deviceSyncNotifications.length > 99 ? '99+' : unreadTotal + deviceSyncNotifications.length}</span>}
          </span><span className="lb-main-section-title">MENSAJES PRIVADOS</span>
        </button>
      </div>
      {!isOpen ? null : (
        <>
        <div className="mt-3 border-t border-violet-800 pt-3 grid grid-cols-1 md:grid-cols-[minmax(180px,0.75fr)_minmax(0,1.5fr)]">
          <aside className="border-b border-violet-800 bg-slate-900 p-3 text-slate-100 md:border-b-0 md:border-r">
            {deviceSyncNotifications.map((item) => <div key={item.id} className="mb-3 rounded-xl border border-amber-400 bg-amber-950/70 p-3 text-amber-100" role="status" aria-label="Mensaje de sistema para sincronizar dispositivos">
              <p className="text-xs font-black uppercase tracking-wide">Mensaje de sistema · Sincronización</p>
              <p className="mt-1 text-xs">Se solicitó vincular otro dispositivo con la cuenta {item.callsign}. Introducí este código en el equipo que pidió la sincronización:</p>
              <p className="my-2 rounded-lg bg-slate-950 px-3 py-2 text-center font-mono text-xl font-black tracking-[0.25em]">{item.code}</p>
              <p className="text-[10px]">Vence: {new Date(item.expires_at).toLocaleTimeString()} · Código de un solo uso.</p>
            </div>)}
            {!callsign ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Tu señal distintiva se valida al instalar LogBook eQSL EXPRESS. Si todavía no aparece, recargá la aplicación para sincronizar tu identidad.</p>
            ) : (
              <>
                {accountIdentities.length > 1 && <label className="mb-2 block text-xs font-semibold text-violet-200">Identidad activa
                  <select value={callsign} onChange={(event) => {
                    const next = accountIdentities.find((item) => item.callsign === event.target.value);
                    if (!next) return;
                    localStorage.setItem('community_chat_active_callsign', next.callsign);
                    setCallsign(next.callsign); setActiveRecipient(''); setMessages([]); setConversations([]); setUnreadTotal(0);
                    window.dispatchEvent(new CustomEvent('community-active-identity-changed', { detail: { callsign: next.callsign } }));
                  }} className="mt-1 block w-full rounded-lg border border-violet-500 bg-slate-950 px-3 py-2 font-mono text-sm font-bold text-amber-300">
                    {accountIdentities.map((identity) => <option key={identity.callsign} value={identity.callsign}>{identity.identity_type === '11m' ? '11 metros · ' : 'Radioaficionado · '}{identity.callsign}</option>)}
                  </select>
                </label>}
                <p className="mb-2 rounded-lg border border-amber-400/60 bg-slate-950 px-3 py-2 text-xs text-slate-200">TU INDICATIVO <strong className="ml-2 inline-block font-mono text-base font-black tracking-wider text-amber-300">{callsign}</strong></p>
                <form onSubmit={(event) => { event.preventDefault(); openConversation(recipientDraft); }} className="mb-3 flex gap-1.5">
                  <input value={recipientDraft} onChange={(event) => setRecipientDraft(event.target.value.toUpperCase().replace(/[^A-Z0-9/]/g, ''))} maxLength={24} placeholder="Indicativo destino" aria-label="Indicativo destinatario" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-950 placeholder:text-slate-500 outline-none focus:border-violet-500" />
                  <button type="submit" className="rounded-lg bg-violet-800 px-3 py-2 text-xs font-bold text-white">Abrir</button>
                </form>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-100">Conversaciones</h3>
                  <button type="button" onClick={() => void refreshConversations()} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label="Actualizar conversaciones"><RefreshCw className="h-3.5 w-3.5" /></button>
                </div>
                {conversations.length === 0 ? <div className="py-3 text-xs text-slate-300"><p>Todavía no aparecen conversaciones privadas.</p><button type="button" onClick={() => void refreshConversations()} className="mt-2 font-bold text-violet-800 underline">Volver a cargar</button></div> : (
                  <ul className="space-y-1.5">
                    {conversations.map((conversation) => (
                      <li key={conversation.other_callsign} className="flex items-stretch gap-1.5">
                        <button type="button" onClick={() => openConversation(conversation.other_callsign)} className={'min-w-0 flex-1 rounded-lg border px-3 py-2 text-left ' + (activeRecipient === conversation.other_callsign ? 'border-violet-400 bg-violet-900' : 'border-slate-700 bg-slate-800 hover:bg-slate-700')}>
                          <span className="flex items-center gap-2">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-violet-300 bg-violet-100">
                              {profilePhotos[conversation.other_callsign]
                                ? <img src={profilePhotos[conversation.other_callsign]} alt={`Foto de ${conversation.other_callsign}`} className="h-full w-full object-cover" />
                                : <span className="text-xl leading-none" role="img" aria-label={`Bandera de ${conversation.other_callsign}`}>{profileFlag(conversation.other_callsign)}</span>}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className={'flex items-center justify-between gap-2 rounded-md px-1.5 py-1 font-mono text-sm font-black tracking-wide ' + (activeRecipient === conversation.other_callsign ? 'bg-violet-700 text-white' : 'bg-slate-950 text-amber-300')}><button type="button" onClick={(event) => { event.stopPropagation(); window.dispatchEvent(new CustomEvent('open-user-profile', { detail: { callsign: conversation.other_callsign } })); }} className="min-w-0 truncate text-left underline decoration-dotted underline-offset-2 hover:text-cyan-300" aria-label={`Ver perfil de ${conversation.other_callsign}`}>{conversation.other_callsign}</button>{conversation.unread_count > 0 && <span className="inline-flex min-w-5 items-center justify-center rounded-full border border-emerald-300 bg-emerald-600 px-2 py-0.5 text-xs font-black text-white shadow-sm">{conversation.unread_count}</span>}</span>
                              <span className="mt-1 block truncate text-[11px] font-normal text-slate-500">{conversation.last_body}</span>
                            </span>
                          </span>
                        </button>
                        <button type="button" onClick={() => void deleteConversation(conversation.other_callsign)} disabled={Boolean(deletingConversation)} aria-label={`Eliminar conversación con ${conversation.other_callsign}`} title="Eliminar conversación" className="flex w-10 shrink-0 items-center justify-center rounded-lg border border-red-500/60 bg-red-950 text-red-200 hover:bg-red-900 disabled:opacity-50"><Trash2 className="h-4 w-4" />{deletingConversation === conversation.other_callsign && <span className="sr-only">Eliminando…</span>}</button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </aside>
          <div className="flex min-h-[min(72vh,680px)] min-w-0 flex-col bg-slate-950">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-2.5">
              <div className="flex items-center gap-2">
                {activeRecipient && <button type="button" onClick={() => setActiveRecipient('')} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 md:hidden" aria-label="Volver a conversaciones"><ArrowLeft className="h-4 w-4" /></button>}
                <h3 className="text-sm font-bold">{activeRecipient ? <>Conversación con <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('open-user-profile', { detail: { callsign: activeRecipient } }))} className="ml-1 inline-block rounded-md border border-amber-400/70 bg-slate-950 px-2 py-1 font-mono text-base font-black tracking-wide text-amber-300 underline decoration-dotted underline-offset-2 hover:text-cyan-300" aria-label={`Ver perfil de ${activeRecipient}`}>{activeRecipient}</button></> : 'Elegí una conversación'}</h3>
              </div>
              {activeRecipient && <button type="button" onClick={() => void refreshMessages(activeRecipient)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Actualizar mensajes"><RefreshCw className="h-4 w-4" /></button>}
            </div>
            <div ref={scrollRef} className="flex-1 space-y-2 overflow-y-auto bg-slate-950 p-3" style={{ maxHeight: 'calc(72vh - 150px)', minHeight: 300 }} aria-live="polite">
              
              {activeRecipient && messages.length === 0 && <p className="py-10 text-center text-sm text-slate-500">Todavía no hay mensajes. Escribí el primero.</p>}
              {messages.map((message) => {
                const mine = message.sender_callsign === callsign;
                const sender = message.sender_callsign.trim().toUpperCase();
                const photo = profilePhotos[sender];
                return <article key={message.id} className={'flex max-w-[100%] items-start gap-2 ' + (mine ? 'ml-auto flex-row-reverse' : 'mr-auto flex-row')}>
                  <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('open-user-profile', { detail: { callsign: sender } }))} aria-label={`Ver perfil de ${sender}`} title={`Ver perfil de ${sender}`} className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-violet-300 bg-slate-100 hover:ring-2 hover:ring-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-400">
                    {photo ? <img src={photo} alt={`Foto de ${sender}`} className="h-full w-full object-cover" /> : <span className="text-xl leading-none" role="img" aria-label={`Bandera de ${sender}`}>{profileFlag(sender)}</span>}
                  </button>
                  {moderationRole === 'admin' && sender !== callsign && <button type="button" onClick={() => { setProfileTarget(sender); setProfileNotice(''); }} className="mt-1 rounded-md p-1 text-rose-300 hover:bg-rose-950" aria-label={`Opciones de bloqueo para ${sender}`} title="Opciones de administración"><ShieldAlert className="h-4 w-4" /></button>}
                  <div className={'min-w-0 max-w-[85%] rounded-xl px-3 py-2 ' + (mine ? 'bg-violet-800 text-white' : 'bg-slate-800 text-slate-100')}>
                    <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('open-user-profile', { detail: { callsign: sender } }))} className={'mb-2 inline-block rounded-md border px-2.5 py-1 font-mono text-sm font-black uppercase tracking-wider underline decoration-dotted underline-offset-2 hover:text-cyan-300 ' + (mine ? 'border-amber-300 bg-slate-950 text-amber-300' : 'border-sky-300 bg-slate-950 text-sky-300')} aria-label={`Ver perfil de ${sender}`}>{sender}</button>
                    {parseDistanceShareImage(message.body) ? <DistanceShareMessage body={message.body} /> : <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>}
                    <div className="mt-1 flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5">
                      <p className={'text-[10px] ' + (mine ? 'text-violet-100' : 'text-slate-300')}>{new Date(message.created_at).toLocaleString()}</p>
                      {mine && (
                        <span className={'inline-flex items-center gap-1 text-[10px] font-semibold ' + (message.read_at ? 'text-emerald-300' : message.delivered_at ? 'text-slate-300' : 'text-violet-200')} aria-label={message.read_at ? 'Leído' : message.delivered_at ? 'No leído' : 'Enviado'}>
                          <span aria-hidden="true">{message.read_at ? '✅✅' : message.delivered_at ? '✔️✔️' : '✓'}</span>
                          <span>{message.read_at ? 'Leído' : message.delivered_at ? 'No leído' : 'Enviado'}</span>
                        </span>
                      )}
                      {mine && <button type="button" onClick={() => void deleteOwnMessage(message.id)} disabled={Boolean(deletingMessage)} aria-label="Eliminar mi mensaje" title="Eliminar mi mensaje" className="rounded p-1 text-red-200 hover:bg-red-950 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /></button>}
                    </div>
                  </div>
                </article>;
              })}
            </div>
            {activeRecipient && (
              <form onSubmit={(event) => { event.preventDefault(); void sendMessage(); }} className="flex gap-2 border-t border-slate-800 bg-slate-900 p-3">
                <textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={2000} rows={3} placeholder="Escribí un mensaje privado…" aria-label="Escribí un mensaje privado" className="min-h-20 min-w-0 flex-1 resize-y rounded-xl border border-slate-600 bg-slate-800 px-3 py-2.5 text-sm text-white placeholder:text-slate-400 outline-none focus:border-violet-500" />
                <button type="submit" disabled={sending || !draft.trim()} className="inline-flex items-center gap-1.5 rounded-xl bg-violet-800 px-3 py-2.5 text-sm font-bold text-white disabled:opacity-40"><Send className="h-4 w-4" /><span className="hidden sm:inline">{sending ? 'Enviando…' : 'Enviar'}</span></button>
              </form>
            )}
          </div>
        </div>
        <div className="lb-panel-close-row mt-3 border-t border-violet-800 pt-3">
          <button type="button" onClick={() => setIsOpen(false)} className="lb-panel-close" aria-label="Cerrar mensajes privados">
            CERRAR
          </button>
        </div>
        </>
      )}
      {profileTarget && <div className="fixed inset-0 z-[10030] flex items-center justify-center bg-slate-950/80 p-4" role="dialog" aria-modal="true" aria-labelledby="private-profile-title">
        <section className="w-full max-w-sm rounded-2xl border border-violet-300 bg-slate-900 p-5 text-white shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <h3 id="private-profile-title" className="text-lg font-black">Perfil de {profileTarget}</h3>
            <button type="button" onClick={() => setProfileTarget('')} className="rounded-lg p-2 text-slate-300 hover:bg-slate-800" aria-label="Cerrar perfil"><X className="h-5 w-5" /></button>
          </div>
          <div className="mt-4 flex flex-col items-center gap-3">
            <div className="h-24 w-24 overflow-hidden rounded-full border-2 border-violet-300 bg-slate-800">
              {profilePhotos[profileTarget] ? <img src={profilePhotos[profileTarget]} alt={`Foto de perfil de ${profileTarget}`} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-5xl leading-none" role="img" aria-label={`Bandera de ${profileTarget}`}>{profileFlag(profileTarget)}</div>}
            </div>
            <p className="font-mono text-xl font-black tracking-wider">{profileTarget}</p>
          </div>
          {moderationRole === 'admin' && profileTarget !== callsign && <button type="button" disabled={blockingProfile} onClick={() => void blockProfileAccount()} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 py-3 font-bold text-white hover:bg-rose-600 disabled:opacity-50"><ShieldAlert className="h-4 w-4" />{blockingProfile ? 'Bloqueando…' : 'Bloquear de la app'}</button>}
          {profileNotice && <p role="status" className="mt-3 rounded-lg border border-emerald-700 bg-emerald-950 p-3 text-sm text-emerald-200">{profileNotice}</p>}
          <button type="button" onClick={() => setProfileTarget('')} className="mt-3 w-full rounded-xl border border-slate-600 px-4 py-2.5 text-sm font-semibold text-slate-200">Cerrar</button>
        </section>
      </div>}
      {(error || notice) && <div role={error ? 'alert' : 'status'} className={'border-t px-4 py-3 text-sm ' + (error ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900')}>{error || notice}</div>}
    </section>
  );
};

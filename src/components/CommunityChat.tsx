import React, { useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { MessageCircle, Send, ShieldCheck, Reply, AlertTriangle, Trash2, Sun, Moon, ChevronDown, ChevronUp } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import { flagForCallsign, is11MeterStationIdentifier } from '../services/callsignCountry';
import { parseDistanceShareImage } from '../services/distanceShare';
import { DistanceShareMessage } from './DistanceShareMessage';
import { InfoHelpButton } from './InfoHelpButton';

type OnlineUser = { callsign: string; identityToken?: string; room?: 'ham' | '11m' };
type PresenceIdentity = { callsign: string; room: 'ham' | '11m' };
type AccountIdentity = { callsign: string; identity_type: 'ham' | '11m'; is_primary: boolean };

const openPrivateMessage = (rawCallsign: string) => {
  const callsign = String(rawCallsign || '').trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
  if (callsign.length < 3) return;
  window.dispatchEvent(new CustomEvent('open-private-message', { detail: { callsign } }));
};

// La misma función central se usa en generador, usuarios en línea y Live Spot.
const callsignCountryFlag = (rawCallsign: string): string => {
  const call = String(rawCallsign || '').trim().toUpperCase();
  return flagForCallsign(call, undefined, is11MeterStationIdentifier(call));
};

type ChatMessage = {
  id: string;
  user_id: string | null;
  callsign: string;
  body: string;
  reply_to_callsign: string | null;
  room_key?: 'ham'|'11m'|null;
  created_at: string;
};

export const CommunityChat: React.FC = () => {
  const [session, setSession] = useState<Session | null>(null);
  const [moderationRole, setModerationRole] = useState<string | null>(null);
  const [moderationStatus, setModerationStatus] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [moderationTarget, setModerationTarget] = useState<string | null>(null);
  const [adminPanelOpen, setAdminPanelOpen] = useState(false);
  const [moderatorCandidate, setModeratorCandidate] = useState('');
  const [moderatorTargetSelected, setModeratorTargetSelected] = useState<string | null>(null);
  const [adminSanctions, setAdminSanctions] = useState<any[]>([]);
  const [adminAudit, setAdminAudit] = useState<any[]>([]);
  const isAdmin = moderationRole === 'admin';
  const isModerator = isAdmin || moderationRole === 'moderator';
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const chatSectionRef = useRef<HTMLElement | null>(null);
  const [profilePhotos, setProfilePhotos] = useState<Record<string, string>>({});
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [appLanguage, setAppLanguage] = useState(() => (localStorage.getItem('app_language') || 'es').toLowerCase());
  const [translatedBodies, setTranslatedBodies] = useState<Record<string, string>>({});
  const translationPending = useRef<Set<string>>(new Set());
  const [draft, setDraft] = useState('');
  const [callsign, setCallsign] = useState(() => localStorage.getItem('community_chat_sd')?.trim().toUpperCase() || '');
  const [accountIdentities, setAccountIdentities] = useState<AccountIdentity[]>([]);
  const [activeCallsign, setActiveCallsign] = useState(() => (localStorage.getItem('community_chat_active_callsign') || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase());
  const [dogonSelectedRoom, setDogonSelectedRoom] = useState<'ham'|'11m'>(()=>localStorage.getItem('community_chat_active_room')==='11m'?'11m':'ham');
  const [sdLocked, setSdLocked] = useState(() => Boolean(localStorage.getItem('community_chat_sd')));
  const [identityToken, setIdentityToken] = useState(() => {
    const existing = localStorage.getItem('community_chat_identity_token');
    if (existing) return existing;
    const created = crypto.randomUUID();
    localStorage.setItem('community_chat_identity_token', created);
    return created;
  });
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  // Por privacidad y para no ocupar espacio al entrar, el chat siempre inicia cerrado.
  // Al desplegarlo, los usuarios nuevos verán aquí mismo la validación de su señal distintiva.
  const [chatCollapsed, setChatCollapsed] = useState(true);
  const [unreadByRoom, setUnreadByRoom] = useState<{ham:number; '11m':number}>({ham:0,'11m':0});
  const toggleCommunityChat = () => {
    const room = activeRoom;
    localStorage.setItem('community_chat_last_read_' + identityToken + '_' + room, new Date().toISOString());
    setUnreadByRoom(current => ({ ...current, [room]: 0 }));
    setChatCollapsed((current) => !current);
  };

  // Los enlaces de invitación a LB COMUNICACION llevan primero al registro
  // de identidad cuando el destinatario todavía no tiene SD/indicativo validado.
  useEffect(() => {
    const openIdentityRegistration = () => {
      setChatCollapsed(false);
      window.setTimeout(() => chatSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    };
    window.addEventListener('logbook-open-identity-registration', openIdentityRegistration);
    const params = new URLSearchParams(window.location.search);
    if (params.get('open_lb_register') === '1' && !localStorage.getItem('community_chat_sd')) {
      openIdentityRegistration();
      params.delete('open_lb_register');
      const query = params.toString();
      window.history.replaceState({}, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);
    }
    return () => window.removeEventListener('logbook-open-identity-registration', openIdentityRegistration);
  }, []);

  // Al abrir el chat, llevar su encabezado al borde superior de la pantalla.
  // El listado conserva su propio scroll y queda posicionado en el mensaje más reciente.
  useEffect(() => {
    if (chatCollapsed) return;
    const frame = window.requestAnimationFrame(() => {
      chatSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.requestAnimationFrame(() => {
        const container = messagesContainerRef.current;
        if (container) container.scrollTop = container.scrollHeight;
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [chatCollapsed]);
  const [darkChat, setDarkChat] = useState(() => localStorage.getItem('community_chat_theme') !== 'light');
  const toggleChatTheme = () => setDarkChat((current) => { const next = !current; localStorage.setItem('community_chat_theme', next ? 'dark' : 'light'); return next; });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [adminNotice, setAdminNotice] = useState('');
  const [error, setError] = useState('');
  const [moderationBusy, setModerationBusy] = useState(false);
  const [moderationDialog, setModerationDialog] = useState<{ title: string; body: string; callsign: string } | null>(null);
  const [accountBlockedNotice, setAccountBlockedNotice] = useState(false);
  const [blockedCallsign, setBlockedCallsign] = useState('');

  useEffect(() => {
    const updateToken = (event: Event) => {
      const next = String((event as CustomEvent<{ token?: string }>).detail?.token || localStorage.getItem('community_chat_identity_token') || '');
      if (next) setIdentityToken(next);
    };
    window.addEventListener('community-identity-token-updated', updateToken);
    return () => window.removeEventListener('community-identity-token-updated', updateToken);
  }, []);

  // Comprobar el bloqueo al recuperar la identidad o al entrar con una SD guardada.
  useEffect(() => {
    let active = true;
    const checkBlockedIdentity = async () => {
      const candidate = String(callsign || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase();
      if (!supabase || !candidate) return;
      const { data, error: checkError } = await supabase.rpc('community_is_blocked', { p_callsign: candidate });
      if (!active) return;
      if (checkError) {
        console.warn('[LogBook chat] No se pudo comprobar el bloqueo de la identidad:', checkError);
        return;
      }
      if (data === true) {
        setBlockedCallsign(candidate);
        setAccountBlockedNotice(true);
      }
    };
    void checkBlockedIdentity();
    return () => { active = false; };
  }, [callsign]);

  // Recover a previously registered callsign from this device token if local storage
  // lost the callsign value. Never ask the user to invent a replacement in that case.
  useEffect(() => {
    let active = true;
    const recoverCallsign = async () => {
      const saved = (localStorage.getItem('community_chat_sd') || '').trim().toUpperCase();
      if (saved || !supabase || !identityToken) return;
      const { data, error: recoveryError } = await supabase.rpc('resolve_community_callsign', { p_token: identityToken });
      if (!active || recoveryError || typeof data !== 'string' || !data.trim()) return;
      const recovered = data.trim().toUpperCase();
      localStorage.setItem('community_chat_sd', recovered);
      setCallsign(recovered);
      setSdLocked(true);
      window.dispatchEvent(new Event('user-profile-updated'));
      setNotice('Recuperamos tu señal distintiva registrada: ' + recovered + '.');
    };
    void recoverCallsign();
    return () => { active = false; };
  }, [identityToken]);

  useEffect(() => {
    let active = true;
    const loadAccountIdentities = async () => {
      if (!supabase || !identityToken || !callsign) return;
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
      setActiveCallsign(selected.callsign);
      localStorage.setItem('community_chat_active_callsign', selected.callsign);
      window.dispatchEvent(new CustomEvent('community-account-identities-loaded', { detail: { identities: options, activeCallsign: selected.callsign } }));
      window.dispatchEvent(new CustomEvent('community-active-identity-changed', { detail: { callsign: selected.callsign } }));
    };
    void loadAccountIdentities();
    const onIdentityUpdate = () => { void loadAccountIdentities(); };
    const onActiveChange = (event: Event) => {
      const next = String((event as CustomEvent<{ callsign?: string }>).detail?.callsign || '').trim().toUpperCase();
      if (next) setActiveCallsign(next);
    };
    window.addEventListener('user-profile-updated', onIdentityUpdate);
    window.addEventListener('community-active-identity-changed', onActiveChange);
    return () => {
      active = false;
      window.removeEventListener('user-profile-updated', onIdentityUpdate);
      window.removeEventListener('community-active-identity-changed', onActiveChange);
    };
  }, [callsign, identityToken]);

  const activeIdentityType = accountIdentities.find((item) => item.callsign === activeCallsign)?.identity_type
    || (is11MeterStationIdentifier(activeCallsign || callsign) ? '11m' : 'ham');
  const isDogonDualAccount = (callsign || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase() === 'DOGON1K';
  const activeRoom: 'ham'|'11m' = isDogonDualAccount ? dogonSelectedRoom : activeIdentityType;

  useEffect(() => {
    const client = supabase;
    if (!client || !identityToken || !activeRoom) return;
    let mounted = true;
    const keyFor = (target: 'ham'|'11m') => 'community_chat_last_read_' + identityToken + '_' + target;
    const refresh = async (target: 'ham'|'11m') => {
      if (!chatCollapsed) {
        localStorage.setItem(keyFor(target), new Date().toISOString());
        if (mounted) setUnreadByRoom(current => ({ ...current, [target]: 0 }));
        return;
      }
      let cursor = localStorage.getItem(keyFor(target));
      if (!cursor) {
        cursor = new Date().toISOString();
        localStorage.setItem(keyFor(target), cursor);
        if (mounted) setUnreadByRoom(current => ({ ...current, [target]: 0 }));
        return;
      }
      let query = client.from('community_messages').select('id', { count: 'exact', head: true })
        .eq('room_key', target).gt('created_at', cursor);
      const own = (activeCallsign || callsign).trim().toUpperCase();
      if (own) query = query.neq('callsign', own);
      const { count, error } = await query;
      if (mounted && !error) setUnreadByRoom(current => ({ ...current, [target]: Number(count || 0) }));
    };
    const refreshActive = () => { if (!document.hidden) void refresh(activeRoom); };
    void refresh(activeRoom);
    const channel = client.channel('community-unread-' + identityToken + '-' + activeRoom)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'community_messages', filter: 'room_key=eq.' + activeRoom }, () => {
        if (chatCollapsed || document.hidden) void refresh(activeRoom);
      }).subscribe();
    const poll = window.setInterval(refreshActive, 15000);
    window.addEventListener('logbook-app-resumed', refreshActive);
    return () => {
      mounted = false;
      window.clearInterval(poll);
      window.removeEventListener('logbook-app-resumed', refreshActive);
      void client.removeChannel(channel);
    };
  }, [identityToken, activeRoom, activeCallsign, callsign, chatCollapsed]);
  const communityUnreadCount = unreadByRoom[activeRoom] || 0;
  const visibleMessages = messages.filter((message) => {
    if (message.callsign.trim().toUpperCase() === 'LU1TSB/4RC978') return false;
    const messageRoom = message.room_key || (is11MeterStationIdentifier(message.callsign) ? '11m' : 'ham');
    return messageRoom === activeRoom;
  });
  // Cada usuario ve únicamente la lista de la identidad que está utilizando ahora.
  // Tener ambas identidades vinculadas no habilita la visualización simultánea de ambas salas.
  const visibleOnlineUsers = onlineUsers.filter((user) =>
    (user.room || (is11MeterStationIdentifier(user.callsign) ? '11m' : 'ham')) === activeRoom
  );

  useEffect(() => {
    const onRoomChanged = (event: Event) => {
      if ((callsign || localStorage.getItem('community_chat_sd') || '').trim().toUpperCase() !== 'DOGON1K') return;
      const next = (event as CustomEvent<{room?:string}>).detail?.room;
      if (next === 'ham' || next === '11m') {
        localStorage.setItem('community_chat_active_room',next);
        setDogonSelectedRoom(next);
      }
    };
    window.addEventListener('community-room-changed',onRoomChanged);
    return () => window.removeEventListener('community-room-changed',onRoomChanged);
  },[callsign]);

  // Public chat identities use a device token, not Supabase Auth. Resolve moderation
  // privileges against the server-side role table so public users cannot impersonate staff.
  useEffect(() => {
    let active = true;
    const loadModerationRole = async () => {
      if (!supabase || !callsign || !identityToken) {
        if (active) { setModerationRole(null); setModerationStatus(''); }
        return;
      }
      const { data, error: roleError } = await supabase.rpc('community_actor_role', {
        p_callsign: callsign.trim().toUpperCase(),
        p_token: identityToken,
      });
      if (!active) return;
      if (roleError) {
        console.warn('[LogBook chat] moderation role lookup:', roleError);
        setModerationRole(null);
        setModerationStatus('No se pudieron verificar los privilegios en Supabase.');
      } else {
        const verifiedRole = data === 'admin' || data === 'moderator' ? data : null;
        setModerationRole(verifiedRole);
        setModerationStatus(callsign.trim().toUpperCase() === 'LU1TSB' && !verifiedRole
          ? 'LU1TSB no está verificado como administrador en este dispositivo: el token de identidad no coincide con el registro de Supabase.'
          : '');
      }
    };
    void loadModerationRole();
    return () => { active = false; };
  }, [callsign, identityToken]);

  useEffect(() => {
    if (!supabase) return;
    let mounted = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!mounted) return;
      if (sessionError) console.warn('[LogBook chat] session lookup:', sessionError);
      setSession(data.session);
      if (data.session) {
        localStorage.setItem('logbook_chat_authenticated', '1');
        localStorage.removeItem('logbook_chat_invitation_pending');
      }
      const saved = localStorage.getItem('community_chat_sd') || '';
      if (saved) setCallsign(String(saved).trim().toUpperCase());
    });
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      if (nextSession) {
        localStorage.setItem('logbook_chat_authenticated', '1');
        localStorage.removeItem('logbook_chat_invitation_pending');
        const saved = localStorage.getItem('community_chat_sd') || '';
        if (saved) setCallsign(String(saved).trim().toUpperCase());
        setNotice('Sesión iniciada. Ya podés participar del chat.');
      }
    });
    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (chatCollapsed) return;
    const client = supabase;
    if (!client) {
      setMessages([]);
      return;
    }
    let active = true;
    const loadMessages = async () => {
      setError('');
      const { data, error: loadError } = await client
        .from('community_messages')
        .select('id,user_id,callsign,body,reply_to_callsign,room_key,created_at')
        .order('created_at', { ascending: true })
        .limit(100);
      if (!active) return;
      if (loadError) setError('No se pudieron cargar los mensajes. Revisá la configuración de la tabla y sus permisos.');
      else setMessages(((data || []) as ChatMessage[]).sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()));
    };
    void loadMessages();
    const refreshAfterResume = () => { if (!document.hidden) void loadMessages(); };
    window.addEventListener('logbook-app-resumed', refreshAfterResume);
    // Poll as a fallback so messages still appear on other devices if Realtime
    // publication/subscription is unavailable in the Supabase project.
    const pollId = window.setInterval(() => { if (!document.hidden) void loadMessages(); }, 15000);
    const channel = client
      .channel('logbook-community-messages')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'community_messages' }, (payload) => {
        const incoming = payload.new as ChatMessage;
        setMessages((current) => current.some((item) => item.id === incoming.id) ? current : [...current, incoming].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()).slice(-100));
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'community_messages' }, (payload) => {
        const removed = payload.old as Partial<ChatMessage>;
        if (removed.id) setMessages((current) => current.filter((item) => item.id !== removed.id));
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('La conexión en tiempo real no está disponible. Revisá que Realtime esté habilitado en Supabase.');
        }
      });
    return () => {
      active = false;
      window.clearInterval(pollId);
      window.removeEventListener('logbook-app-resumed', refreshAfterResume);
      void supabase?.removeChannel(channel);
    };
  }, [chatCollapsed]);


  // Keep the newest community message visible; older messages move upward in the scroll area.
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  }, [messages]);

  // Publish presence for the whole LogBook session, even while the chat panel is collapsed.
  // A single shared topic counts operators from both HAM and 11m rooms; the roster stays room-specific.
  useEffect(() => {
    const client = supabase;
    if (!client || !(activeCallsign || callsign).trim() || !identityToken) {
      setOnlineUsers([]);
      window.dispatchEvent(new CustomEvent('logbook-online-users', { detail: { users: [], count: 0 } }));
      window.dispatchEvent(new CustomEvent('logbook-online-user-count', { detail: { count: 0 } }));
      return;
    }

    let active = true;
    let presenceChannel: ReturnType<NonNullable<typeof supabase>["channel"]> | null = null;
    let resumeHandler: (() => void) | undefined;

    const connectPresence = async () => {
      // React StrictMode and fast identity changes can briefly leave the previous
      // channel registered. Remove it before creating/reusing this topic, otherwise
      // Realtime may return an already-subscribed channel that rejects new callbacks.
      const previousChannels = client.getChannels().filter(
        (channel) => channel.topic.startsWith('realtime:logbook-community-presence:')
      );
      if (previousChannels.length) {
        await Promise.all(previousChannels.map((channel) => client.removeChannel(channel)));
      }
      if (!active) return;

      const channel = client.channel('logbook-community-presence', {
        config: { presence: { key: identityToken } },
      });
      presenceChannel = channel;

      // Publicar exclusivamente la identidad activa; nunca anunciar todas las identidades
      // vinculadas. Así los demás dispositivos la retiran de la sala anterior al cambiar.
      const activePresenceIdentity: PresenceIdentity = {
        callsign: (activeCallsign || callsign).trim().toUpperCase(),
        room: activeRoom,
      };

      const refreshOnlineUsers = () => {
        if (!active) return;
        const state = channel.presenceState() as Record<string, Array<{
          callsign?: string;
          identityToken?: string;
          room?: string;
          identities?: Array<{ callsign?: string; room?: string; identity_type?: string }>;
        }>>;
        const allUnique = new Map<string, OnlineUser>();
        const uniqueOnlinePeople = new Set<string>();
        Object.entries(state).forEach(([presenceKey, entries]) => {
          entries.forEach((entry) => {
            // Presence uses the account identity token as its key. Count that token once,
            // even when the same account advertises both ham and 11m callsigns.
            const personKey = String(entry.identityToken || presenceKey || entry.callsign || '').trim();
            if (personKey) uniqueOnlinePeople.add(personKey);

            // Cada estado de presencia contiene una sola identidad activa.
            const clean = String(entry.callsign || '').trim().toUpperCase();
            if (!clean) return;
            const room: 'ham' | '11m' = entry.room === '11m' || is11MeterStationIdentifier(clean) ? '11m' : 'ham';
            allUnique.set(clean, { callsign: clean, identityToken: entry.identityToken, room });
          });
        });
        const allUsers = Array.from(allUnique.values()).sort((a, b) => a.callsign.localeCompare(b.callsign));
        const onlinePeopleCount = uniqueOnlinePeople.size;
        setOnlineUsers(allUsers);
        window.dispatchEvent(new CustomEvent('logbook-online-users', { detail: { users: allUsers, count: onlinePeopleCount } }));
        window.dispatchEvent(new CustomEvent('logbook-online-user-count', { detail: { count: onlinePeopleCount } }));
      };

      resumeHandler = () => {
        if (document.hidden || !active) return;
        void channel.track({
          callsign: (activeCallsign || callsign).trim().toUpperCase(),
          identityToken,
          room: activeRoom,
          identities: [activePresenceIdentity],
        }).then(refreshOnlineUsers).catch(() => {});
      };
      window.addEventListener('logbook-app-resumed', resumeHandler);

      // All Presence callbacks are registered before subscribe().
      channel
        .on('presence', { event: 'sync' }, refreshOnlineUsers)
        .on('presence', { event: 'join' }, refreshOnlineUsers)
        .on('presence', { event: 'leave' }, refreshOnlineUsers)
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED' && active) {
            await channel.track({ callsign: (activeCallsign || callsign).trim().toUpperCase(), identityToken, room: activeRoom, identities: [activePresenceIdentity] });
            refreshOnlineUsers();
          }
        });
    };

    void connectPresence();

    return () => {
      active = false;
      if (resumeHandler) window.removeEventListener('logbook-app-resumed', resumeHandler);
      const channelToRemove = presenceChannel;
      if (channelToRemove) {
        void (async () => {
          await channelToRemove.untrack();
          await client.removeChannel(channelToRemove);
        })();
      }
    };
  }, [activeCallsign, callsign, identityToken, activeRoom, accountIdentities]);

  // Load shared profile photos for the callsigns visible in the community chat.
  const profileCallsignKey = Array.from(new Set(messages.map((message) => message.callsign.trim().toUpperCase()).filter(Boolean))).join('|');
  useEffect(() => {
    const client = supabase;
    if (!client || !profileCallsignKey || chatCollapsed) {
      setProfilePhotos({});
      return;
    }
    let active = true;
    const loadProfilePhotos = async () => {
      const requested = profileCallsignKey.split('|');
      const { data, error: photoError } = await client.rpc('community_profile_photos', { p_callsigns: requested });
      if (!active || photoError) return;
      const next: Record<string, string> = {};
      (data || []).forEach((row: { callsign: string; photo_data_url: string }) => {
        if (row?.callsign && row?.photo_data_url) next[String(row.callsign).trim().toUpperCase()] = row.photo_data_url;
      });
      setProfilePhotos(next);
    };
    void loadProfilePhotos();
    const refreshId = window.setInterval(() => { if (!document.hidden) void loadProfilePhotos(); }, 60000);
    const refreshOnProfileChange = () => { void loadProfilePhotos(); };
    window.addEventListener('user-profile-updated', refreshOnProfileChange);
    return () => {
      active = false;
      window.clearInterval(refreshId);
      window.removeEventListener('user-profile-updated', refreshOnProfileChange);
    };
  }, [profileCallsignKey, chatCollapsed]);

  // Translate messages only for display; the original text remains stored in Supabase.
  // The selected app language is per-device, so each visitor sees their own translation.
  useEffect(() => {
    const syncLanguage = () => setAppLanguage((localStorage.getItem('app_language') || 'es').toLowerCase());
    window.addEventListener('user-profile-updated', syncLanguage);
    window.addEventListener('storage', syncLanguage);
    return () => {
      window.removeEventListener('user-profile-updated', syncLanguage);
      window.removeEventListener('storage', syncLanguage);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const targetLanguage = appLanguage || 'es';
    const recentMessages = messages.slice(-30);
    const translateMessages = async () => {
      for (const message of recentMessages) {
        const key = targetLanguage + ':' + message.id;
        if (translatedBodies[key] || translationPending.current.has(key) || !message.body.trim() || parseDistanceShareImage(message.body)) continue;
        translationPending.current.add(key);
        try {
          const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=' + encodeURIComponent(targetLanguage) + '&dt=t&q=' + encodeURIComponent(message.body);
          const response = await fetch(url);
          if (!response.ok) continue;
          const result = await response.json();
          const translated = Array.isArray(result?.[0]) ? result[0].map((part: any) => typeof part?.[0] === 'string' ? part[0] : '').join('') : '';
          if (active && translated.trim()) setTranslatedBodies((current) => ({ ...current, [key]: translated }));
        } catch {
          // If translation is unavailable, leave the original message visible.
        } finally {
          translationPending.current.delete(key);
        }
      }
    };
    void translateMessages();
    return () => { active = false; };
  }, [messages, appLanguage]);

  const saveCallsign = async () => {
    if (!supabase || busy) return;
    const cleanCallsign = callsign.trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
    if (cleanCallsign.length < 3 || cleanCallsign.length > 24) {
      setError('Ingresá un indicativo válido de entre 3 y 24 caracteres.');
      return;
    }
    const previousCallsign = (localStorage.getItem('community_chat_sd') || '').trim().toUpperCase();
    const { data: blockedStatus, error: blockedCheckError } = await supabase.rpc('community_is_blocked', { p_callsign: cleanCallsign });
    if (blockedCheckError) {
      setError('No se pudo verificar el estado de acceso. Volvé a intentarlo.');
      return;
    }
    if (blockedStatus === true) {
      setBlockedCallsign(cleanCallsign);
      setAccountBlockedNotice(true);
      setError('');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (previousCallsign && previousCallsign !== cleanCallsign) {
        const { data, error: changeError } = await supabase.rpc('change_community_callsign', {
          p_current_callsign: previousCallsign,
          p_new_callsign: cleanCallsign,
          p_token: identityToken,
        });
        if (changeError || !data?.ok) {
          setError(data?.reason === 'taken' ? 'Ese indicativo ya está registrado por otra persona.' : 'No se pudo cambiar el indicativo. Primero hay que aplicar la migración 3 en Supabase.');
          return;
        }
      } else {
        const { data, error: registerError } = await supabase.rpc('register_community_callsign', {
          p_callsign: cleanCallsign,
          p_token: identityToken,
        });
        if (registerError || !data?.ok) {
          setError(data?.reason === 'taken' ? 'Ese indicativo ya está registrado por otra persona.' : 'No se pudo guardar el indicativo. Revisá que las migraciones públicas estén aplicadas.');
          return;
        }
      }
      localStorage.setItem('community_chat_sd', cleanCallsign);
      localStorage.setItem('community_chat_active_callsign', cleanCallsign);
      setCallsign(cleanCallsign);
      setActiveCallsign(cleanCallsign);
      setSdLocked(true);
      window.dispatchEvent(new Event('user-profile-updated'));
      setNotice('Señal distintiva guardada en este dispositivo.');
    } finally {
      setBusy(false);
    }
  };

  const sendMessage = async () => {
    if (!supabase || busy) return;
    const body = draft.trim();
    const cleanCallsign = (activeCallsign || localStorage.getItem('community_chat_sd') || callsign).trim().toUpperCase();
    if (!body) return;
    if (cleanCallsign.length < 3 || cleanCallsign.length > 24) { setError('Ingresá tu SD/indicativo antes de enviar.'); return; }
    setBusy(true); setError('');
    try {
      const previousCallsign = (localStorage.getItem('community_chat_sd') || '').trim().toUpperCase();
      if (cleanCallsign === previousCallsign) {
        const { data: identityData, error: identityError } = await supabase.rpc('register_community_callsign', { p_callsign: cleanCallsign, p_token: identityToken });
        if (identityError || !identityData?.ok) { setError(identityData?.reason === 'taken' ? 'Ese SD ya está registrado por otra persona. No se permiten duplicados.' : identityData?.reason === 'locked' ? 'Este dispositivo ya tiene un SD registrado. Usá «Cambiar indicativo» para corregirlo.' : 'No se pudo registrar tu SD. Revisá que las migraciones del chat estén aplicadas en Supabase.'); return; }
      } else if (!accountIdentities.some((item) => item.callsign === cleanCallsign)) {
        setError('La identidad seleccionada no está vinculada a esta cuenta. Registrala desde el Libro de Guardia.');
        return;
      }
      if (cleanCallsign === previousCallsign) {
        localStorage.setItem('community_chat_sd', cleanCallsign);
        setCallsign(cleanCallsign);
        setSdLocked(true);
      }
      const { data, error: sendError } = await supabase.rpc('post_community_message', { p_callsign: cleanCallsign, p_token: identityToken, p_body: body, p_reply_to_callsign: replyTo?.callsign || null, p_room: activeRoom });
      if (sendError || !data?.ok) {
        console.error('[LogBook chat] public message insert error:', sendError || data);
        if (data?.reason === 'sanctioned' || data?.reason === 'blocked' || data?.reason === 'silenced') {
          setAccountBlockedNotice(true);
          setError('');
        } else {
          setError('No se pudo enviar. Verificá que las migraciones públicas del chat estén aplicadas en Supabase.');
        }
        return;
      }
      if (data.message) setMessages((current) => current.some((item) => item.id === data.message.id) ? current : [...current, data.message as ChatMessage].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()).slice(-100));
      setDraft(''); setReplyTo(null);
    } finally { setBusy(false); }
  };
  const deleteMessage = async (message: ChatMessage) => {
    const actorCallsign = (localStorage.getItem('community_chat_sd') || callsign).trim().toUpperCase();
    if (!supabase || !isModerator || !actorCallsign || deletingId) return;
    if (!window.confirm(`¿Eliminar definitivamente el mensaje de ${message.callsign}?`)) return;
    setDeletingId(message.id);
    setError('');
    try {
      // Use the protected moderation RPC; direct table DELETE requires a different auth model.
      const { data, error: deleteError } = await supabase.rpc('community_moderation_action', {
        p_callsign: actorCallsign,
        p_token: identityToken,
        p_action: 'delete_message',
        p_target_callsign: message.callsign,
        p_reason: message.id,
      });
      if (deleteError || !data?.ok) {
        console.error('[LogBook chat] moderation delete failed:', deleteError || data);
        setError(data?.reason === 'forbidden'
          ? 'Tu indicativo no tiene permisos de moderación en Supabase.'
          : 'No se pudo eliminar el mensaje. Comprobá que esté aplicada la migración de moderación y que tu indicativo tenga el rol correcto.');
        return;
      }
      setMessages((current) => current.filter((item) => item.id !== message.id));
      setNotice('Mensaje eliminado.');
    } finally {
      setDeletingId(null);
    }
  };

  const callModerationAction = async (action: string, targetCallsign?: string, sanctionType?: string, durationMinutes?: number, reason?: string) => {
    const actorCallsign = (localStorage.getItem('community_chat_sd') || callsign).trim().toUpperCase();
    if (!supabase || !isModerator || !actorCallsign) {
      setError('No se verificaron los permisos de moderación de este dispositivo.');
      return null;
    }
    const { data, error: actionError } = await supabase.rpc('community_moderation_action', {
      p_callsign: actorCallsign,
      p_token: identityToken,
      p_action: action,
      p_target_callsign: targetCallsign || null,
      p_sanction_type: sanctionType || null,
      p_duration_minutes: durationMinutes ?? null,
      p_reason: reason || null,
    });
    if (actionError || !data?.ok) {
      console.error('[LogBook chat] moderation action failed:', actionError || data);
      const reasonCode = data?.reason;
      setError(reasonCode === 'forbidden'
        ? 'Supabase rechazó la acción: el indicativo y el token de este dispositivo no tienen ese privilegio.'
        : reasonCode === 'invalid_target'
          ? 'El indicativo de destino no está registrado o no puede moderarse.'
          : reasonCode === 'not_found'
            ? 'El registro que intentaste modificar ya no existe o ya fue revertido.'
            : 'La acción de moderación falló. Revisá la migración de moderación en Supabase.');
      return null;
    }
    return data;
  };

  const applySanction = async (targetCallsign: string, sanctionType: 'silence' | 'block', durationMinutes?: number) => {
    const target = targetCallsign.trim().toUpperCase();
    const actorCallsign = (localStorage.getItem('community_chat_sd') || callsign).trim().toUpperCase();
    if (!target || target === actorCallsign || moderationBusy) return;
    const durationLabel = durationMinutes === 5 ? '5 minutos' : durationMinutes === 60 ? '1 hora' : durationMinutes === 10080 ? '7 días' : '';
    const actionLabel = sanctionType === 'block' ? 'bloquear permanentemente' : `silenciar durante ${durationLabel}`;
    if (!window.confirm(`¿Querés ${actionLabel} a ${target}?`)) return;
    setModerationBusy(true);
    setModerationTarget(target);
    setError('');
    try {
      const result = await callModerationAction(sanctionType, target, sanctionType, durationMinutes, 'Moderación desde el chat');
      if (!result) return;
      if (sanctionType === 'block') setMessages((current) => current.filter((message) => message.callsign.trim().toUpperCase() !== target));
      setNotice('');
      setModerationDialog({
        callsign: target,
        title: sanctionType === 'block' ? 'Bloqueo aplicado' : 'Silenciamiento aplicado',
        body: sanctionType === 'block'
          ? `La cuenta ${target} quedó bloqueada para participar en el chat. Cuando intente escribir, recibirá un aviso para comunicarse con administración en lu1tsb.4rc978@gmail.com.`
          : `${target} quedó silenciado durante ${durationLabel}.`,
      });
      if (isAdmin && adminPanelOpen) await loadAdminData('list_sanctions');
    } finally {
      setModerationBusy(false);
      setModerationTarget(null);
    }
  };

  const loadAdminData = async (kind: 'list_sanctions' | 'list_audit') => {
    if (!isAdmin) {
      setError('Solo LU1TSB, como administrador, puede consultar estos registros.');
      return;
    }
    setModerationBusy(true);
    setError('');
    try {
      const result = await callModerationAction(kind);
      if (!result) return;
      if (kind === 'list_sanctions') setAdminSanctions(Array.isArray(result.sanctions) ? result.sanctions : []);
      else setAdminAudit(Array.isArray(result.audit) ? result.audit : []);
      setNotice(kind === 'list_sanctions' ? 'Listado de sanciones actualizado.' : 'Auditoría actualizada.');
    } finally {
      setModerationBusy(false);
    }
  };

  const appointModerator = async (selectedCallsign?: string) => {
    const target = (selectedCallsign || moderatorCandidate).trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
    if (!isAdmin || target.length < 3 || target === 'LU1TSB' || moderationBusy) {
      setError('Ingresá un indicativo válido distinto de LU1TSB.');
      return;
    }
    if (!window.confirm(`¿Dar privilegios de moderador a ${target}? Podrá borrar mensajes, silenciar y bloquear.`)) return;
    setModerationBusy(true);
    setError('');
    try {
      const result = await callModerationAction('appoint_moderator', target);
      if (!result) return;
      setModeratorCandidate('');
      setModeratorTargetSelected(null);
      setAdminNotice(`${target} ahora tiene rol de moderador.`);
    } finally {
      setModerationBusy(false);
    }
  };

  const reverseSanction = async (sanction: any) => {
    if (!isAdmin || moderationBusy || !sanction?.id) return;
    if (!window.confirm(`¿Levantar la sanción aplicada a ${sanction.target_callsign}?`)) return;
    setModerationBusy(true);
    setError('');
    try {
      const result = await callModerationAction('reverse_sanction', sanction.target_callsign, undefined, undefined, sanction.id);
      if (!result) return;
      setAdminSanctions((current) => current.map((item) => item.id === sanction.id ? { ...item, active: false, reversed_at: new Date().toISOString(), reversed_by: 'LU1TSB' } : item));
      setNotice(`Sanción de ${sanction.target_callsign} levantada.`);
    } finally {
      setModerationBusy(false);
    }
  };

  const signOut = async () => {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) setError('No se pudo cerrar la sesión.');
    else {
      setSession(null);
      localStorage.removeItem('logbook_chat_authenticated');
      setMessages([]);
      setNotice('Sesión cerrada.');
    }
  };

  return (
    <section ref={chatSectionRef} id="community-chat" className="lb-main-section-shell mb-6 scroll-mt-2 min-w-0 overflow-visible" aria-label="Chat de la comunidad">
      <div className="lb-main-section-row">
        <InfoHelpButton
            title="CHAT eQSL EXPRESS"
            highlight="Puedes escribir en tu idioma: los mensajes se traducen automáticamente al idioma seleccionado por cada usuario."
            summary="El chat comunitario permite conversar con otros operadores de LogBook en tiempo real. Hay salas diferenciadas para Radioafición y 11 Metros."
            steps={[
              "Entra en la sala correspondiente a tu actividad: Radioafición o 11 Metros.",
              "Escribe tu mensaje normalmente, en tu propio idioma, y envíalo.",
              "Los demás usuarios verán el mensaje traducido al idioma que tengan seleccionado en la aplicación.",
              "Lee las respuestas y continúa la conversación; también las recibirás traducidas a tu idioma.",
              "El indicador de usuarios en línea muestra cuántos operadores están conectados a esa sala."
            ]}
            purpose="Facilita el intercambio de información y la comunicación entre operadores de distintos países sin que el idioma sea una barrera."
          />
          <button type="button" onClick={toggleCommunityChat} aria-expanded={!chatCollapsed} className="lb-main-section-toggle flex min-w-0 flex-1 items-center gap-3 text-left">
            <span className="lb-main-section-icon"><MessageCircle /></span><span className="lb-main-section-title">CHAT EXPRESS</span>
            {communityUnreadCount > 0 && <span className="ml-auto inline-flex min-w-5 h-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[10px] font-black text-white" aria-label={communityUnreadCount + ' mensajes nuevos'}>{communityUnreadCount > 99 ? '99+' : communityUnreadCount}</span>}
            {chatCollapsed ? <ChevronDown className="lb-main-section-chevron" /> : <ChevronUp className="lb-main-section-chevron" />}
          </button>
      </div>
      {!chatCollapsed && <>
      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200">
        <span className="inline-flex items-center gap-1.5 text-emerald-300" aria-live="polite"><span className="h-2 w-2 rounded-full bg-emerald-400" />{visibleOnlineUsers.length} {visibleOnlineUsers.length === 1 ? 'usuario en línea' : 'usuarios en línea'}</span>
        <button type="button" onClick={toggleChatTheme} className="rounded-lg p-2 text-slate-300 hover:bg-slate-800" aria-label={darkChat ? "Cambiar a fondo claro" : "Cambiar a fondo oscuro"} title={darkChat ? "Fondo claro" : "Fondo oscuro"}>{darkChat ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</button>
      </div>
      {isAdmin && <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:px-5">
        <button type="button" onClick={() => setAdminPanelOpen((open) => !open)} className="font-bold underline underline-offset-2">Herramientas del administrador LU1TSB {adminPanelOpen ? '−' : '+'}</button>
        {adminPanelOpen && <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={moderationBusy} onClick={() => void loadAdminData('list_sanctions')} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold disabled:opacity-50">Ver sanciones</button>
            <button type="button" disabled={moderationBusy} onClick={() => void loadAdminData('list_audit')} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold disabled:opacity-50">Ver auditoría</button>
          </div>
          <div className="flex flex-wrap gap-2">
            <input value={moderatorCandidate} onChange={(e) => setModeratorCandidate(e.target.value.toUpperCase().replace(/[^A-Z0-9/]/g, ''))} maxLength={24} placeholder="Indicativo para nombrar moderador" className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs text-slate-900" />
            <button type="button" disabled={moderationBusy || moderatorCandidate.trim().length < 3} onClick={() => void appointModerator()} className="rounded-lg bg-amber-800 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Nombrar</button>
          </div>
          {adminSanctions.length > 0 && <div className="space-y-2"><p className="font-bold">Sanciones</p>{adminSanctions.map((sanction) => <div key={sanction.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white p-2 text-xs"><span><strong>{sanction.target_callsign}</strong> · {sanction.sanction_type} · {sanction.active ? 'activa' : 'levantada'}{sanction.expires_at ? ` · hasta ${new Date(sanction.expires_at).toLocaleString()}` : ''}</span>{sanction.active && <button type="button" disabled={moderationBusy} onClick={() => void reverseSanction(sanction)} className="rounded border border-amber-300 px-2 py-1 font-semibold disabled:opacity-50">Levantar</button>}</div>)}</div>}
          {adminAudit.length > 0 && <div className="space-y-1"><p className="font-bold">Auditoría reciente</p>{adminAudit.slice(0, 20).map((entry) => <p key={entry.id} className="rounded bg-white px-2 py-1 text-xs">{new Date(entry.created_at).toLocaleString()} · {entry.actor_callsign} · {entry.action}{entry.target_callsign ? ` · ${entry.target_callsign}` : ''}</p>)}</div>}
        </div>}
      </div>}
      {!supabase ? (
        <div className="space-y-2 bg-amber-50 px-4 py-5 text-sm text-amber-950 sm:px-5">
          <p className="flex items-center gap-2 font-bold"><AlertTriangle className="h-4 w-4 shrink-0" /> Chat pendiente de conexión</p>
          <p>El servicio del chat todavía no está configurado. Revisá las variables públicas de Supabase en Vercel.</p>
        </div>
      ) : (
        <>
          <article className={`border-b-2 border-sky-500 px-4 py-4 shadow-sm ${darkChat ? "bg-slate-900 text-slate-100" : "bg-sky-50 text-slate-950"}`} aria-label="Mensaje de bienvenida fijado">
            <div className="flex items-start gap-3">
              <strong className="shrink-0 pt-0.5 font-mono text-sm font-extrabold uppercase text-red-600">LU1TSB</strong>
              <p className="text-sm font-semibold leading-relaxed">Bienvenidos al espacio de la comunidad LogBook eQSL EXPRESS.</p>
            </div>
          </article>
          <div ref={messagesContainerRef} className={`max-h-[min(48vh,420px)] min-h-[180px] space-y-1.5 overflow-y-auto scroll-smooth px-3 py-2 sm:px-4 ${darkChat ? "bg-black text-white" : "bg-white text-slate-950"}`} aria-live="polite">
            {visibleMessages.length === 0 && <p className="py-5 text-center text-sm text-slate-500">Todavía no hay mensajes en esta identidad. ¡Podés iniciar la conversación!</p>}
            {visibleMessages.map((message) => (
              <article key={message.id} className={`rounded-lg border px-2.5 py-1 hover:border-sky-200 ${darkChat ? "border-slate-700 bg-slate-900 text-slate-100" : "border-slate-100 bg-white text-slate-950"}`}>
                <div className="flex items-start gap-2.5">
                  <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('open-user-profile', { detail: { callsign: message.callsign } }))} className="mt-0.5 flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-slate-300 bg-slate-100 hover:ring-2 hover:ring-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400" aria-label={`Ver perfil de ${message.callsign}`} title={`Ver perfil de ${message.callsign}`}>
                    {profilePhotos[message.callsign.trim().toUpperCase()] ? <img src={profilePhotos[message.callsign.trim().toUpperCase()]} alt={`Foto de perfil de ${message.callsign}`} className="h-full w-full object-cover" /> : <span className="text-lg leading-none" role="img" aria-label={`Bandera de ${message.callsign}`}>{callsignCountryFlag(message.callsign)}</span>}
                  </button>
                  <div className="min-w-0 flex-1">
                {message.reply_to_callsign && <p className="mb-1 text-xs text-slate-500"><Reply className="mr-1 inline h-3 w-3" />Respuesta a {message.reply_to_callsign}</p>}
                <div className="break-words text-sm leading-[1.35]"><strong className={`font-mono font-extrabold uppercase ${["LU1TSB","LU1TSB/4RC978","RC978","4RC978"].includes(message.callsign.trim().toUpperCase()) ? "text-red-600" : darkChat ? "text-white" : "text-slate-950"}`}><button type="button" onClick={() => openPrivateMessage(message.callsign)} className="cursor-pointer underline decoration-dotted underline-offset-2 hover:text-sky-500" title={`Escribir mensaje privado a ${message.callsign}`}>{message.callsign}</button>:</strong><span className="ml-1" aria-label="Bandera del país" title="País estimado por prefijo de indicativo">{callsignCountryFlag(message.callsign)}</span>{isAdmin && message.callsign.trim().toUpperCase() !== 'LU1TSB' && <button type="button" onClick={() => setModeratorTargetSelected((current) => current === message.callsign.trim().toUpperCase() ? null : message.callsign.trim().toUpperCase())} className="ml-1 inline-flex rounded p-0.5 text-amber-600 hover:bg-amber-100" title="Opciones de administrador para este usuario" aria-label={`Opciones de administrador para ${message.callsign}`}><ShieldCheck className="h-3 w-3" /></button>} {parseDistanceShareImage(message.body) ? <DistanceShareMessage body={message.body} /> : <span className={darkChat ? "text-white" : "text-slate-800"}>{translatedBodies[appLanguage + ':' + message.id] || message.body}{translatedBodies[appLanguage + ':' + message.id] && translatedBodies[appLanguage + ':' + message.id] !== message.body && <span className="ml-1 align-super text-[9px] text-sky-500" title="Traducción automática según el idioma de tu aplicación">trad.</span>}</span>}
                {isAdmin && moderatorTargetSelected === message.callsign.trim().toUpperCase() && message.callsign.trim().toUpperCase() !== 'LU1TSB' && <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-950">
                  <span>Usuario: <strong>{message.callsign}</strong></span>
                  <button type="button" onClick={() => { openPrivateMessage(message.callsign); setModeratorTargetSelected(null); }} className="rounded-md bg-sky-700 px-3 py-1.5 font-bold text-white">Enviar mensaje privado</button>
                  <button type="button" disabled={moderationBusy} onClick={() => void applySanction(message.callsign, 'block')} className="rounded-md bg-rose-700 px-3 py-1.5 font-bold text-white disabled:opacity-50">{moderationBusy ? 'Procesando…' : 'Bloquear'}</button>
                  <button type="button" disabled={moderationBusy} onClick={() => void appointModerator(message.callsign)} className="rounded-md bg-amber-800 px-3 py-1.5 font-bold text-white disabled:opacity-50">{moderationBusy ? 'Procesando…' : 'Designar como moderador'}</button>
                  <button type="button" onClick={() => setModeratorTargetSelected(null)} className="rounded-md px-2 py-1.5 font-semibold underline">Cancelar</button>
                </div>}</div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <span className="text-[10px] text-slate-400">{new Date(message.created_at).toLocaleString()}</span>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => setReplyTo(message)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-900"><Reply className="h-3 w-3" /> Responder</button>
                    {isModerator && <button type="button" disabled={deletingId === message.id} onClick={() => void deleteMessage(message)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50" aria-label={`Eliminar mensaje de ${message.callsign}`}><Trash2 className="h-3 w-3" /> {deletingId === message.id ? 'Eliminando…' : 'Borrar'}</button>}
                    {isModerator && message.callsign.trim().toUpperCase() !== (localStorage.getItem('community_chat_sd') || callsign).trim().toUpperCase() && <div className="flex flex-wrap gap-1">
                      <button type="button" disabled={moderationBusy} onClick={() => void applySanction(message.callsign, 'silence', 5)} className="rounded-md px-2 py-1 text-[10px] font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50" title="Silenciar 5 minutos">Silenciar 5m</button>
                      <button type="button" disabled={moderationBusy} onClick={() => void applySanction(message.callsign, 'silence', 60)} className="rounded-md px-2 py-1 text-[10px] font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50" title="Silenciar 1 hora">1h</button>
                      <button type="button" disabled={moderationBusy} onClick={() => void applySanction(message.callsign, 'silence', 10080)} className="rounded-md px-2 py-1 text-[10px] font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50" title="Silenciar 7 días">7d</button>
                      <button type="button" disabled={moderationBusy || moderationTarget === message.callsign} onClick={() => void applySanction(message.callsign, 'block')} className="rounded-md px-2 py-1 text-[10px] font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50" title="Bloquear el envío de mensajes">Bloquear</button>
                    </div>}
                  </div>
                </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
          {replyTo && <div className="flex items-center justify-between border-t border-slate-200 bg-sky-50 px-4 py-2 text-xs text-slate-700"><span>Respondiendo a <strong>{replyTo.callsign}</strong></span><button type="button" onClick={() => setReplyTo(null)} className="font-semibold underline">Cancelar</button></div>}
          <div className={`border-t p-3 sm:p-4 ${darkChat ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-slate-50'}`}>
            {!callsign && (
              <p className={`mb-3 rounded-xl border p-3 text-xs ${darkChat ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-slate-200 bg-white text-slate-700'}`}>
                Tu señal distintiva se valida una sola vez al instalar e ingresar a LogBook eQSL EXPRESS. Si no aparece aquí, recargá la aplicación para sincronizar tu identidad.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendMessage(); } }} maxLength={500} placeholder="Escribí un mensaje…" className={`min-w-0 flex-1 rounded-xl border px-3 py-3 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 ${darkChat ? "border-slate-600 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-900"}`} />
              <button type="button" onClick={() => void sendMessage()} disabled={busy || !draft.trim() || callsign.trim().length < 3} className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-sky-700 px-3 py-2 text-sm font-bold text-white hover:bg-sky-600 disabled:cursor-not-allowed disabled:opacity-40"><Send className="h-4 w-4" /><span className="hidden sm:inline">Enviar</span></button>
            </div>
          </div>
        </>
      )}
      {error && <div role="alert" className="border-t border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
      {isAdmin && adminNotice && <div role="status" className="border-t border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{adminNotice}</div>}


      {(moderationDialog || accountBlockedNotice) && <div className="fixed inset-0 z-[10020] flex items-center justify-center bg-slate-950/80 p-4" role="alertdialog" aria-modal="true" aria-labelledby="chat-moderation-dialog-title"><section className="w-full max-w-md rounded-2xl border border-red-400 bg-slate-900 p-6 text-white shadow-2xl"><h2 id="chat-moderation-dialog-title" className="text-xl font-black text-red-300">{accountBlockedNotice ? 'Acceso bloqueado' : moderationDialog?.title}</h2><p className="mt-3 text-sm leading-relaxed text-slate-200">{accountBlockedNotice ? <>La SD/indicativo <strong>{blockedCallsign || callsign}</strong> está bloqueada y no puede ingresar a LogBook. Para regularizar la situación y solicitar la modificación de tu SD/indicativo, comunicate con la administración por correo.</> : moderationDialog?.body}</p><p className="mt-4 text-sm font-semibold">Correo de administración:</p><a className="block break-all text-sky-300 underline" href="mailto:lu1tsb.4rc978@gmail.com">lu1tsb.4rc978@gmail.com</a><p className="mt-4 text-sm font-semibold">Atentamente,<br/>La Administración de LogBook eQSL EXPRESS.</p>{accountBlockedNotice ? <a href="mailto:lu1tsb.4rc978@gmail.com?subject=Solicitud%20de%20modificacion%20de%20SD%20-%20LogBook" className="mt-5 block w-full rounded-xl bg-sky-600 px-4 py-3 text-center font-bold text-white">Contactar a la administración</a> : <button type="button" onClick={() => setModerationDialog(null)} className="mt-5 w-full rounded-xl bg-sky-600 px-4 py-3 font-bold text-white">Cerrar</button>}</section></div>}
      {supabase && <div className={`border-t px-4 py-3 sm:px-5 ${darkChat ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-slate-50'}`} aria-label="Indicativos en línea">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className={`text-xs font-bold ${darkChat ? 'text-slate-100' : 'text-slate-700'}`}>{activeRoom === 'ham' ? 'SD conectadas' : 'Indicativos conectados'}</h3>
          <span className={`text-[10px] ${darkChat ? 'text-slate-300' : 'text-slate-500'}`}>{visibleOnlineUsers.length}</span>
        </div>
        {visibleOnlineUsers.length > 0 ? <ul className="flex flex-wrap gap-2">
          {visibleOnlineUsers.map((user) => <li key={user.identityToken || user.callsign}><button type="button" onClick={() => openPrivateMessage(user.callsign)} aria-label={`Escribir mensaje privado a ${user.callsign}`} title={`Escribir mensaje privado a ${user.callsign}`} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-xs font-semibold transition hover:border-sky-400 hover:ring-2 hover:ring-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-400 ${darkChat ? 'border-slate-700 bg-slate-800 text-slate-100' : 'border-slate-200 bg-white text-slate-700'}`}><span aria-label="Bandera del país" title="País estimado por prefijo de indicativo">{callsignCountryFlag(user.callsign)}</span>{user.callsign}</button></li>)}
        </ul> : <p className={`text-xs ${darkChat ? 'text-slate-300' : 'text-slate-500'}`}>{activeRoom === 'ham' ? 'No hay SD conectadas en este momento.' : 'No hay indicativos conectados en este momento.'}</p>}
      </div>}
      <div className={`lb-panel-close-row border-t px-4 py-3 sm:px-5 ${darkChat ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-slate-50'}`}>
        <button type="button" onClick={() => setChatCollapsed(true)} className="lb-panel-close" aria-label="Cerrar chat comunitario">
          CERRAR
        </button>
      </div>
      </>}
    </section>
  );
};

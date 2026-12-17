import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { useAuth } from './auth'
import { Snd } from './sound'

export interface Contact {
  id: string
  full_name: string
  username: string
  role: 'coach' | 'player'
  status_text: string
}

export interface ChatMessage {
  id: string
  sender_id: string
  recipient_id: string
  body: string
  reply_to: string | null
  created_at: string
  read_at: string | null
  edited_at: string | null
  /** Deleted by the sender: the text is gone, "message deleted" shows in its place. */
  deleted_at: string | null
}

/** The sender may edit or delete a message this long after sending it (the server checks too). */
export const EDIT_WINDOW_MS = 30 * 60 * 1000

/** Someone who left (e.g. minimized the app) still shows as online this long. */
const ONLINE_GRACE_MS = 5 * 60 * 1000

export interface MyStatus {
  status_text: string
  invisible: boolean
}

/** A message that arrived while its chat wasn't open – shown as a pop-up. */
export interface Incoming {
  id: string
  from: string
  body: string
}

interface ChatState {
  contacts: Contact[]
  online: Set<string>
  messages: ChatMessage[]
  unread: number
  me: MyStatus
  saveMe: (s: MyStatus) => Promise<string | null>
  send: (to: string, body: string, replyTo: string | null) => Promise<string | null>
  edit: (id: string, body: string) => Promise<string | null>
  remove: (id: string) => Promise<string | null>
  /** Panel: closed, the lists, or a chat with someone (optionally scrolled to a day, YYYY-MM-DD). */
  panel: null | { with?: string; day?: string }
  openPanel: (withId?: string, day?: string) => void
  closePanel: () => void
  incoming: Incoming | null
  dismissIncoming: () => void
  nameOf: (id: string) => string
}

export const displayName = (c: { full_name: string; username: string } | undefined) =>
  c ? c.full_name || c.username : 'משתמש/ת'

const ChatContext = createContext<ChatState | null>(null)

/** Chat for players and coaches (also while an admin is "logged in as" one of them). Not for admins. */
export function ChatProvider({ children }: { children: ReactNode }) {
  const { profile, impersonator } = useAuth()
  const enabled = !!profile && profile.role !== 'admin'
  const myId = enabled ? profile!.id : null

  const [contacts, setContacts] = useState<Contact[]>([])
  const [online, setOnline] = useState<Set<string>>(new Set())
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [me, setMe] = useState<MyStatus>({ status_text: '', invisible: false })
  const [panel, setPanel] = useState<ChatState['panel']>(null)
  const [incoming, setIncoming] = useState<Incoming | null>(null)

  const presence = useRef<RealtimeChannel | null>(null)
  const invisibleRef = useRef(false)
  const panelRef = useRef(panel)
  useEffect(() => {
    panelRef.current = panel
  }, [panel])

  const loadContacts = useCallback(async () => {
    const { data } = await supabase!.rpc('chat_contacts')
    if (data) setContacts(data as Contact[])
  }, [])

  const messagesRef = useRef(messages)
  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  const markRead = useCallback(
    (other: string) => {
      const isUnread = (m: ChatMessage) => m.sender_id === other && m.recipient_id === myId && !m.read_at
      if (!messagesRef.current.some(isUnread)) return
      const now = new Date().toISOString()
      setMessages((ms) => ms.map((m) => (isUnread(m) ? { ...m, read_at: now } : m)))
      supabase!.rpc('chat_mark_read', { p_other: other }).then(() => {})
    },
    [myId],
  )

  // Initial load: contacts, my status line / visibility, my latest messages.
  useEffect(() => {
    if (!myId) return
    loadContacts()
    supabase!
      .from('chat_status')
      .select('status_text, invisible')
      .eq('user_id', myId)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return
        setMe(data as MyStatus)
        invisibleRef.current = data.invisible
        if (data.invisible) presence.current?.untrack()
      })
    supabase!
      .from('chat_messages')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(2000)
      .then(({ data }) => data && setMessages((data as ChatMessage[]).reverse()))
  }, [myId, loadContacts])

  // Who is online: everyone visible announces themselves on one presence channel.
  // A phone that minimizes the app drops off at once, so someone who left still shows as online
  // for ONLINE_GRACE_MS after they were last seen – unless they switched to invisible.
  useEffect(() => {
    if (!myId) return
    let present = new Set<string>()
    const leftAt = new Map<string, number>()
    const refresh = () => {
      const now = Date.now()
      for (const [id, t] of leftAt) if (now - t >= ONLINE_GRACE_MS) leftAt.delete(id)
      setOnline(new Set([...present, ...leftAt.keys()]))
    }
    const ch = supabase!.channel('chat-presence', { config: { presence: { key: myId } } })
    presence.current = ch
    ch.on('presence', { event: 'sync' }, () => {
      const next = new Set(Object.keys(ch.presenceState()).filter((id) => id !== myId))
      for (const id of present) if (!next.has(id)) leftAt.set(id, Date.now())
      for (const id of next) leftAt.delete(id)
      present = next
      refresh()
    })
      // Someone changed their status line or visibility.
      .on('broadcast', { event: 'status' }, ({ payload }) => {
        if (payload?.hidden) {
          leftAt.delete(payload.id)
          refresh()
        }
        loadContacts()
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && !invisibleRef.current) ch.track({ at: Date.now() })
      })
    const timer = setInterval(refresh, 30_000)
    return () => {
      clearInterval(timer)
      presence.current = null
      supabase!.removeChannel(ch)
    }
  }, [myId, loadContacts])

  // New messages and read receipts, live.
  useEffect(() => {
    if (!myId) return
    const upsert = (m: ChatMessage, isNew: boolean) => {
      setMessages((ms) => {
        const i = ms.findIndex((x) => x.id === m.id)
        if (i >= 0) return ms.map((x) => (x.id === m.id ? m : x))
        return [...ms, m]
      })
      // An edited / deleted message updates (or drops) its pop-up.
      if (!isNew)
        setIncoming((inc) => (inc?.id === m.id ? (m.deleted_at ? null : { ...inc, body: m.body }) : inc))
      if (!isNew || m.recipient_id !== myId) return
      const p = panelRef.current
      if (p?.with === m.sender_id && document.visibilityState === 'visible') return markRead(m.sender_id)
      setIncoming({ id: m.id, from: m.sender_id, body: m.body })
      Snd.soft()
    }
    const onChange = (payload: { eventType: string; new: unknown }) =>
      upsert(payload.new as ChatMessage, payload.eventType === 'INSERT')
    const ch = supabase!
      .channel('chat-messages-' + myId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages', filter: `recipient_id=eq.${myId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages', filter: `sender_id=eq.${myId}` }, onChange)
      .subscribe()
    return () => {
      supabase!.removeChannel(ch)
    }
  }, [myId, markRead])

  // An open chat: everything from that person is read (also when coming back to the tab).
  useEffect(() => {
    const other = panel?.with
    if (!other) return
    if (document.visibilityState === 'visible') markRead(other)
    setIncoming((inc) => (inc?.from === other ? null : inc))
  }, [panel, messages, markRead])

  useEffect(() => {
    const onVisible = () => {
      const other = panelRef.current?.with
      if (other && document.visibilityState === 'visible') markRead(other)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [markRead])

  // Tell the server whether I'm looking at the app, so a new message is pushed to my phone /
  // browser only when I'm not. Refreshed every minute while in front (the server copy runs out
  // after 90 s, e.g. when the app is closed). Not while an admin is "logged in as" me.
  useEffect(() => {
    if (!myId || impersonator) return
    let last: boolean | null = null
    const report = (force = false) => {
      const focused = document.visibilityState === 'visible' && document.hasFocus()
      if (focused === last && !(force && focused)) return
      last = focused
      supabase!.rpc('chat_set_focus', { p_focused: focused }).then(() => {})
    }
    const onChange = () => report()
    report()
    const timer = setInterval(() => report(true), 60_000)
    document.addEventListener('visibilitychange', onChange)
    window.addEventListener('focus', onChange)
    window.addEventListener('blur', onChange)
    window.addEventListener('pagehide', onChange)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onChange)
      window.removeEventListener('focus', onChange)
      window.removeEventListener('blur', onChange)
      window.removeEventListener('pagehide', onChange)
    }
  }, [myId, impersonator])

  const saveMe = async (s: MyStatus) => {
    const status_text = s.status_text.trim().slice(0, 140)
    const { error } = await supabase!
      .from('chat_status')
      .upsert({ user_id: myId, status_text, invisible: s.invisible, updated_at: new Date().toISOString() })
    if (error) return error.message
    setMe({ status_text, invisible: s.invisible })
    invisibleRef.current = s.invisible
    const ch = presence.current
    if (ch) {
      if (s.invisible) await ch.untrack()
      else await ch.track({ at: Date.now() })
      ch.send({ type: 'broadcast', event: 'status', payload: { id: myId, hidden: s.invisible } })
    }
    return null
  }

  const send = async (to: string, body: string, replyTo: string | null) => {
    const { data, error } = await supabase!
      .from('chat_messages')
      .insert({ recipient_id: to, body, reply_to: replyTo })
      .select()
      .single()
    if (error) return error.message
    const m = data as ChatMessage
    setMessages((ms) => (ms.some((x) => x.id === m.id) ? ms : [...ms, m]))
    // Phone / browser notification for the recipient, if they aren't looking at the app.
    supabase!.functions.invoke('send-push', { body: { chat_message_id: m.id } }).catch(() => {})
    return null
  }

  // Edit / delete go through server functions that check sender and the 30-minute window.
  const replace = async (call: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    const { data, error } = await call
    if (error) return error.message
    const m = data as ChatMessage
    setMessages((ms) => ms.map((x) => (x.id === m.id ? m : x)))
    return null
  }
  const edit = (id: string, body: string) => replace(supabase!.rpc('chat_edit_message', { p_id: id, p_body: body }))
  const remove = (id: string) => replace(supabase!.rpc('chat_delete_message', { p_id: id }))

  const nameOf = (id: string) => displayName(contacts.find((c) => c.id === id))
  const unread = messages.filter((m) => m.recipient_id === myId && !m.read_at).length

  if (!enabled) return <>{children}</>

  return (
    <ChatContext.Provider
      value={{
        contacts,
        online,
        messages,
        unread,
        me,
        saveMe,
        send,
        edit,
        remove,
        panel,
        openPanel: (w, day) => {
          setPanel({ with: w, day })
          if (!w) loadContacts()
        },
        closePanel: () => setPanel(null),
        incoming,
        dismissIncoming: () => setIncoming(null),
        nameOf,
      }}
    >
      {children}
    </ChatContext.Provider>
  )
}

/** null when the chat isn't available to this user. */
export const useChat = () => useContext(ChatContext)

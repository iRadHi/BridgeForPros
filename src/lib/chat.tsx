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
}

export interface MyStatus {
  status_text: string
  invisible: boolean
}

/** A message that arrived while its chat wasn't open – shown as a pop-up. */
export interface Incoming {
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

/** Chat for players and coaches. Not for admins, and not while an admin is "logged in as" someone. */
export function ChatProvider({ children }: { children: ReactNode }) {
  const { profile, impersonator } = useAuth()
  const enabled = !!profile && profile.role !== 'admin' && !impersonator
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
  useEffect(() => {
    if (!myId) return
    const ch = supabase!.channel('chat-presence', { config: { presence: { key: myId } } })
    presence.current = ch
    ch.on('presence', { event: 'sync' }, () => {
      setOnline(new Set(Object.keys(ch.presenceState()).filter((id) => id !== myId)))
    })
      // Someone changed their status line.
      .on('broadcast', { event: 'status' }, () => loadContacts())
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && !invisibleRef.current) ch.track({ at: Date.now() })
      })
    return () => {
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
      if (!isNew || m.recipient_id !== myId) return
      const p = panelRef.current
      if (p?.with === m.sender_id && document.visibilityState === 'visible') return markRead(m.sender_id)
      setIncoming({ from: m.sender_id, body: m.body })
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
      ch.send({ type: 'broadcast', event: 'status', payload: {} })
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
    return null
  }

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

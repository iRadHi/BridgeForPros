/** The match's group chat: every player in it (and their coach, between boards). */
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../lib/auth'
import { displayName, useChat } from '../../lib/chat'
import { call, type MatchPlayer } from '../../lib/matches'
import Icon from '../Icon'
import { Snd } from '../../lib/sound'
import { supabase } from '../../lib/supabase'

interface Msg {
  id: string
  sender_id: string
  body: string
  created_at: string
}

export function useMatchChat(match: string | undefined) {
  const { profile } = useAuth()
  const [messages, setMessages] = useState<Msg[]>([])
  const [loaded, setLoaded] = useState(false)
  const count = useRef<number | null>(null)
  useEffect(() => {
    if (!match) return
    let on = true
    count.current = null
    const load = async () => {
      const { data } = await supabase!.from('match_messages').select('id, sender_id, body, created_at').eq('match_id', match).order('created_at', { ascending: false }).limit(200)
      if (!on || !data) return
      const list = [...(data as Msg[])].reverse()
      if (count.current !== null && list.length > count.current && list.at(-1)!.sender_id !== profile?.id) Snd.soft()
      count.current = list.length
      setMessages(list)
      setLoaded(true)
    }
    load()
    const ch = supabase!
      .channel('match-chat-' + match)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'match_messages', filter: `match_id=eq.${match}` }, load)
      .subscribe()
    const timer = setInterval(load, 8000)
    return () => {
      on = false
      clearInterval(timer)
      supabase!.removeChannel(ch)
    }
  }, [match, profile?.id])
  const send = async (body: string) => {
    await call('send_match_message', { p_match: match, p_body: body })
    const mine = { id: 'new-' + Date.now(), sender_id: profile!.id, body, created_at: new Date().toISOString() }
    count.current = (count.current ?? 0) + 1
    setMessages((m) => [...m, mine])
  }
  return { messages, loaded, send }
}

const QUICK = ['יפה!', 'תודה', 'רגע', 'סליחה', 'בהצלחה']

export function MatchChat({ chat, players, onClose }: { chat: ReturnType<typeof useMatchChat>; players: Pick<MatchPlayer, 'id' | 'name'>[]; onClose?: () => void }) {
  const { profile } = useAuth()
  const contacts = useChat()?.contacts
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [chat.messages.length])
  const name = (id: string) => players.find((p) => p.id === id)?.name ?? displayName(contacts?.find((c) => c.id === id))
  const send = (body: string) => {
    if (!body.trim()) return
    setError(null)
    setText('')
    chat.send(body.trim()).catch((e) => {
      setError(e.message)
      setText(body)
    })
  }
  return (
    <aside className="mchat" dir="rtl">
      <header>
        <strong>צ'אט המאץ'</strong>
        {onClose && (
          <button type="button" className="icon-btn" aria-label="סגור" onClick={onClose}>
            <Icon name="close" />
          </button>
        )}
      </header>
      <div className="mchat-list" ref={list}>
        {!chat.messages.length && <p className="muted small center">כולם במאץ' רואים את מה שכותבים כאן.</p>}
        {chat.messages.map((m, i) => (
          <div key={m.id} className={m.sender_id === profile!.id ? 'mmsg me' : 'mmsg'}>
            {m.sender_id !== profile!.id && chat.messages[i - 1]?.sender_id !== m.sender_id && <b>{name(m.sender_id)}</b>}
            <span dir="auto">{m.body}</span>
            <time>{new Date(m.created_at).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}</time>
          </div>
        ))}
      </div>
      {error && <p className="error small">{error}</p>}
      <div className="mchat-quick">
        {QUICK.map((q) => (
          <button key={q} type="button" onClick={() => send(q)}>
            {q}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          send(text)
        }}
      >
        <input value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="הודעה לכולם…" aria-label="הודעה" />
        <button type="submit" disabled={!text.trim()}>
          שלח
        </button>
      </form>
    </aside>
  )
}

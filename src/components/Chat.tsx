import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { EDIT_WINDOW_MS, displayName, useChat, type ChatMessage, type Contact } from '../lib/chat'
import { parseRich, plainText, type RichNode } from '../lib/chatFormat'
import { useAuth } from '../lib/auth'
import EmojiPicker from './EmojiPicker'
import { enablePush, needsHomeScreen, pushEnabled, pushSupported } from '../lib/push'

const roleLabel = { admin: 'אדמין', coach: 'מאמן', player: 'שחקן' }
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('sv-SE') // YYYY-MM-DD, local time
const time = (iso: string) => new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })

function dayLabel(day: string) {
  const today = dayKey(new Date().toISOString())
  const y = new Date()
  y.setDate(y.getDate() - 1)
  if (day === today) return 'היום'
  if (day === dayKey(y.toISOString())) return 'אתמול'
  return new Date(day + 'T12:00').toLocaleDateString('he-IL', {
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
    year: '2-digit',
  })
}

const snippet = (body: string, n = 80) => {
  const t = plainText(body).replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n) + '…' : t
}

const DELETED = '🚫 הודעה נמחקה'
const preview = (m: ChatMessage, n = 80) => (m.deleted_at ? DELETED : snippet(m.body, n))

/** Suits in their colors (red hearts and diamonds). */
const suits = (s: string, key: string) =>
  s.split(/([♥♦♡♢]️?)/).map((part, i) =>
    /^[♥♦♡♢]/.test(part) ? (
      <span key={key + i} className="suit-r">
        {part}
      </span>
    ) : (
      part
    ),
  )

function richNodes(nodes: RichNode[], key = ''): ReactNode[] {
  return nodes.map((n, i) => {
    const k = key + '.' + i
    if (typeof n === 'string') return <span key={k}>{suits(n, k)}</span>
    if ('text' in n) return n.t === 'code' ? <code key={k}>{n.text}</code> : <pre key={k}>{n.text}</pre>
    if ('href' in n)
      return (
        <a key={k} href={n.href} target="_blank" rel="noopener noreferrer" dir="ltr">
          {n.href}
        </a>
      )
    const Tag = n.t === 'b' ? 'strong' : n.t === 'i' ? 'em' : 's'
    return <Tag key={k}>{richNodes(n.c, k)}</Tag>
  })
}

const Rich = ({ text }: { text: string }) => <>{richNodes(parseRich(text))}</>

function Avatar({ c, online }: { c?: { full_name: string; username: string }; online?: boolean }) {
  const name = displayName(c)
  return (
    <span className="chat-avatar" aria-hidden>
      {name.trim().charAt(0).toUpperCase()}
      {online !== undefined && <i className={online ? 'dot on' : 'dot'} />}
    </span>
  )
}

/** The chat icon in the top bar. Blinks while there are unread messages. */
export function ChatButton() {
  const chat = useChat()
  if (!chat) return null
  const n = chat.unread
  return (
    <button
      type="button"
      className={n ? 'chat-btn blink' : 'chat-btn'}
      aria-label={n ? `צ'אט – ${n} הודעות שלא נקראו` : "צ'אט"}
      onClick={() => (chat.panel ? chat.closePanel() : chat.openPanel())}
    >
      <span className="chat-btn-icon" aria-hidden>
        💬
      </span>
      <span className="chat-btn-label">צ'אט</span>
      {n > 0 && <span className="chat-badge">{n > 99 ? '99+' : n}</span>}
    </button>
  )
}

/** #/chat/<user id> (from a notification): open that chat over the home page. */
export function ChatLink() {
  const chat = useChat()
  const { id } = useParams()
  const open = chat?.openPanel
  useEffect(() => {
    if (open && id) open(id)
  }, [open, id])
  return <Navigate to="/" replace />
}

/** Pop-up when a message arrives and its chat isn't open. */
export function ChatToast() {
  const chat = useChat()
  if (!chat?.incoming) return null
  const { from, body } = chat.incoming
  if (chat.panel?.with === from) return null
  return (
    <div className="chat-toast" role="alert">
      <div className="chat-toast-text">
        <strong>💬 הודעה חדשה מאת {chat.nameOf(from)}</strong>
        <span>{snippet(body, 120)}</span>
      </div>
      <div className="row">
        <button type="button" className="gold small" onClick={() => chat.openPanel(from)}>
          פתח צ'אט
        </button>
        <button type="button" className="secondary small" onClick={chat.dismissIncoming}>
          אחר כך
        </button>
      </div>
    </div>
  )
}

export function ChatPanel() {
  const chat = useChat()
  const panel = chat?.panel
  const close = chat?.closePanel

  useEffect(() => {
    if (!panel || !close) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    // Keep the page behind from scrolling under the panel (phones).
    document.body.classList.add('chat-open')
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.classList.remove('chat-open')
    }
  }, [panel, close])

  if (!chat || !panel) return null
  return (
    <>
      <div className="chat-backdrop" onClick={chat.closePanel} />
      <aside className="chat-panel" role="dialog" aria-label="צ'אט">
        {panel.with ? <Thread key={panel.with} other={panel.with} day={panel.day} /> : <Lists />}
      </aside>
    </>
  )
}

// ---------------------------------------------------------------- lists

type Tab = 'people' | 'inbox' | 'settings'

function Lists() {
  const chat = useChat()!
  const { profile } = useAuth()
  const [tab, setTab] = useState<Tab>(chat.unread ? 'inbox' : 'people')
  const onlineCount = chat.contacts.filter((c) => chat.online.has(c.id)).length

  return (
    <>
      <div className="chat-head">
        <h3>💬 צ'אט</h3>
        <button type="button" className="icon-btn" aria-label="סגור" onClick={chat.closePanel}>
          ✕
        </button>
      </div>
      <button type="button" className="chat-me" onClick={() => setTab('settings')}>
        <Avatar c={profile!} online={!chat.me.invisible} />
        <span className="chat-me-text">
          <strong>{displayName(profile!)}</strong>
          <span className="muted small-text">{chat.me.status_text || 'הוסיפו שורת סטטוס…'}</span>
        </span>
        <span className={chat.me.invisible ? 'chat-vis off' : 'chat-vis'}>
          {chat.me.invisible ? '🙈 בלתי נראה' : '👁 נראה'}
        </span>
      </button>
      <div className="chat-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'people'} onClick={() => setTab('people')}>
          אנשים{' '}
          <span className="chat-online-count" title="מחוברים עכשיו">
            <i className="dot on" />
            {onlineCount}
          </span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'inbox'} onClick={() => setTab('inbox')}>
          הודעות {chat.unread > 0 && <span className="chat-badge inline">{chat.unread}</span>}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'settings'} onClick={() => setTab('settings')}>
          ⚙ סטטוס
        </button>
      </div>
      <div className="chat-scroll">
        {tab === 'people' && <People />}
        {tab === 'inbox' && <Inbox />}
        {tab === 'settings' && <Settings onDone={() => setTab('people')} />}
      </div>
    </>
  )
}

function People() {
  const chat = useChat()!
  const unreadFrom = (id: string) => chat.messages.filter((m) => m.sender_id === id && !m.read_at).length
  const sorted = [...chat.contacts].sort(
    (a, b) => Number(chat.online.has(b.id)) - Number(chat.online.has(a.id)),
  )
  if (!sorted.length) return <p className="muted chat-empty">אין עדיין משתמשים נוספים בצ'אט.</p>
  return (
    <ul className="chat-people">
      {sorted.map((c) => {
        const on = chat.online.has(c.id)
        const n = unreadFrom(c.id)
        return (
          <li key={c.id}>
            <button type="button" onClick={() => chat.openPanel(c.id)}>
              <Avatar c={c} online={on} />
              <span className="chat-person">
                <span className="chat-person-name">
                  {displayName(c)} <span className="muted small-text">· {roleLabel[c.role]}</span>
                </span>
                <span className="muted small-text">{c.status_text || (on ? 'מחובר/ת' : 'לא מחובר/ת')}</span>
              </span>
              {n > 0 && <span className="chat-badge inline">{n}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

interface Session {
  other: string
  day: string
  first: string
  last: string
  count: number
  unread: number
  lastBody: string
  bodies: string
}

/** All my chats as a table: one row per person per day. */
function Inbox() {
  const chat = useChat()!
  const { profile } = useAuth()
  const [q, setQ] = useState('')

  const sessions = useMemo(() => {
    const map = new Map<string, Session>()
    for (const m of chat.messages) {
      const other = m.sender_id === profile!.id ? m.recipient_id : m.sender_id
      const day = dayKey(m.created_at)
      const k = other + '|' + day
      const s = map.get(k) ?? { other, day, first: m.created_at, last: m.created_at, count: 0, unread: 0, lastBody: '', bodies: '' }
      s.count++
      s.last = m.created_at
      s.lastBody = m.deleted_at ? DELETED : m.body
      s.bodies += ' ' + m.body
      if (m.recipient_id === profile!.id && !m.read_at) s.unread++
      map.set(k, s)
    }
    return [...map.values()].sort((a, b) => b.last.localeCompare(a.last))
  }, [chat.messages, profile])

  const term = q.trim().toLowerCase()
  const rows = term
    ? sessions.filter((s) => (chat.nameOf(s.other) + s.bodies).toLowerCase().includes(term))
    : sessions

  if (!sessions.length) return <p className="muted chat-empty">אין עדיין הודעות. בחרו מישהו בלשונית "אנשים" כדי להתחיל.</p>

  return (
    <>
      <input className="chat-search" type="search" placeholder="חיפוש לפי שם או טקסט…" value={q} onChange={(e) => setQ(e.target.value)} />
      <table className="chat-table">
        <thead>
          <tr>
            <th>תאריך ושעה</th>
            <th>עם</th>
            <th>הודעה אחרונה</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.other + s.day} className={s.unread ? 'unread' : ''} onClick={() => chat.openPanel(s.other, s.day)}>
              <td className="chat-when">
                <span>{dayLabel(s.day)}</span>
                <span className="muted small-text" dir="ltr">
                  {time(s.first)}
                  {time(s.last) !== time(s.first) && `–${time(s.last)}`}
                </span>
              </td>
              <td className="chat-with">
                <span className={chat.online.has(s.other) ? 'dot on' : 'dot'} />
                {chat.nameOf(s.other)}
              </td>
              <td className="chat-last">
                <span>{snippet(s.lastBody, 60)}</span>
                <span className="muted small-text">
                  {s.count} הודעות{s.unread > 0 && <span className="chat-badge inline">{s.unread} חדשות</span>}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="muted chat-empty">לא נמצאו שיחות.</p>}
    </>
  )
}

const SUGGESTIONS = ['זמין/ה לשיחה 🙂', 'עסוק/ה, אחזור בהמשך', 'בטורניר 🏆', 'משחק/ת עכשיו ♠️', 'פותר/ת שיעורי בית 📚']

function Settings({ onDone }: { onDone: () => void }) {
  const chat = useChat()!
  const [status, setStatus] = useState(chat.me.status_text)
  const [invisible, setInvisible] = useState(chat.me.invisible)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const save = async () => {
    setBusy(true)
    const e = await chat.saveMe({ status_text: status, invisible })
    setBusy(false)
    if (e) setErr(e)
    else onDone()
  }

  return (
    <div className="chat-settings">
      <label>
        שורת סטטוס
        <input value={status} maxLength={140} placeholder="מה שלומכם? (יוצג ליד השם)" onChange={(e) => setStatus(e.target.value)} />
      </label>
      <div className="row chat-suggest">
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" className="secondary small" onClick={() => setStatus(s)}>
            {s}
          </button>
        ))}
      </div>
      <fieldset>
        <legend>מצב נראות</legend>
        <label className="chat-radio">
          <input type="radio" checked={!invisible} onChange={() => setInvisible(false)} />
          <span>
            <strong>👁 נראה</strong>
            <span className="muted small-text">כולם רואים כשאני מחובר/ת.</span>
          </span>
        </label>
        <label className="chat-radio">
          <input type="radio" checked={invisible} onChange={() => setInvisible(true)} />
          <span>
            <strong>🙈 בלתי נראה</strong>
            <span className="muted small-text">אופיע כלא מחובר/ת. עדיין אפשר לשלוח ולקבל הודעות.</span>
          </span>
        </label>
      </fieldset>
      <PushRow />
      {err && <p className="error">{err}</p>}
      <button type="button" className="gold" disabled={busy} onClick={save}>
        {busy ? 'שומר…' : 'שמירה'}
      </button>
    </div>
  )
}

/** Phone / browser notifications for new messages while the app isn't in front (this device). */
function PushRow() {
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    pushEnabled().then(setOn)
  }, [])

  const enable = async () => {
    setBusy(true)
    setErr(null)
    try {
      await enablePush()
      setOn(true)
    } catch (e) {
      setErr((e as Error).message)
    }
    setBusy(false)
  }

  let body: ReactNode
  if (on) body = <span className="muted small-text">🔔 פעילות במכשיר הזה. אפשר לכבות בעמוד הפרופיל.</span>
  else if (needsHomeScreen())
    body = (
      <span className="muted small-text">
        באייפון: הוסיפו את האתר למסך הבית (שיתוף ← "הוספה למסך הבית"), פתחו אותו משם והפעילו כאן.
      </span>
    )
  else if (!pushSupported() || Notification.permission === 'denied')
    body = <span className="muted small-text">הדפדפן חוסם התראות לאתר. אפשר לאשר אותן בהגדרות האתר בדפדפן.</span>
  else
    body = (
      <button type="button" className="secondary small" disabled={busy || on === null} onClick={enable}>
        {busy ? 'רגע…' : '🔔 הפעלת התראות'}
      </button>
    )

  return (
    <fieldset>
      <legend>התראות בטלפון ובדפדפן</legend>
      <p className="small-text chat-push-note">הודעה חדשה תקפוץ כהתראה כשהאפליקציה לא מול העיניים.</p>
      {body}
      {err && <p className="error small-text push-error">{err}</p>}
    </fieldset>
  )
}

// ---------------------------------------------------------------- one chat

const touch = () => window.matchMedia('(pointer: coarse)').matches

function Thread({ other, day }: { other: string; day?: string }) {
  const chat = useChat()!
  const { profile } = useAuth()
  const myId = profile!.id
  const contact: Contact | undefined = chat.contacts.find((c) => c.id === other)
  const on = chat.online.has(other)

  const msgs = useMemo(
    () =>
      chat.messages.filter(
        (m) => (m.sender_id === myId && m.recipient_id === other) || (m.sender_id === other && m.recipient_id === myId),
      ),
    [chat.messages, myId, other],
  )
  const byId = useMemo(() => new Map(msgs.map((m) => [m.id, m])), [msgs])

  const [text, setText] = useState('')
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState<ChatMessage | null>(null)
  const [confirmDel, setConfirmDel] = useState<string | null>(null)
  /** The tapped message is mine and still inside the edit window (checked when tapped). */
  const [editable, setEditable] = useState(false)
  const [emoji, setEmoji] = useState(false)
  const [fmt, setFmt] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [flash, setFlash] = useState<string | null>(null)

  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const atBottom = useRef(true)
  const first = useRef(true)

  // First open: jump to the chosen day, else to the latest message. Later: follow new messages
  // if the reader was at the bottom.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (first.current) {
      first.current = false
      const target = day && el.querySelector<HTMLElement>(`[data-day="${day}"]`)
      if (target) {
        el.scrollTop = target.offsetTop - el.offsetTop - 8
        return
      }
    } else if (!atBottom.current) return
    el.scrollTop = el.scrollHeight
  }, [msgs.length, day])

  const grow = () => {
    const t = input.current
    if (!t) return
    t.style.height = 'auto'
    t.style.height = Math.min(t.scrollHeight, 140) + 'px'
  }

  /** Put text at the cursor, or wrap the selection with a mark (bold etc.). */
  const insert = (before: string, after = '') => {
    const t = input.current
    const s = t?.selectionStart ?? text.length
    const e = t?.selectionEnd ?? text.length
    const next = text.slice(0, s) + before + text.slice(s, e) + after + text.slice(e)
    setText(next)
    requestAnimationFrame(() => {
      if (!t) return
      if (!touch() || after) t.focus()
      const pos = after && s === e ? s + before.length : e + before.length + after.length
      t.setSelectionRange(pos, pos)
      grow()
    })
  }

  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    setErr(null)
    const e = editing
      ? body === editing.body
        ? null
        : await chat.edit(editing.id, body)
      : await chat.send(other, body, replyTo?.id ?? null)
    setSending(false)
    if (e) return setErr((editing ? 'ההודעה לא נערכה: ' : 'ההודעה לא נשלחה: ') + e)
    setText('')
    setReplyTo(null)
    setEditing(null)
    setEmoji(false)
    atBottom.current = true
    requestAnimationFrame(grow)
  }

  const jumpTo = (id: string) => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-id="${id}"]`)
    if (!el) return
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setFlash(id)
    setTimeout(() => setFlash(null), 1400)
  }

  const quote = (m: ChatMessage) => {
    if (editing) cancelEdit()
    setReplyTo(m)
    setSelected(null)
    input.current?.focus()
  }

  const startEdit = (m: ChatMessage) => {
    setEditing(m)
    setReplyTo(null)
    setSelected(null)
    setText(m.body)
    requestAnimationFrame(() => {
      input.current?.focus()
      grow()
    })
  }

  const cancelEdit = () => {
    setEditing(null)
    setText('')
    requestAnimationFrame(grow)
  }

  const del = async (m: ChatMessage) => {
    setConfirmDel(null)
    setSelected(null)
    setErr(null)
    const e = await chat.remove(m.id)
    if (e) setErr('ההודעה לא נמחקה: ' + e)
    else if (editing?.id === m.id) cancelEdit()
  }

  return (
    <>
      <div className="chat-head">
        <button type="button" className="icon-btn" aria-label="חזרה לרשימה" onClick={() => chat.openPanel()}>
          →
        </button>
        <Avatar c={contact} online={on} />
        <div className="chat-head-text">
          <strong>{chat.nameOf(other)}</strong>
          <span className="small-text">
            <span className={on ? 'online' : 'muted'}>{on ? 'מחובר/ת' : 'לא מחובר/ת'}</span>
            {contact?.status_text && <span className="muted"> · {contact.status_text}</span>}
          </span>
        </div>
        <button type="button" className="icon-btn" aria-label="סגור" onClick={chat.closePanel}>
          ✕
        </button>
      </div>

      <div
        className="chat-msgs"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
        }}
      >
        {!msgs.length && (
          <p className="muted chat-empty">
            {on ? 'מחובר/ת עכשיו – ' : 'לא מחובר/ת כרגע – ההודעה תחכה בתיבת ההודעות. '}
            כתבו הודעה ראשונה 👋
          </p>
        )}
        {msgs.map((m, i) => {
          const mine = m.sender_id === myId
          const d = dayKey(m.created_at)
          const divider = i === 0 || d !== dayKey(msgs[i - 1].created_at)
          const q = m.reply_to ? byId.get(m.reply_to) : null
          return (
            <div key={m.id}>
              {divider && (
                <div className="chat-day" data-day={d}>
                  <span>{dayLabel(d)}</span>
                </div>
              )}
              <div className={'chat-msg ' + (mine ? 'mine' : 'theirs') + (flash === m.id ? ' flash' : '')} data-id={m.id}>
                {m.deleted_at ? (
                  <div className="chat-bubble deleted">
                    <div className="chat-body">{DELETED}</div>
                    <div className="chat-meta" dir="ltr">
                      {time(m.created_at)}
                    </div>
                  </div>
                ) : (
                  <>
                <div
                  className={'chat-bubble' + (editing?.id === m.id ? ' editing' : '')}
                  onClick={() => {
                    setSelected(selected === m.id ? null : m.id)
                    setConfirmDel(null)
                    setEditable(mine && Date.now() - new Date(m.created_at).getTime() < EDIT_WINDOW_MS)
                  }}
                >
                  {m.reply_to && (
                    <button
                      type="button"
                      className="chat-quote"
                      onClick={(e) => {
                        e.stopPropagation()
                        if (q) jumpTo(q.id)
                      }}
                    >
                      <strong>{q ? (q.sender_id === myId ? 'את/ה' : chat.nameOf(q.sender_id)) : ''}</strong>
                      <span>{q ? preview(q, 100) : DELETED}</span>
                    </button>
                  )}
                  <div className="chat-body">
                    <Rich text={m.body} />
                  </div>
                  <div className="chat-meta" dir="ltr">
                    {m.edited_at && <span className="chat-edited">נערכה ·</span>}
                    {time(m.created_at)}
                    {mine && (
                      <span className={m.read_at ? 'ticks read' : 'ticks'} title={m.read_at ? 'נקראה' : 'נשלחה'}>
                        {m.read_at ? '✓✓' : '✓'}
                      </span>
                    )}
                  </div>
                </div>
                <button type="button" className="chat-reply-btn" aria-label="ציטוט" title="ציטוט" onClick={() => quote(m)}>
                  ↩
                </button>
                {selected === m.id && confirmDel === m.id && (
                  <div className="chat-actions">
                    <span className="chat-confirm">למחוק את ההודעה?</span>
                    <button type="button" className="danger small" onClick={() => del(m)}>
                      🗑 מחיקה
                    </button>
                    <button type="button" className="secondary small" onClick={() => setConfirmDel(null)}>
                      ביטול
                    </button>
                  </div>
                )}
                {selected === m.id && confirmDel !== m.id && (
                  <div className="chat-actions">
                    <button type="button" className="secondary small" onClick={() => quote(m)}>
                      ↩ ציטוט
                    </button>
                    {editable && (
                      <>
                        <button type="button" className="secondary small" onClick={() => startEdit(m)}>
                          ✏️ עריכה
                        </button>
                        <button type="button" className="secondary small" onClick={() => setConfirmDel(m.id)}>
                          🗑 מחיקה
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="secondary small"
                      onClick={() => {
                        navigator.clipboard?.writeText(m.body)
                        setSelected(null)
                      }}
                    >
                      📋 העתק
                    </button>
                  </div>
                )}
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="chat-compose">
        {editing && (
          <div className="chat-reply-bar">
            <div>
              <strong>✏️ עריכת הודעה</strong>
              <span>{snippet(editing.body, 90)}</span>
            </div>
            <button type="button" className="icon-btn" aria-label="ביטול עריכה" onClick={cancelEdit}>
              ✕
            </button>
          </div>
        )}
        {replyTo && (
          <div className="chat-reply-bar">
            <div>
              <strong>↩ ציטוט {replyTo.sender_id === myId ? 'של עצמך' : chat.nameOf(replyTo.sender_id)}</strong>
              <span>{preview(replyTo, 90)}</span>
            </div>
            <button type="button" className="icon-btn" aria-label="ביטול ציטוט" onClick={() => setReplyTo(null)}>
              ✕
            </button>
          </div>
        )}
        {fmt && (
          <div className="chat-fmt">
            <button type="button" onClick={() => insert('*', '*')} title="מודגש: *טקסט*">
              <strong>B</strong>
            </button>
            <button type="button" onClick={() => insert('_', '_')} title="נטוי: _טקסט_">
              <em>I</em>
            </button>
            <button type="button" onClick={() => insert('~', '~')} title="קו חוצה: ~טקסט~">
              <s>S</s>
            </button>
            <button type="button" onClick={() => insert('```', '```')} title="רוחב קבוע: ```טקסט```">
              <code>{'</>'}</code>
            </button>
            <span className="muted small-text">*מודגש* _נטוי_ ~קו~ ```קוד```</span>
          </div>
        )}
        {emoji && <EmojiPicker onPick={(e) => insert(e)} />}
        {err && <p className="error small-text">{err}</p>}
        <div className="chat-input-row">
          <button
            type="button"
            className={emoji ? 'chat-tool on' : 'chat-tool'}
            aria-label="אמוג'י"
            onClick={() => setEmoji(!emoji)}
          >
            😊
          </button>
          <button type="button" className={fmt ? 'chat-tool on' : 'chat-tool'} aria-label="עיצוב טקסט" onClick={() => setFmt(!fmt)}>
            Aa
          </button>
          <textarea
            ref={input}
            rows={1}
            value={text}
            placeholder="כתבו הודעה…"
            maxLength={4000}
            onChange={(e) => {
              setText(e.target.value)
              grow()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !touch()) {
                e.preventDefault()
                send()
              }
            }}
          />
          <button
            type="button"
            className={editing ? 'chat-send save' : 'chat-send'}
            aria-label={editing ? 'שמירת העריכה' : 'שליחה'}
            disabled={!text.trim() || sending}
            onClick={send}
          >
            {editing ? '✓' : '➤'}
          </button>
        </div>
      </div>
    </>
  )
}

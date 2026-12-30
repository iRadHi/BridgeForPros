/** Set up a match: how to play, who sits where, how many boards, how to score. */
import { useMemo, useState } from 'react'
import { useAuth } from '../../lib/auth'
import { SEATS, seatName, type Seat } from '../../lib/board'
import { displayName, useChat } from '../../lib/chat'
import { call, notifyMatch, type Mode, type Scoring } from '../../lib/matches'
import { Snd } from '../../lib/sound'
import Icon from '../Icon'
import Modal from '../Modal'

const MODES: { id: Mode; title: string; text: string }[] = [
  { id: 'solo', title: 'לבד מול בוטים', text: 'אתם ושלושה בוטים, מתי שנוח.' },
  { id: 'online', title: 'אונליין יחד', text: 'שולחן אחד, כולם מחוברים עכשיו.' },
  { id: 'turns', title: 'בתורות', text: 'שולחן משותף. מקבלים התראה כשמגיע התור.' },
]
type Place = `${1 | 2}${Seat}`

export default function NewMatch({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const { profile } = useAuth()
  const contacts = useChat()?.contacts ?? []
  const player = profile!.role === 'player'
  const me = { id: profile!.id, name: 'אני' }
  const [mode, setMode] = useState<Mode>('solo')
  const [seats, setSeats] = useState<Partial<Record<Place, string>>>({ '1S': me.id })
  const [two, setTwo] = useState(false)
  const [group, setGroup] = useState<string[]>([])
  const [play, setPlay] = useState(true)
  const [picking, setPicking] = useState<Place | null>(null)
  const [find, setFind] = useState('')
  const [boards, setBoards] = useState(4)
  const [scoring, setScoring] = useState<Scoring>('imp')
  const [bidding, setBidding] = useState<'full' | 'contract'>('full')
  const [title, setTitle] = useState('')
  const [deadline, setDeadline] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const people = useMemo(() => [me, ...contacts.map((c) => ({ id: c.id, name: displayName(c) }))], [contacts, me.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const nameOf = (id?: string) => people.find((p) => p.id === id)?.name
  /** Names come up only for a search. */
  const search = find.trim().toLowerCase()
  const shown = search ? people.filter((p) => p.id !== me.id && !(mode === 'solo' && group.includes(p.id)) && p.name.toLowerCase().includes(search)) : []
  const none = search && !shown.length && <span className="muted small">לא נמצא שם כזה</span>
  const tables = two ? ([1, 2] as const) : ([1] as const)
  const seated = (Object.entries(seats) as [Place, string][]).filter(([k, v]) => v && tables.some((t) => k[0] === String(t)))

  const place = (id: string | null) => {
    const next = Object.fromEntries(Object.entries(seats).filter(([k, v]) => v !== id && k !== picking))
    if (id) next[picking!] = id
    setSeats(next)
    setPicking(null)
    setFind('')
    Snd.card()
  }
  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      const players =
        mode === 'solo'
          ? [...(play || player ? [me.id] : []), ...group].map((user) => ({ user }))
          : seated.map(([k, user]) => ({ user, table: Number(k[0]), seat: k[1] }))
      const id = await call<string>('create_match', {
        p_title: title.trim() || `מאץ' ${new Date().toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' })}`,
        p_mode: mode,
        p_scoring: scoring,
        p_bidding: bidding,
        p_boards: boards,
        p_deadline: mode !== 'online' && deadline ? deadline : null,
        p_players: players,
      })
      if (players.some((p) => p.user !== me.id)) notifyMatch({ match_id: id })
      Snd.correct()
      onDone(id)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title="מאץ' חדש" onClose={onClose}>
      <div className="mnew">
        <div className="mnew-modes" role="radiogroup" aria-label="איך משחקים">
          {MODES.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={mode === m.id ? 'on' : ''} onClick={() => setMode(m.id)}>
              <Icon name={m.id} />
              <strong>{m.title}</strong>
              <small>{m.text}</small>
            </button>
          ))}
        </div>

        {mode === 'solo' ? (
          <fieldset>
            <legend>להזמין לאותם בורדים? (לא חובה)</legend>
            <p className="muted small">כל מוזמן ישחק את אותם בורדים לבד, ויהיה ביניכם דירוג.</p>
            <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="חיפוש שם" aria-label="חיפוש שם" />
            <div className="mnew-people">
              {!player && (
                <button type="button" className={play ? 'on' : ''} aria-pressed={play} onClick={() => setPlay(!play)}>
                  אני
                </button>
              )}
              {group.map((id) => (
                <button key={id} type="button" className="on" title="הסרה" aria-label={`הסרת ${nameOf(id)}`} onClick={() => setGroup(group.filter((g) => g !== id))}>
                  {nameOf(id)} ✕
                </button>
              ))}
              {shown.map((p) => (
                <button key={p.id} type="button" onClick={() => (setGroup([...group, p.id]), setFind(''))}>
                  {p.name}
                </button>
              ))}
              {none}
            </div>
          </fieldset>
        ) : (
          <fieldset>
            <legend>מי יושב איפה? לחצו על כיסא. כיסא ריק = בוט</legend>
            <div className="mnew-tables">
              {tables.map((t) => (
                <div key={t} className="mcompass" dir="ltr">
                  <span className="mcompass-felt">{two ? `שולחן ${t}` : 'שולחן'}</span>
                  {SEATS.map((s) => {
                    const id = seats[`${t}${s}`]
                    return (
                      <button key={s} type="button" className={`c-${s}${id ? ' taken' : ''}${picking === `${t}${s}` ? ' picking' : ''}`} onClick={() => setPicking(picking === `${t}${s}` ? null : `${t}${s}`)}>
                        <b>{id ? nameOf(id) : 'בוט'}</b>
                        <small>{seatName[s]}</small>
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
            {picking && (
              <div className="mnew-pick">
                <strong>
                  מי ב{seatName[picking[1] as Seat]}
                  {two && `, שולחן ${picking[0]}`}?
                </strong>
                <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="חיפוש שם" aria-label="חיפוש שם" />
                <div className="mnew-people">
                  <button type="button" onClick={() => place(null)}>
                    בוט
                  </button>
                  <button type="button" onClick={() => place(me.id)}>
                    אני
                  </button>
                  {shown.map((p) => (
                    <button key={p.id} type="button" onClick={() => place(p.id)}>
                      {p.name}
                    </button>
                  ))}
                  {none}
                </div>
              </div>
            )}
            <label className="inline">
              <input type="checkbox" checked={two} onChange={(e) => setTwo(e.target.checked)} /> שני שולחנות (עד 8 שחקנים, אותם בורדים)
            </label>
          </fieldset>
        )}

        <div className="mnew-grid">
          <div className="mlabel">
            מספר בורדים
            <span className="mstepper" dir="ltr">
              <button type="button" aria-label="פחות" disabled={boards <= 1} onClick={() => setBoards(boards - 1)}>
                −
              </button>
              <b>{boards}</b>
              <button type="button" aria-label="עוד" disabled={boards >= 32} onClick={() => setBoards(boards + 1)}>
                +
              </button>
            </span>
          </div>
          <label>
            ניקוד
            <select value={scoring} onChange={(e) => setScoring(e.target.value as Scoring)}>
              <option value="imp">IMP מול ה-FIELD</option>
              <option value="mp">אחוזים מול ה-FIELD</option>
            </select>
          </label>
          <label>
            מתחילים מ
            <select value={bidding} onChange={(e) => setBidding(e.target.value as 'full' | 'contract')}>
              <option value="full">ההכרזה (ברידג' מלא)</option>
              <option value="contract">חוזה מוכן</option>
            </select>
          </label>
          {mode !== 'online' && (
            <label>
              מועד אחרון (לא חובה)
              <input type="date" value={deadline} min={new Date().toLocaleDateString('sv-SE')} onChange={(e) => setDeadline(e.target.value)} />
            </label>
          )}
          <label className="wide">
            שם (לא חובה)
            <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="למשל: אימון יום שלישי" />
          </label>
        </div>
        <p className="muted small">הבורדים נבחרים באקראי, בלי בורדים שכבר קיבלתם. כל תוצאה מושווית ל-FIELD ומצטרפת אליו.</p>
        {error && <p className="error">{error}</p>}
        <button type="button" className="gold big" disabled={busy || (mode !== 'solo' && !seated.length)} onClick={create}>
          {busy ? 'מערבב קלפים…' : 'צור מאץ׳'}
        </button>
      </div>
    </Modal>
  )
}

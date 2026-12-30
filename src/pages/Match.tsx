import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { seatName } from '../lib/board'
import { call, modeName, notifyMatch, type MatchState } from '../lib/matches'
import Icon from '../components/Icon'
import { BoardsTable, matchScores } from '../components/match/BoardsTable'
import { CountUp } from '../components/match/Charts'
import { MatchChat, useMatchChat } from '../components/match/MatchChat'
import { Snd } from '../lib/sound'
import '../matches.css'

export default function MatchPage() {
  const { id } = useParams()
  const { profile } = useAuth()
  const nav = useNavigate()
  const [m, setM] = useState<MatchState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const chat = useMatchChat(id)
  const load = useCallback(() => call<MatchState>('match_state', { p_match: id }).then(setM), [id])
  useEffect(() => {
    load().catch((e) => setError(e.message))
    const timer = setInterval(() => load().catch(() => {}), 6000)
    return () => clearInterval(timer)
  }, [load])
  if (!m) return error ? <p className="error card">{error}</p> : <p className="center">טוען…</p>

  const run = (fn: string, args: object = {}) =>
    call(fn, { p_match: id, ...args })
      .then(load)
      .catch((e) => setError(e.message))
  const me = m.players.find((p) => p.id === profile!.id)
  const playing = m.players.filter((p) => p.status !== 'declined')
  const solo = m.mode === 'solo'
  const imp = m.scoring === 'imp'
  const boards = Array.from({ length: m.n_boards }, (_, i) => i + 1)

  const scores = matchScores(m, profile!.id)
  const ranking = [...scores].sort((a, b) => Number(!!b.played) - Number(!!a.played) || b.total - a.total)
  const mineAt = (n: number) => m.tables.find((t) => t.n === n && t.mine)
  const next = me?.status === 'accepted' && m.started_at ? boards.find((n) => mineAt(n)?.status !== 'done') : undefined
  const current = next ? mineAt(next) : undefined

  return (
    <section className="mpage">
      <div className="mhead">
        <div className="mhead-text">
          <Link to="/matches" className="back">
            <Icon name="back" size={16} />
            כל המאצ'ים
          </Link>
          <h2>{m.title}</h2>
          <p>
            {modeName[m.mode]} · {m.n_boards} בורדים · {imp ? 'IMP' : 'אחוזים'} מול ה-FIELD{m.bidding === 'contract' && ' · חוזה מוכן'}
            {m.deadline && ` · עד ${m.deadline.split('-').reverse().join('/')}`}
          </p>
          {me?.status !== 'invited' && !next && !m.started_at && (
            <p>ממתינים לאישור של {playing.filter((p) => p.status === 'invited').map((p) => p.name).join(', ')}</p>
          )}
        </div>
        {m.mine && !m.started_at && playing.some((p) => p.status === 'accepted') && (
          <button type="button" className="secondary" onClick={() => run('start_match')}>
            התחילו בלי לחכות (בוטים במקומם)
          </button>
        )}
        {me?.status === 'invited' ? (
          <>
            <button type="button" className="secondary" onClick={() => run('answer_match', { p_ok: false })}>
              לא הפעם
            </button>
            <button type="button" className="gold big" onClick={() => (Snd.correct(), run('answer_match', { p_ok: true }))}>
              הצטרפות
            </button>
          </>
        ) : next ? (
          <button type="button" className="gold big" onClick={() => nav(`/matches/${id}/play/${next}`)}>
            {current ? `המשיכו את בורד ${next}` : `שחקו את בורד ${next}`}
            {current?.turn && current.turn === current.mine && !solo ? ' – תורכם' : ''}
          </button>
        ) : null}
      </div>
      {error && <p className="error card">{error}</p>}

      <div className="panel">
        <h3>דירוג</h3>
        {ranking.map((r, i) => (
          <div key={r.key} className={`line mline mrank${i === 0 && r.played && ranking.length > 1 ? ' first' : ''}`}>
            {ranking.length > 1 && <span className="mrank-place">{r.played ? i + 1 : '–'}</span>}
            <span className="mline-main">
              <strong>{r.name}</strong>
              <small>
                {'versus' in r && r.versus ? `${r.versus} · ` : ''}
                {r.played}/{m.n_boards} בורדים
              </small>
            </span>
            <span className="mrank-score">{r.played ? <CountUp to={r.total} digits={imp ? 1 : 0} sign={imp} suffix={imp ? ' IMP' : '%'} /> : '–'}</span>
          </div>
        ))}
      </div>

      <div className="panel">
        <h3>בורד אחר בורד</h3>
        <BoardsTable m={m} myId={profile!.id} />
        <p className="muted small">"שוחק" = התוצאה תיפתח אחרי שתשחקו את הבורד. לחיצה על תוצאה פותחת הרצה חוזרת.</p>
      </div>

      <div className="mtwo">
        <div className="panel">
          <h3>שחקנים</h3>
          <ul className="mplayers">
            {m.players.map((p) => (
              <li key={p.id}>
                <span>
                  {p.name}
                  {p.seat && <small> · {seatName[p.seat]}{playing.some((q) => q.table === 2) && `, שולחן ${p.table}`}</small>}
                </span>
                <em className={p.status}>{p.status === 'accepted' ? 'אישר/ה' : p.status === 'invited' ? 'הוזמן/ה' : 'לא משתתף/ת'}</em>
              </li>
            ))}
          </ul>
          <p className="muted small">
            יצר/ה: {m.creator}
            {m.mine && playing.some((p) => p.status === 'invited') && (
              <button type="button" className="link" onClick={() => notifyMatch({ match_id: m.id })}>
                שלחו תזכורת
              </button>
            )}
          </p>
          {m.mine && !m.tables.some((t) => t.status === 'done') && (
            <button
              type="button"
              className="link danger"
              onClick={() => {
                if (confirm(`למחוק את המאץ' "${m.title}"?`)) call('delete_match', { p_match: id }).then(() => nav('/matches')).catch((e) => setError(e.message)) // prettier-ignore
              }}
            >
              מחקו את המאץ'
            </button>
          )}
        </div>
        <div className="panel nopad">
          <MatchChat chat={chat} players={m.players} />
        </div>
      </div>
    </section>
  )
}

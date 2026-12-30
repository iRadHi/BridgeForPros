/** The dashboard's matches: the planned ones (invited to, playing in or set up), and the latest results. */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fmtDate, todayStr } from '../lib/api'
import { useAuth } from '../lib/auth'
import { call, modeName, type MatchRow, type StatRow } from '../lib/matches'
import Icon from './Icon'
import { signed } from './match/Charts'
import '../matches.css'

export function isPlanned(m: MatchRow, today: string) {
  if (m.deadline && m.deadline < today) return false
  if (m.access === 'player') return m.my_status !== 'declined' && m.done < m.n_boards
  return m.mine && !!m.deadline
}

export default function DashMatches() {
  const me = useAuth().profile!.id
  const [rows, setRows] = useState<MatchRow[]>([])
  const [lastPlayed, setLastPlayed] = useState<Record<string, string>>({})
  useEffect(() => {
    // The dashboard works without them.
    Promise.all([call<MatchRow[]>('my_matches'), call<StatRow[]>('match_stats', { p_user: me })])
      .then(([matches, boards]) => {
        // Boards come oldest first, so the last one of each match stays.
        setLastPlayed(Object.fromEntries(boards.map((b) => [b.match, b.at])))
        setRows(matches)
      })
      .catch(() => {})
  }, [me])
  const today = todayStr()
  const planned = rows
    .filter((m) => isPlanned(m, today))
    .sort((a, b) => (a.deadline ?? '9').localeCompare(b.deadline ?? '9'))
  const played = rows
    .filter((m) => lastPlayed[m.id] && !isPlanned(m, today))
    .sort((a, b) => Date.parse(lastPlayed[b.id]) - Date.parse(lastPlayed[a.id]))
  return (
    <>
      {planned.length > 0 && <Planned rows={planned} />}
      {played.length > 0 && (
        <div className="panel">
          <h3>תוצאות מאצ'ים אחרונים</h3>
          {played.slice(0, 5).map((m) => (
            <Link key={m.id} to={`/matches/${m.id}`} className="line mline">
              <Icon name={m.mode} />
              <span className="mline-main">
                <strong>{m.title}</strong>
                <small>
                  {fmtDate(lastPlayed[m.id])} · {m.done < m.n_boards ? `${m.done} מתוך ${m.n_boards}` : m.n_boards} בורדים
                </small>
              </span>
              <Result m={m} />
            </Link>
          ))}
          {played.length > 5 && (
            <Link to="/matches" className="line">
              כל המאצ'ים
            </Link>
          )}
        </div>
      )}
    </>
  )
}

function Result({ m }: { m: MatchRow }) {
  const imp = m.scoring === 'imp'
  const value = imp ? m.imps : m.mp
  if (value === null) return null
  const diff = imp ? value : value - 50
  return (
    <b className={`mchip ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}`} dir="ltr">
      {imp ? signed(value) + ' IMP' : Math.round(value) + '%'}
    </b>
  )
}

function Planned({ rows }: { rows: MatchRow[] }) {
  return (
    <div className="panel">
      <h3>מאצ'ים מתוכננים</h3>
      {rows.slice(0, 5).map((m) => (
        <Link key={m.id} to={`/matches/${m.id}`} className="line mline">
          <Icon name={m.mode} />
          <span className="mline-main">
            <strong>{m.title}</strong>
            <small>
              {modeName[m.mode]} · {m.mine ? 'יצרת' : `יצר/ה ${m.creator}`} · {m.n_boards} בורדים
            </small>
          </span>
          <span className="muted small">{m.deadline ? `עד ${fmtDate(m.deadline)}` : 'ללא תאריך'}</span>
          {m.my_status === 'invited' ? (
            <b className="mchip gold">הזמנה</b>
          ) : (
            m.my_turn && m.mode !== 'solo' && <b className="mchip gold">תורך</b>
          )}
        </Link>
      ))}
      {rows.length > 5 && (
        <Link to="/matches" className="line">
          כל המאצ'ים ({rows.length})
        </Link>
      )}
    </div>
  )
}

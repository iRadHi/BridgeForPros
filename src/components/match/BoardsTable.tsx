/** A match board by board: one column per person (alone) or per table. On the match page, and in a window over the table. */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Seat } from '../../lib/board'
import { call, forSeat, sameSide, type MatchState, type MatchTableRow } from '../../lib/matches'
import Icon from '../Icon'
import { signed } from './Charts'
import { Contract } from './Table'

/** Bridge shorthand: = made, +1 over, −1 down. */
export const made = (diff: number) => (diff === 0 ? '=' : diff > 0 ? '+' + diff : '−' + -diff)

const boardsOf = (m: MatchState) => Array.from({ length: m.n_boards }, (_, i) => i + 1)
const valueOf = (m: MatchState, t: MatchTableRow, seat: Seat) => (m.scoring === 'imp' ? forSeat(seat, t.imps!) : forSeat(seat, t.mp!, true))

/** Every column with its boards played (those I may see) and their total. */
export function matchScores(m: MatchState, myId: string) {
  const me = m.players.find((p) => p.id === myId)
  const playing = m.players.filter((p) => p.status !== 'declined')
  // Columns: one per person (alone), or one per table (its North-South side).
  const cols = m.mode === 'solo'
    ? playing.map((p) => ({ key: p.id, name: p.name, seat: 'S' as Seat, find: (n: number) => m.tables.find((t) => t.n === n && t.owner === p.id) }))
    : [...new Set(playing.map((p) => p.table))].map((k) => {
        const mine = me?.status === 'accepted' && me.table === k ? me.seat! : 'S'
        const at = (s: Seat) => playing.find((p) => p.table === k && p.seat === s)?.name ?? 'בוט'
        const side = sameSide(mine, 'S') ? (['N', 'S'] as const) : (['E', 'W'] as const)
        const other = sameSide(mine, 'S') ? (['E', 'W'] as const) : (['N', 'S'] as const)
        return { key: 'table' + k, name: `${at(side[0])} + ${at(side[1])}`, versus: `מול ${at(other[0])} + ${at(other[1])}`, seat: mine, find: (n: number) => m.tables.find((t) => t.n === n && t.table === k) }
      })
  return cols.map((c) => {
    const seen = boardsOf(m).map((n) => c.find(n)).filter((t): t is MatchTableRow => t?.imps !== undefined)
    const sum = seen.reduce((n, t) => n + valueOf(m, t, c.seat), 0)
    return { ...c, played: seen.length, total: m.scoring === 'imp' ? sum : seen.length ? sum / seen.length : 0 }
  })
}

export function BoardsTable({ m, myId, total }: { m: MatchState; myId: string; total?: boolean }) {
  const cols = matchScores(m, myId)
  const imp = m.scoring === 'imp'
  const show = (v: number) => (imp ? signed(v) : Math.round(v) + '%')
  const tone = (v: number) => (v > (imp ? 0 : 50) ? 'up' : v < (imp ? 0 : 50) ? 'down' : '')
  return (
    <div className="mscroll">
      <table className="data mboards">
        <thead>
          <tr>
            <th>בורד</th>
            {cols.map((c) => (
              <th key={c.key}>{c.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {boardsOf(m).map((n) => (
            <tr key={n}>
              <th>{n}</th>
              {cols.map((c) => {
                const t = c.find(n)
                if (!t) return <td key={c.key} className="muted">–</td> // prettier-ignore
                if (t.imps === undefined)
                  return (
                    <td key={c.key} className="muted">
                      {t.status === 'done' ? 'שוחק' : m.access === 'watch' ? <Link to={`/matches/table/${t.id}`}>צפו עכשיו</Link> : 'משחקים…'}
                    </td>
                  )
                const v = valueOf(m, t, c.seat)
                return (
                  <td key={c.key}>
                    <Link to={`/matches/table/${t.id}`} className="mcell" title="הרצה חוזרת">
                      <Contract c={t.contract} by={t.declarer} />
                      {t.contract && t.tricks != null && <b dir="ltr">{made(t.tricks - Number(t.contract[0]) - 6)}</b>}
                      <span className={`mchip ${tone(v)}`} dir="ltr">
                        {show(v)}
                      </span>
                    </Link>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
        {total && (
          <tfoot>
            <tr>
              <th>{imp ? 'סה״כ' : 'ממוצע'}</th>
              {cols.map((c) => (
                <td key={c.key}>{c.played ? <span className={`mchip ${tone(c.total)}`} dir="ltr">{show(c.total)}</span> : '–'}</td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

/** All the boards of the match, in a window over the table. */
export function BoardsWindow({ match, myId, onClose }: { match: string; myId: string; onClose: () => void }) {
  const [m, setM] = useState<MatchState | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    call<MatchState>('match_state', { p_match: match })
      .then(setM)
      .catch((e) => setError(e.message))
  }, [match])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="mover" onClick={onClose}>
      <div className="mresult mresults" dir="rtl" role="dialog" aria-label="כל התוצאות" onClick={(e) => (e.target as Element).closest('a') || e.stopPropagation()}>
        <header>
          <h3>כל התוצאות</h3>
          <button type="button" className="icon-btn" aria-label="סגור" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        {error ? <p className="error">{error}</p> : !m ? <p className="muted">טוען…</p> : <BoardsTable m={m} myId={myId} total />}
        <p className="muted small">"שוחק" = התוצאה תיפתח אחרי שתשחקו את הבורד. לחיצה על תוצאה פותחת הרצה חוזרת.</p>
      </div>
    </div>
  )
}

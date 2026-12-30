import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { displayName, useChat } from '../lib/chat'
import { call, modeName, type Leader, type MatchRow, type StatRow } from '../lib/matches'
import { supabase } from '../lib/supabase'
import { CountUp, DivergingBars, Ring, TrendChart, signed } from '../components/match/Charts'
import { Contract } from '../components/match/Table'
import Icon from '../components/Icon'
import NewMatch from '../components/match/NewMatch'
import '../matches.css'

const finished = (m: MatchRow) => m.access === 'player' && m.done >= m.n_boards
const needsMe = (m: MatchRow) => m.my_status === 'invited' || (m.my_status === 'accepted' && !!m.started_at && !finished(m) && (m.my_turn || m.mode === 'solo' || !m.done))

/** How many matches wait for me – on the menu item. */
export function MatchBadge() {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!supabase) return
    const load = () => call<MatchRow[]>('my_matches').then((l) => setN(l.filter((m) => m.my_status === 'invited' || (m.my_turn && m.mode !== 'solo')).length)).catch(() => {}) // prettier-ignore
    load()
    const timer = setInterval(load, 60_000)
    return () => clearInterval(timer)
  }, [])
  return n ? <span className="mbadge">{n}</span> : null
}

export default function Matches() {
  const { profile } = useAuth()
  const nav = useNavigate()
  const [list, setList] = useState<MatchRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [tab, setTab] = useState<'play' | 'stats' | 'top'>('play')
  const load = useCallback(() => call<MatchRow[]>('my_matches').then(setList), [])
  useEffect(() => {
    load().catch((e) => setError(e.message))
    const timer = setInterval(() => load().catch(() => {}), 15_000)
    return () => clearInterval(timer)
  }, [load])

  const groups = useMemo(() => {
    const l = list ?? []
    const mine = l.filter((m) => m.access === 'player')
    return [
      { title: 'מחכים לכם', rows: mine.filter(needsMe) },
      { title: 'בהמתנה לאחרים', rows: mine.filter((m) => !needsMe(m) && !finished(m)) },
      { title: 'הסתיימו', rows: mine.filter(finished) },
      { title: 'לצפייה', rows: l.filter((m) => m.access === 'watch') },
    ].filter((g) => g.rows.length)
  }, [list])

  return (
    <section className="mpage">
      <div className="mhead">
        <div className="mhead-text">
          <h2>מאצ'ים</h2>
          <p>בורדים אמיתיים מתחרויות, מול חברים, בוטים ותוצאות של שולחנות אמיתיים.</p>
        </div>
        <button type="button" className="gold big" onClick={() => setCreating(true)}>
          מאץ' חדש
        </button>
      </div>
      <div className="mtabs" role="tablist">
        {([['play', 'המאצ׳ים שלי'], ['stats', 'סטטיסטיקה'], ['top', 'טבלת המובילים']] as const).map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {t}
          </button>
        ))}
      </div>
      {error && <p className="error card">{error}</p>}

      {tab === 'play' &&
        (!list ? (
          !error && <p className="center">טוען…</p>
        ) : !groups.length ? (
          <p className="empty">עוד אין מאצ'ים. צרו מאץ' ראשון – אפשר גם לבד מול בוטים.</p>
        ) : (
          groups.map((g) => (
            <div key={g.title} className="panel">
              <h3>{g.title}</h3>
              {g.rows.map((m) => (
                <MatchLine key={m.id} m={m} />
              ))}
            </div>
          ))
        ))}
      {tab === 'stats' && <Stats me={profile!.id} staff={profile!.role !== 'player'} />}
      {tab === 'top' && <Leaders me={profile!.id} />}
      {creating && <NewMatch onClose={() => setCreating(false)} onDone={(id) => nav('/matches/' + id)} />}
    </section>
  )
}

function MatchLine({ m }: { m: MatchRow }) {
  const others = m.players.filter((p) => p.status !== 'declined')
  const value = m.scoring === 'imp' ? m.imps : m.mp
  const done = m.access === 'player' ? Math.min(m.done, m.n_boards) : null
  return (
    <Link to={'/matches/' + m.id} className="line mline">
      <Icon name={m.mode} />
      <span className="mline-main">
        <strong>{m.title}</strong>
        <small>
          {modeName[m.mode]} · {others.length === 1 && m.mode === 'solo' ? 'אימון' : others.map((p) => p.name).join(', ')}
        </small>
      </span>
      {done !== null && (
        <span className="mline-progress" title={`${done} מתוך ${m.n_boards} בורדים`}>
          <span className="bar">
            <span style={{ width: (done / m.n_boards) * 100 + '%' }} />
          </span>
          {done}/{m.n_boards}
        </span>
      )}
      <span className="mline-side">
        {m.my_status === 'invited' ? (
          <b className="mchip gold">הזמנה מ{m.creator}</b>
        ) : m.my_turn && m.mode !== 'solo' ? (
          <b className="mchip gold">תורכם</b>
        ) : value !== null && m.done > 0 ? (
          <b className={`mchip ${value > (m.scoring === 'imp' ? 0 : 50) ? 'up' : 'down'}`} dir="ltr">
            {m.scoring === 'imp' ? signed(value) + ' IMP' : Math.round(value) + '%'}
          </b>
        ) : null}
      </span>
    </Link>
  )
}

const avg = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0)

function Stats({ me, staff }: { me: string; staff: boolean }) {
  const contacts = useChat()?.contacts ?? []
  const [who, setWho] = useState(me)
  const [rows, setRows] = useState<StatRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setRows(null)
    setError(null)
    call<StatRow[]>('match_stats', { p_user: who }).then(setRows).catch((e) => setError(e.message))
  }, [who])
  const picker = staff && (
    <label className="mwho">
      שחקן/ית:{' '}
      <select value={who} onChange={(e) => setWho(e.target.value)}>
        <option value={me}>אני</option>
        {contacts.filter((c) => c.role === 'player').map((c) => (
          <option key={c.id} value={c.id}>
            {displayName(c)}
          </option>
        ))}
      </select>
    </label>
  )
  if (error) return <>{picker}<p className="error card">{error}</p></> // prettier-ignore
  if (!rows) return <p className="center">טוען…</p>
  if (!rows.length) return <>{picker}<p className="empty">הגרפים יופיעו כאן אחרי הבורד הראשון.</p></> // prettier-ignore

  const played = rows.filter((r) => r.contract)
  const group = (label: string, f: (r: StatRow) => boolean) => {
    const l = rows.filter(f)
    return { label, value: avg(l.map((r) => r.imps)), n: l.length }
  }
  const level = (r: StatRow) => {
    const l = Number(r.contract[0])
    return l >= 6 ? 'slam' : l >= (r.contract[1] === 'N' ? 3 : 'HS'.includes(r.contract[1]) ? 4 : 5) ? 'game' : 'part'
  }
  const roles = [group('כרוז/ה', (r) => r.role === 'declarer'), group('הגנה', (r) => r.role === 'defender'), group('דומם', (r) => r.role === 'dummy')].filter((r) => r.n)
  const kinds = [group('חוזה חלקי', (r) => !!r.contract && level(r) === 'part'), group('משחק מלא', (r) => !!r.contract && level(r) === 'game'), group('סלאם', (r) => !!r.contract && level(r) === 'slam')].filter((r) => r.n)
  const made = (r: StatRow) => r.tricks! >= Number(r.contract[0]) + 6
  const decl = played.filter((r) => r.role === 'declarer')
  const def = played.filter((r) => r.role === 'defender')
  const plus = rows.filter((r) => r.imps > 0).length
  const best = [...rows].sort((a, b) => b.imps - a.imps)
  const total = rows.reduce((n, r) => n + r.imps, 0)
  return (
    <div className="mstats">
      {picker}
      <div className="panel numbers wide">
        <div className="tile t-gold">
          <strong><CountUp to={rows.length} /></strong>
          <span>בורדים</span>
        </div>
        <div className="tile">
          <strong><CountUp to={avg(rows.map((r) => r.imps))} digits={2} sign /></strong>
          <span>IMP לבורד</span>
        </div>
        <div className="tile">
          <strong><CountUp to={avg(rows.map((r) => r.mp))} suffix="%" /></strong>
          <span>אחוזים מול ה-FIELD</span>
        </div>
        <div className="tile">
          <strong><CountUp to={total} sign digits={0} /></strong>
          <span>IMP בסך הכול</span>
        </div>
      </div>
      <div className="panel">
        <h3>המסע שלכם</h3>
        <p className="muted small">IMP מצטבר מול ה-FIELD, בורד אחר בורד</p>
        <TrendChart unit="IMP" points={rows.map((r) => ({ value: r.imps, label: `${r.title}, בורד ${r.n}` }))} />
      </div>
      <div className="mtwo">
        <div className="panel">
          <h3>איפה אתם מרוויחים</h3>
          <p className="muted small">IMP ממוצע לבורד לפי תפקיד</p>
          <DivergingBars rows={roles} unit="IMP" />
        </div>
        <div className="panel">
          <h3>לפי סוג החוזה</h3>
          <p className="muted small">IMP ממוצע לבורד</p>
          <DivergingBars rows={kinds} unit="IMP" />
        </div>
      </div>
      <div className="panel mrings">
        <Ring value={decl.filter(made).length} total={decl.length} label="חוזים שביצעתם" />
        <Ring value={def.filter((r) => !made(r)).length} total={def.length} label="חוזים שהכשלתם" />
        <Ring value={plus} total={rows.length} label="בורדים בפלוס" />
      </div>
      <div className="mtwo">
        {([['הבורדים הטובים', best.slice(0, 3)], ['כדאי לחזור אליהם', best.slice(3).reverse().slice(0, 3)]] as const).map(([t, l]) => l.length > 0 && (
          <div className="panel" key={t}>
            <h3>{t}</h3>
            {l.map((r) => (
              <Link key={r.table} to={'/matches/table/' + r.table} className="line mline">
                <Contract c={r.contract} by={r.declarer} />
                <span className="mline-main">
                  {r.title} · בורד {r.n}
                </span>
                <b className={`mchip ${r.imps > 0 ? 'up' : 'down'}`} dir="ltr">
                  {signed(r.imps)}
                </b>
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function Leaders({ me }: { me: string }) {
  const [rows, setRows] = useState<Leader[] | null>(null)
  const [by, setBy] = useState<'imps' | 'mp'>('imps')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    call<Leader[]>('match_leaders').then(setRows).catch((e) => setError(e.message))
  }, [])
  if (error) return <p className="error card">{error}</p>
  if (!rows) return <p className="center">טוען…</p>
  if (!rows.length) return <p className="empty">הטבלה נפתחת לשחקנים עם 4 בורדים לפחות.</p>
  const list = [...rows].sort((a, b) => b[by] - a[by])
  return (
    <div>
      <div className="mtabs">
        <button type="button" className={by === 'imps' ? 'on' : ''} onClick={() => setBy('imps')}>IMP לבורד</button>
        <button type="button" className={by === 'mp' ? 'on' : ''} onClick={() => setBy('mp')}>אחוזים</button>
      </div>
      <div className="panel" key={by}>
        {list.map((r, i) => (
          <div key={r.id} className={`line mline mrank${i === 0 ? ' first' : ''}${r.id === me ? ' me' : ''}`}>
            <span className="mrank-place">{i + 1}</span>
            <span className="mline-main">
              <strong>{r.name}</strong>
              <small>{r.boards} בורדים</small>
            </span>
            <span className="mrank-score">
              <CountUp to={r[by]} digits={by === 'imps' ? 2 : 0} sign={by === 'imps'} suffix={by === 'mp' ? '%' : ''} />
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

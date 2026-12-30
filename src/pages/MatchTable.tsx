import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { seatName, type Seat } from '../lib/board'
import { versusField } from '../lib/bidding'
import { call, controller, forSeat, isBotSeat, partnerOf, playOf, sameSide, useTable, type TableState } from '../lib/matches'
import { soundOn, setSoundOn, Snd } from '../lib/sound'
import Icon from '../components/Icon'
import { AuctionGrid, BiddingBox, BoardInfo, Contract, MatchTableView, contractText, useTableSounds, useWide } from '../components/match/Table'
import { MatchChat, useMatchChat } from '../components/match/MatchChat'
import { BoardsWindow, made } from '../components/match/BoardsTable'
import { CountUp, FieldChart } from '../components/match/Charts'
import '../matches.css'

/** Short enough for the phone's top bar, with the letters shown on the table. */
const vulShort = { none: 'אין פגיעות', ns: 'פגיעים N-S', ew: 'פגיעים E-W', all: 'כולם פגיעים' }

/** #/matches/:id/play/:n – my table for board n of the match. */
export function OpenTable() {
  const { id, n } = useParams()
  const nav = useNavigate()
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    call<string>('open_table', { p_match: id, p_n: Number(n) })
      .then((t) => nav(`/matches/table/${t}`, { replace: true }))
      .catch((e) => setError(e.message))
  }, [id, n, nav])
  return error ? (
    <section>
      <p className="error card">{error}</p>
      <button type="button" className="gold" onClick={() => nav('/matches/' + id)}>
        חזרה למאץ'
      </button>
    </section>
  ) : (
    <p className="center">מחלק קלפים…</p>
  )
}

export default function MatchTablePage() {
  const { id } = useParams()
  const nav = useNavigate()
  const { profile } = useAuth()
  const t = useTable(id ?? null)
  const { state: s } = t
  const chat = useMatchChat(s?.match)
  const [chatOpen, setChatOpen] = useState(false)
  const [seen, setSeen] = useState<number | null>(null)
  const [claiming, setClaiming] = useState(false)
  const [sound, setSound] = useState(soundOn())
  const [step, setStep] = useState<number | null>(null)
  /** Finished in front of us: show the result; opened later: go straight to the replay. */
  const [result, setResult] = useState(false)
  const [all, setAll] = useState(false)
  const [opening, setOpening] = useState(false)
  const was = useRef<string | null>(null)
  const wide = useWide()
  useTableSounds(s)

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])
  useEffect(() => {
    if (!s) return
    // The last trick stays in view before the result covers it.
    if (s.status === 'done' && was.current && was.current !== 'done') {
      const timer = setTimeout(() => setResult(true), s.claimed || !s.contract ? 500 : 1900)
      was.current = 'done'
      return () => clearTimeout(timer)
    }
    if (s.status === 'done' && was.current === null) setStep(0)
    was.current = s.status
  }, [s])
  const closeAll = useCallback(() => setAll(false), [])
  // Another board: start clean.
  useEffect(() => {
    was.current = null
    setResult(false)
    setStep(null)
    setClaiming(false)
    setAll(false)
    setOpening(false)
  }, [id])
  const unread = chatOpen ? 0 : Math.max(0, chat.messages.length - (seen ?? chat.messages.length))
  useEffect(() => {
    if (chatOpen || (seen === null && chat.loaded)) setSeen(chat.messages.length)
  }, [chatOpen, chat.loaded, chat.messages.length, seen])

  if (t.error && !s)
    return (
      <div className="mscreen">
        <p className="mmsgline error">{t.error}</p>
        <button type="button" className="gold" onClick={() => nav('/matches')}>
          חזרה למאצ'ים
        </button>
      </div>
    )
  if (!s) return <div className="mscreen"><p className="mloading">טוען את השולחן…</p></div> // prettier-ignore

  const replaying = step !== null && s.status === 'done'
  const view = replaying ? at(s, step) : s
  const who = controller(s)
  const myTurn = s.status !== 'done' && !!s.me && who === s.me && !s.claim && !s.undo
  const people = Object.values(s.players).filter((p) => !!p)
  const askedBy = (s.claim ?? s.undo)?.seat
  const iAnswer = !!s.me && !!askedBy && !sameSide(s.me, askedBy) && !(s.claim?.ok ?? []).includes(s.me)
  const personOpposite = !!s.me && (['N', 'E', 'S', 'W'] as Seat[]).some((q) => !sameSide(q, s.me!) && !isBotSeat(s, q))
  const canCover = s.mode === 'online' && s.status !== 'done' && !!s.me && ((!!who && who !== s.me && !isBotSeat(s, who)) || (!!askedBy && !iAnswer)) && s.idle >= 180
  const name = (q: Seat) => s.players[q]?.name ?? `הבוט ב${seatName[q]}`

  /** The result is approved: straight to the next board. */
  const next = () => {
    setOpening(true)
    call<string>('open_table', { p_match: s.match, p_n: s.n + 1 })
      .then((to) => nav('/matches/table/' + to))
      .catch((e) => {
        setOpening(false)
        setResult(false)
        t.setError(e.message)
      })
  }

  const box = myTurn && s.status === 'bidding' ? <BiddingBox s={s} onCall={(c, alert) => t.act('call', c, alert)} /> : null

  // Wide screens: the auction on the table and the bidding box under it, dimmed until my turn so nothing jumps.
  const middle =
    view.status === 'bidding' ? (
      <div className="mbidding">
        <AuctionGrid s={view} />
        {s.me && !replaying && (
          <div inert={!box}>
            <BiddingBox s={s} full onCall={(c, alert) => t.act('call', c, alert)} />
          </div>
        )}
      </div>
    ) : (
      <span />
    )

  return (
    <div className="mscreen" role="main">
      <header className="mtop" dir="rtl">
        <button type="button" className="mtop-back" onClick={() => nav('/matches/' + s.match)} aria-label="חזרה למאץ'" title="חזרה למאץ'">
          <Icon name="back" />
        </button>
        <div className="mtop-info">
          <strong>{s.title}</strong>
          <span>
            בורד {s.n}/{s.boards} · <bdi>{vulShort[s.vul]}</bdi> · {s.scoring === 'imp' ? 'IMP' : 'אחוזים'}
          </span>
        </div>
        <div className="mtop-actions">
          {s.status === 'play' && s.me && s.me !== partnerOf(s.declarer!) && !s.claim && !s.undo && (
            <button type="button" onClick={() => setClaiming(true)}>
              Claim
            </button>
          )}
          {s.status !== 'done' && s.calls.length + s.cards.length > 0 && personOpposite && !s.claim && !s.undo && (
            <button type="button" onClick={() => t.ask('table_undo')}>
              ביטול
            </button>
          )}
          <button type="button" className="ico" aria-label="כל התוצאות" title="כל התוצאות" onClick={() => setAll(true)}>
            <Icon name="chart" />
          </button>
          <button
            type="button"
            className="ico"
            aria-label={sound ? 'השתק' : 'הפעל צלילים'}
            onClick={() => {
              setSoundOn(!sound)
              setSound(!sound)
            }}
          >
            <Icon name={sound ? 'sound' : 'mute'} />
          </button>
          <button type="button" className={unread ? 'ico new' : 'ico'} aria-label="צ'אט המאץ'" onClick={() => setChatOpen(!chatOpen)}>
            <Icon name="chat" />
            {unread > 0 && <em>{unread}</em>}
          </button>
        </div>
      </header>

      <div className={chatOpen ? 'mstage with-chat' : 'mstage'}>
        <div className="mplay">
          {!wide && <BoardInfo s={view} wide={false} />}
          <MatchTableView key={s.id} s={view} still={replaying} present={t.present} center={wide ? middle : undefined} onCard={myTurn && s.status === 'play' ? (c) => t.act('card', c) : undefined}>
            {s.claim && s.status !== 'done' && (
              <Ask
                text={`Claim ${s.claim.seat === s.me ? 'שלכם' : 'של ' + name(s.claim.seat)}: ${s.claim.tricks} מתוך ${13 - Math.floor(s.cards.length / 4)} הלקיחות שנותרו`}
                answer={iAnswer ? (ok) => t.ask('table_answer', { p_ok: ok }) : undefined}
                cancel={s.claim.seat === s.me ? () => t.ask('table_answer', { p_ok: false }) : undefined}
              />
            )}
            {s.undo && (
              <Ask
                text={`${s.undo.seat === s.me ? 'ביקשתם' : name(s.undo.seat) + ' מבקש/ת'} לבטל את ${s.status === 'bidding' ? 'ההכרזה האחרונה' : 'הקלף האחרון'}`}
                answer={iAnswer ? (ok) => t.ask('table_answer', { p_ok: ok }) : undefined}
                cancel={s.undo.seat === s.me ? () => t.ask('table_answer', { p_ok: false }) : undefined}
              />
            )}
          </MatchTableView>

          <p className={myTurn ? 'mmsgline mine' : 'mmsgline'} dir="rtl" role="status">
            {t.error && <span className="error">{t.error}</span>}
            {s.status === 'done' ? (
              replaying ? null : 'הבורד הסתיים'
            ) : !s.me ? (
              `צפייה · תור: ${name(who!)}`
            ) : s.covered.includes(s.me) ? (
              <button type="button" className="gold" onClick={() => t.back()}>
                חזרתי – אני משחק/ת
              </button>
            ) : myTurn ? (
              s.status === 'bidding' ? 'תורכם להכריז' : s.turn === s.me ? 'תורכם לשחק' : 'שחקו קלף מהדומם'
            ) : s.status === 'play' && s.me === partnerOf(s.declarer!) ? (
              `אתם הדומם · ${name(s.declarer!)} משחק/ת`
            ) : who ? (
              `ממתינים ל${s.players[who] && !isBotSeat(s, who) ? '־' + s.players[who]!.name : 'בוט'}…`
            ) : null}
            {canCover && (
              <button type="button" className="link" onClick={() => t.cover()}>
                אין תגובה 3 דקות – הכניסו בוט
              </button>
            )}
          </p>

          {!wide && box}
          {replaying && <Replay s={s} step={step} setStep={setStep} onResult={() => setResult(true)} />}
        </div>
        {wide && <BoardInfo s={view} wide />}
        {chatOpen && <MatchChat chat={chat} players={people} onClose={() => setChatOpen(false)} />}
      </div>

      {claiming && <ClaimBox s={s} onClose={() => setClaiming(false)} onClaim={(n) => (setClaiming(false), t.ask('table_claim', { p_tricks: n }))} />}
      {result && s.status === 'done' && (
        <Result
          s={s}
          onReplay={() => {
            setResult(false)
            setStep(0)
          }}
          onNext={s.me && s.n < s.boards ? next : undefined}
          opening={opening}
          onAll={() => setAll(true)}
          onMatch={() => nav('/matches/' + s.match)}
        />
      )}
      {all && <BoardsWindow match={s.match} myId={profile!.id} onClose={closeAll} />}
    </div>
  )
}

/** The table after the first `k` calls and cards. */
function at(s: TableState, k: number): TableState {
  if (k < s.calls.length || !s.contract)
    return { ...s, status: 'bidding', calls: s.calls.slice(0, k), cards: [], turn: null }
  const cards = s.cards.slice(0, k - s.calls.length)
  const st = playOf({ ...s, cards })!
  return { ...s, status: 'play', cards, turn: st.done ? null : st.turn }
}

function Replay({ s, step, setStep, onResult }: { s: TableState; step: number; setStep: (n: number) => void; onResult: () => void }) {
  const total = s.calls.length + s.cards.length
  const [auto, setAuto] = useState(false)
  const go = (n: number) => {
    const to = Math.max(0, Math.min(total, n))
    if (to > step) to > s.calls.length ? Snd.card() : Snd.bid(s.calls[to - 1])
    setStep(to)
  }
  useEffect(() => {
    if (!auto) return
    if (step >= total) return setAuto(false)
    const timer = setTimeout(() => go(step + 1), step >= s.calls.length && (step - s.calls.length) % 4 === 0 ? 1100 : 650)
    return () => clearTimeout(timer)
  })
  return (
    <div className="mreplay" dir="ltr">
      <button type="button" aria-label="להתחלה" onClick={() => go(0)}><Icon name="start" /></button>
      <button type="button" aria-label="צעד אחורה" onClick={() => go(step - 1)}><Icon name="prev" /></button>
      <button type="button" className="gold" aria-label={auto ? 'עצור' : 'נגן'} onClick={() => (step >= total && setStep(0), setAuto(!auto))}>
        <Icon name={auto ? 'pause' : 'play'} />
      </button>
      <button type="button" aria-label="צעד קדימה" onClick={() => go(step + 1)}><Icon name="next" /></button>
      <input type="range" min={0} max={total} value={step} aria-label="מיקום במשחק" onChange={(e) => (setAuto(false), setStep(Number(e.target.value)))} />
      <button type="button" onClick={onResult}>תוצאה</button>
    </div>
  )
}

function Ask({ text, answer, cancel }: { text: string; answer?: (ok: boolean) => void; cancel?: () => void }) {
  return (
    <div className="mask" dir="rtl" role="alertdialog" aria-label={text}>
      <p>{text}</p>
      {answer ? (
        <div>
          <button type="button" className="gold" onClick={() => answer(true)}>
            מאשר/ת
          </button>
          <button type="button" className="secondary" onClick={() => answer(false)}>
            לא
          </button>
        </div>
      ) : (
        <small>ממתינים לאישור היריבים…</small>
      )}
      {cancel && (
        <button type="button" className="link" onClick={cancel}>
          בטל את הבקשה
        </button>
      )}
    </div>
  )
}

function ClaimBox({ s, onClose, onClaim }: { s: TableState; onClose: () => void; onClaim: (n: number) => void }) {
  const left = 13 - Math.floor(s.cards.length / 4)
  return (
    <div className="mover" onClick={onClose}>
      <div className="mask still" dir="rtl" role="dialog" aria-label="Claim" onClick={(e) => e.stopPropagation()}>
        <p>כמה מ-{left} הלקיחות שנותרו שלכם?</p>
        <div className="mclaim">
          {Array.from({ length: left + 1 }, (_, i) => left - i).map((n) => (
            <button key={n} type="button" onClick={() => onClaim(n)}>
              {n}
            </button>
          ))}
        </div>
        <button type="button" className="link" onClick={onClose}>
          ביטול
        </button>
      </div>
    </div>
  )
}

function Result({ s, onReplay, onNext, opening, onAll, onMatch }: { s: TableState; onReplay: () => void; onNext?: () => void; opening: boolean; onAll: () => void; onMatch: () => void }) {
  const me = s.me ?? 'S'
  const imp = s.scoring === 'imp'
  const value = imp ? forSeat(me, s.imps ?? 0) : forSeat(me, s.mp ?? 50, true)
  const good = imp ? value > 0.05 : value > 50
  useEffect(() => {
    if (good) Snd.win()
    else Snd.soft()
  }, [good])
  const flip = forSeat(me, 1)
  const field = useMemo(() => {
    const same = s.bidding === 'contract' ? (s.field ?? []).filter((r) => r[0] === s.contract && r[1] === s.declarer) : (s.field ?? [])
    const by = new Map<number, { score: number; times: number; text: string; top: number }>()
    for (const r of same) {
      const score = r[3] * flip || 0
      const e = by.get(score) ?? { score, times: 0, text: '', top: 0 }
      e.times += r[4]
      if (r[4] > e.top) Object.assign(e, { top: r[4], text: r[0] === 'P' ? 'Pass' : `${contractText(r[0], r[1] as Seat)} ${made(r[2] - Number(r[0][0]) - 6)}` })
      by.set(score, e)
    }
    return { rows: [...by.values()], tables: versusField(0, same).tables }
  }, [s, flip])
  const diff = s.contract && s.tricks !== null ? s.tricks - Number(s.contract[0]) - 6 : 0
  return (
    <div className="mover">
      <div className="mresult" dir="rtl" role="dialog" aria-label="תוצאת הבורד">
        <div className="mresult-head">
          <span>
            בורד {s.n} מתוך {s.boards}
          </span>
          <strong className={good ? 'up' : value === (imp ? 0 : 50) ? '' : 'down'}>
            <CountUp to={value} digits={imp ? 1 : 0} sign={imp} suffix={imp ? '' : '%'} />
          </strong>
          <small>{imp ? 'IMP מול ה-FIELD' : 'מול ה-FIELD'}</small>
        </div>
        <dl className="mresult-facts">
          <div>
            <dt>חוזה</dt>
            <dd>{s.contract ? <Contract c={s.contract} by={s.declarer} /> : 'כולם עברו'}</dd>
          </div>
          <div>
            <dt>תוצאה</dt>
            <dd>{!s.contract ? '–' : diff === 0 ? 'בוצע' : diff > 0 ? `בוצע +${diff}` : `נכשל ב-${-diff}`}</dd>
          </div>
          <div>
            <dt>הציון שלכם</dt>
            <dd dir="ltr">{(s.score ?? 0) * flip > 0 ? '+' : ''}{(s.score ?? 0) * flip}</dd>
          </div>
        </dl>
        <h4>
          {field.tables} השולחנות האחרים
          {!!s.field_ours && `, ${s.field_ours === 1 ? 'אחד מהם' : s.field_ours + ' מהם'} באפליקציה`}
        </h4>
        <FieldChart rows={field.rows} mine={(s.score ?? 0) * flip || 0} />
        {s.event && <p className="muted small">שוחק ב: <bdi>{s.event}</bdi>{s.played_on ? `, ${s.played_on.split('-').reverse().join('/')}` : ''}</p>}
        <div className="mresult-actions">
          {onNext ? (
            <button type="button" className="gold big" disabled={opening} onClick={onNext}>
              {opening ? 'מחלק קלפים…' : 'אישור, לבורד הבא'}
            </button>
          ) : (
            <button type="button" className="gold big" onClick={onMatch}>
              אישור, לסיכום המאץ'
            </button>
          )}
          <button type="button" className="secondary" onClick={onAll}>
            כל התוצאות
          </button>
          <button type="button" className="secondary" onClick={onReplay}>
            הרצה חוזרת
          </button>
          {onNext && (
            <button type="button" className="link" onClick={onMatch}>
              לסיכום המאץ'
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

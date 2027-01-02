/**
 * DoubleDummy: card puzzles with all four hands open. The person plays all four; solved = N-S reach the goal
 * and E-W defended as well as possible. Progress and notes are saved on the server.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { SUITS, seatName, type Seat } from '../lib/board'
import { cardTricks, ddRequest } from '../lib/dd'
import { NEW, loadProgress, saveProgress, type Progress, type ProgressMap } from '../lib/ddProgress'
import puzzleData from '../lib/ddPuzzles.json'
import { legalCards, replay, type Deal, type PlayState } from '../lib/play'
import { Snd } from '../lib/sound'
import Confetti from '../components/Confetti'
import Icon from '../components/Icon'
import { SeatPlate, TableView, TrickCards } from '../components/match/Table'

interface Puzzle {
  id: string
  level: number
  trump: string | null
  /** Tricks N-S must take. */
  goal: number
  hands: Record<Seat, string[]>
  line: string[]
  title: string
  hint: string
  /** {SA} = a card. */
  why: string
}
const PUZZLES = puzzleData as Puzzle[]
const LEVELS = ['התחלה', 'קל', 'בינוני', 'מתקדם', 'קשה', 'מומחה', 'קלאסיות מ-1885 ו-1906']
const CLASSIC = 7
const levelName = (l: number) => (l === CLASSIC ? 'קלאסיות' : `רמה ${l}`)
const inLevel = (l: number) => PUZZLES.filter((p) => p.level === l)
const numberOf = (p: Puzzle) => inLevel(p.level).indexOf(p) + 1
const size = (p: Puzzle) => p.hands.S.join('').length

const RATINGS = ['קל מדי', 'מתאים לרמה', 'קשה מדי', 'משעמם']
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

const CardName = ({ c }: { c: string }) => (
  <bdi dir="ltr" className={c[0] === 'H' || c[0] === 'D' ? 'suit-r' : 'suit-b'}>
    {SUITS['SHDC'.indexOf(c[0])]}
    {c[1] === 'T' ? '10' : c[1]}
  </bdi>
)
const Rich = ({ text }: { text: string }) => <>{text.split(/\{(\w\w)\}/).map((t, i) => (i % 2 ? <CardName key={i} c={t} /> : t))}</>

// ---- playing: the app's replay with East as "declarer", so South leads and declarerTricks are E-W's ----
const stateOf = (p: Puzzle, played: string[]) => replay({ hands: p.hands, random: [], fromSolution: [] } as Deal, p.trump ? `1${p.trump}` : '1N', 'E', played)
const tricksNS = (st: PlayState) => st.tricks.length - st.declarerTricks
/** The cards that are best for the side to move. */
async function bestCards(p: Puzzle, st: PlayState) {
  const legal = legalCards(st)
  if (legal.length === 1) return legal
  const tricks = await cardTricks(ddRequest(st, st.left, p.trump ? `1${p.trump}` : '1N'), legal)
  const top = Math.max(...Object.values(tricks))
  return legal.filter((c) => tricks[c] === top)
}
interface Mistake {
  at: number
  seat: Seat
  card: string
  right: string[]
}
async function firstMistake(p: Puzzle, played: string[]): Promise<Mistake | null> {
  const states = played.map((_, i) => stateOf(p, played.slice(0, i)))
  const best = await Promise.all(states.map((st) => bestCards(p, st)))
  const at = best.findIndex((b, i) => !b.includes(played[i]))
  return at < 0 ? null : { at, seat: states[at].turn, card: played[at], right: best[at] }
}

export default function DoubleDummy() {
  const { id } = useParams()
  const puzzle = PUZZLES.find((p) => p.id === id)
  const [progress, setProgress] = useState<ProgressMap | null>(null)
  const [failed, setFailed] = useState(false)
  const [unsaved, setUnsaved] = useState(false)
  useEffect(() => {
    loadProgress().then(setProgress, () => setFailed(true))
  }, [])

  if (failed) return <p className="error">ההתקדמות לא נטענה. בדקו את החיבור ורעננו את הדף.</p>
  if (!progress) return <div className="center">טוען…</div>
  const save = (pid: string, change: Partial<Progress>) => {
    setProgress((all) => ({ ...all, [pid]: { ...(all?.[pid] ?? NEW), ...change } }))
    saveProgress(pid, change).then(
      () => setUnsaved(false),
      () => setUnsaved(true),
    )
  }
  return puzzle ? <Play key={puzzle.id} p={puzzle} mine={progress[puzzle.id] ?? NEW} save={(c) => save(puzzle.id, c)} unsaved={unsaved} /> : <List progress={progress} />
}

function List({ progress }: { progress: ProgressMap }) {
  const [level, setLevel] = useState(() => Number(sessionStorage.getItem('dd-level')) || 1)
  const [copied, setCopied] = useState('')
  const navigate = useNavigate()
  const solved = PUZZLES.filter((p) => progress[p.id]?.seconds != null).length

  const copy = async () => {
    const lines = PUZZLES.filter((p) => progress[p.id]).map((p) => {
      const r = progress[p.id]
      return [
        `${levelName(p.level)}, חידה ${numberOf(p)} (${p.id})`,
        r.seconds !== null ? `נפתרה ב-${clock(r.seconds)}` : 'לא נפתרה',
        `ניסיונות: ${r.tries}`,
        r.helped && 'עם עזרה',
        r.rating !== null && RATINGS[r.rating],
        r.note && `הערה: ${r.note}`,
      ]
        .filter(Boolean)
        .join(', ')
    })
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      setCopied(`הועתקו הערות על ${lines.length} חידות`)
    } catch {
      setCopied('ההעתקה נכשלה')
    }
  }

  return (
    <section>
      <div className="row spread">
        <h2 dir="ltr">
          DoubleDummy <small className="beta">BETA</small>
        </h2>
        <span className="muted">
          נפתרו {solved} מתוך {PUZZLES.length}
        </span>
      </div>
      <p className="muted">
        כל ארבע הידיים גלויות, ואתם משחקים את כולן. N-S צריכים להגיע ליעד, ו-E-W מגינים הכי טוב שאפשר.
      </p>
      <div className="dd-levels">
        {LEVELS.map((_, i) => (
          <button
            key={i}
            type="button"
            className={level === i + 1 ? 'gold' : 'secondary'}
            aria-pressed={level === i + 1}
            onClick={() => {
              sessionStorage.setItem('dd-level', String(i + 1))
              setLevel(i + 1)
            }}
          >
            {levelName(i + 1)}
          </button>
        ))}
      </div>
      <h3>{level === CLASSIC ? LEVELS[6] : `${levelName(level)} · ${LEVELS[level - 1]}`}</h3>
      <div className="dd-grid">
        {inLevel(level).map((p, i) => {
          const time = progress[p.id]?.seconds ?? null
          return (
            <button key={p.id} type="button" className={time !== null ? 'solved' : ''} aria-label={`חידה ${i + 1}${time !== null ? ', נפתרה' : ''}`} onClick={() => navigate(`/dd/${p.id}`)}>
              {time !== null && <Icon name="check" size={16} />}
              <b>{i + 1}</b>
              <small>{time !== null ? clock(time) : `${size(p)} קלפים`}</small>
            </button>
          )
        })}
      </div>
      <p className="row">
        <button type="button" className="secondary" onClick={copy} disabled={!Object.keys(progress).length}>
          העתקת ההערות שלי
        </button>
        <span className="muted" role="status">
          {copied}
        </span>
      </p>
    </section>
  )
}

function Play({ p, mine, save, unsaved }: { p: Puzzle; mine: Progress; save: (change: Partial<Progress>) => void; unsaved: boolean }) {
  const navigate = useNavigate()
  const [played, setPlayed] = useState<string[]>([])
  /** The solution is on the table: no more playing. */
  const [solution, setSolution] = useState(false)
  const [hint, setHint] = useState(0)
  const [best, setBest] = useState<string[]>([])
  const [mistake, setMistake] = useState<Mistake | null | undefined>()
  const [error, setError] = useState(false)
  const [started, setStarted] = useState(() => Date.now())
  const helped = useRef(false)
  const verdict = useRef<HTMLElement>(null)

  const st = useMemo(() => stateOf(p, played), [p, played])
  const done = st.tricks.length === size(p)
  const turn = done ? null : st.turn
  const ns = tricksNS(st)
  const won = done && ns >= p.goal && mistake === null
  // The verdict, once the last card is played.
  useEffect(() => {
    if (!done || solution) return
    let live = true
    firstMistake(p, played)
      .then((m) => {
        if (!live) return
        setMistake(m)
        const seconds = Math.round((Date.now() - started) / 1000)
        const solved = !m && tricksNS(stateOf(p, played)) >= p.goal
        if (solved) Snd.solved()
        save({
          tries: mine.tries + 1,
          ...(helped.current && { helped: true }),
          ...(solved && mine.seconds === null && { seconds }),
        })
      })
      .catch(() => live && setError(true))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per finished play
  }, [done, solution, played, p])
  useEffect(() => {
    if (mistake !== undefined || solution) verdict.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [mistake, solution])

  // The solution plays itself.
  useEffect(() => {
    if (!solution || played.length >= p.line.length) return
    const t = setTimeout(() => {
      Snd.card()
      setPlayed(p.line.slice(0, played.length + 1))
    }, 1000)
    return () => clearTimeout(t)
  }, [solution, played, p])

  const goTo = (cards: string[]) => {
    setPlayed(cards)
    setSolution(false)
    setMistake(undefined)
    setHint(0)
    setBest([])
    setError(false)
  }
  const play = (c: string) => {
    Snd.card()
    setPlayed([...played, c])
    setHint(0)
    setBest([])
  }
  const help = () => {
    helped.current = true
    setHint(hint + 1)
    if (hint) bestCards(p, st).then(setBest, () => setError(true))
  }
  const showSolution = () => {
    helped.current = true
    save({ helped: true })
    goTo([])
    setSolution(true)
  }
  const restart = () => {
    setStarted(Date.now())
    helped.current = false
    goTo([])
  }
  const list = inLevel(p.level)
  const next = list[list.indexOf(p) + 1]
  const close = () => navigate('/dd')

  return (
    <div className="mscreen lesson" role="dialog" aria-modal="true">
      {won && <Confetti />}
      <header className="mtop" dir="rtl">
        <button type="button" className="mtop-back" title="חזרה" aria-label="חזרה" onClick={close}>
          <Icon name="back" />
        </button>
        <div className="mtop-info">
          <strong>
            {levelName(p.level)} · חידה {numberOf(p)}
          </strong>
          <span>
            {p.goal} לקיחות ל-N-S מתוך {size(p)}, {p.trump ? `שליט ${SUITS['SHDC'.indexOf(p.trump)]}` : 'ללא שליט'}
          </span>
        </div>
        <div className="mtop-actions">
          <button type="button" title="ביטול קלף" aria-label="ביטול קלף" disabled={!played.length || solution} onClick={() => goTo(played.slice(0, -1))}>
            <Icon name="undo" />
          </button>
          <button type="button" title="מההתחלה" aria-label="מההתחלה" disabled={!played.length} onClick={restart}>
            <Icon name="restart" />
          </button>
        </div>
      </header>
      <div className="mstage">
        <div className="mplay">
          <TableView
            me="S"
            hands={st.left}
            trump={p.trump}
            turn={turn}
            legal={turn && !solution ? new Set(legalCards(st)) : null}
            onCard={play}
            still
            plate={(s) => <SeatPlate seat={s} vul={null} turn={s === turn} name={seatName[s]} roles={[]} />}
            center={played.length ? <TrickCards st={st} me="S" still tagLead /> : <span className="lesson-none" dir="rtl">{seatName.S} מוביל</span>}
          />
          <p className="mmsgline" dir="ltr">
            N-S <b>{ns}</b> &nbsp;·&nbsp; E-W <b>{st.declarerTricks}</b>
          </p>
        </div>

        <aside className="minfo dd-info" dir="rtl">
          {error && <p className="error">הפותר לא נטען. נסו שוב.</p>}
          {!done && !solution && (
            <section>
              {hint > 0 && (
                <p>
                  <Rich text={p.hint} />
                </p>
              )}
              {best.length > 0 && (
                <p>
                  עכשיו נכון לשחק <Cards list={best} />
                </p>
              )}
              {hint < 2 && (
                <button type="button" className="secondary" onClick={help}>
                  {hint ? 'הצגת הקלף הנכון' : 'רמז'}
                </button>
              )}
            </section>
          )}
          {done && !solution && (
            <section ref={verdict}>
              {mistake === undefined ? (
                !error && <p>בודק…</p>
              ) : (
                <>
                  <h3 className={won ? 'dd-good' : 'dd-bad'}>
                    {won ? `נפתרה! ${p.title}` : ns < p.goal ? `${ns} לקיחות במקום ${p.goal}` : 'הגעתם ליעד, אבל לא מול ההגנה הטובה ביותר'}
                  </h3>
                  {mistake && (
                    <p>
                      בלקיחה {Math.floor(mistake.at / 4) + 1} שיחקתם מ{seatName[mistake.seat]} את <CardName c={mistake.card} />.{' '}
                      {mistake.seat === 'N' || mistake.seat === 'S' ? 'זה עלה ל-N-S בלקיחה.' : 'זה עזר ל-N-S: ההגנה יכלה לעשות טוב יותר.'} נכון היה <Cards list={mistake.right} />.
                    </p>
                  )}
                  {won && (
                    <p>
                      <Rich text={p.why} />
                    </p>
                  )}
                  <div className="row">
                    {mistake && (
                      <button type="button" className="gold" onClick={() => goTo(played.slice(0, mistake.at))}>
                        חזרה לנקודת הטעות
                      </button>
                    )}
                    {won && next && (
                      <button type="button" className="gold" onClick={() => navigate(`/dd/${next.id}`)}>
                        לחידה הבאה
                      </button>
                    )}
                    <button type="button" className="secondary" onClick={showSolution}>
                      הצגת הפתרון
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
          {solution && (
            <section ref={verdict}>
              <h3>הפתרון: {p.title}</h3>
              <p>
                <Rich text={p.why} />
              </p>
              <ol className="dd-line">
                {stateOf(p, p.line).tricks.map((t, i) => (
                  <li key={i} className={i === st.tricks.length - (st.current.length ? 0 : 1) ? 'now' : ''}>
                    {t.cards.map((c) => (
                      <CardName key={c.card} c={c.card} />
                    ))}
                    <b>{t.winner}</b>
                  </li>
                ))}
              </ol>
              <p className="muted">הקלפים לפי סדר המשחק, והאות היא היד שזכתה. זה קו אחד מול הגנה טובה, ולפעמים יש ל-E-W בחירות אחרות.</p>
              <button type="button" className="secondary" onClick={restart}>
                לשחק בעצמי
              </button>
            </section>
          )}
          <section>
            <h4>מה דעתך על החידה?</h4>
            <div className="dd-rate">
              {RATINGS.map((r, i) => (
                <button key={r} type="button" className={mine.rating === i ? 'gold small' : 'secondary small'} aria-pressed={mine.rating === i} onClick={() => save({ rating: i })}>
                  {r}
                </button>
              ))}
            </div>
            <Note value={mine.note ?? ''} onSave={(note) => save({ note: note || null })} />
            {unsaved && <p className="error">השמירה נכשלה. בדקו את החיבור ונסו שוב.</p>}
          </section>
        </aside>
      </div>
    </div>
  )
}

/** Saved a moment after the typing stops, and when leaving the puzzle. */
function Note({ value, onSave }: { value: string; onSave: (note: string) => void }) {
  const [text, setText] = useState(value)
  const pending = useRef<(() => void) | null>(null)
  const timer = useRef(0)
  const flush = () => {
    window.clearTimeout(timer.current)
    pending.current?.()
    pending.current = null
  }
  useEffect(() => flush, [])
  return (
    <textarea
      rows={2}
      maxLength={2000}
      aria-label="הערה"
      placeholder="הערה (לא חובה)"
      value={text}
      onChange={(e) => {
        const note = e.target.value
        setText(note)
        pending.current = () => onSave(note)
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(flush, 800)
      }}
      onBlur={flush}
    />
  )
}

const Cards = ({ list }: { list: string[] }) => (
  <>
    {list.map((c, i) => (
      <span key={c}>
        {i > 0 && ' או '}
        <CardName c={c} />
      </span>
    ))}
  </>
)

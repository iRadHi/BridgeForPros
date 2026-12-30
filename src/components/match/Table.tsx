/** The bridge table: name plates, hands, auction, trick, tricks won. Used by the matches (live, looking on, replays) and by the lessons' play screen. */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { SEATS, SUITS, seatName, showCall, showContract, type Seat, type Vul } from '../../lib/board'
import { cardUrl } from '../../lib/cardart'
import { bidRank, isLegalCall, lastBid } from '../../lib/bidding'
import { isBotSeat, partnerOf, playOf, sameSide, type TableState } from '../../lib/matches'
import { RANK_ORDER, legalCards, type PlayState, type PlayedCard } from '../../lib/play'
import { Snd } from '../../lib/sound'

type Pos = 'bottom' | 'left' | 'top' | 'right'
const POS: Pos[] = ['bottom', 'left', 'top', 'right']
/** Where a seat is drawn, with `me` at the bottom (clockwise: left, top, right). */
export const posOf = (seat: Seat, me: Seat): Pos => POS[(SEATS.indexOf(seat) - SEATS.indexOf(me) + 4) % 4]
const isRed = (suit: string) => suit === 'H' || suit === 'D'
const sym = (suit: string) => SUITS['SHDC'.indexOf(suit)]
const rank = (c: string) => (c[1] === 'T' ? '10' : c[1])

export const vulnerable = (vul: Vul | null, s: Seat) => vul === 'all' || vul === (s === 'N' || s === 'S' ? 'ns' : 'ew')

function useMedia(query: string) {
  const [match, setMatch] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const on = () => setMatch(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}
/** Room for a panel beside the table? */
export const useWide = () => useMedia('(min-width: 1000px)')

/** Spades, hearts, clubs, diamonds – colours alternate; trumps first. */
function order(cards: string[], trump: string | null) {
  const suits = [...'SHCD'].sort((a, b) => Number(b === trump) - Number(a === trump))
  return [...cards].sort((a, b) => suits.indexOf(a[0]) - suits.indexOf(b[0]) || RANK_ORDER(a) - RANK_ORDER(b))
}

export function Call({ c }: { c: string }) {
  if (c === 'P') return <span className="mc pass">Pass</span>
  if (c === 'X' || c === 'XX') return <span className={`mc ${c === 'X' ? 'dbl' : 'rdbl'}`}>{c}</span>
  return (
    <span className="mc bid">
      {c[0]}
      <i className={c[1] === 'N' ? 'nt' : isRed(c[1]) ? 'red' : 'black'}>{c[1] === 'N' ? 'NT' : sym(c[1])}</i>
    </span>
  )
}
export function Contract({ c, by }: { c: string | null | undefined; by?: Seat | null }) {
  if (c === null || c === undefined) return null
  if (!c) return <span className="mcontract">Pass</span>
  return (
    <span className="mcontract" dir="ltr">
      {c[0]}
      <i className={c[1] === 'N' ? 'nt' : isRed(c[1]) ? 'red' : 'black'}>{c[1] === 'N' ? 'NT' : sym(c[1])}</i>
      {c.slice(2) && <b className="x">{c.slice(2)}</b>}
      {by && <small>{by}</small>}
    </span>
  )
}

export function MCard(p: {
  c: string
  onClick?: () => void
  dim?: boolean
  /** Lessons: the solver's tricks for declarer if this card is played. */
  value?: number
  best?: boolean
  /** A card lying on its side in a column, rank and suit next to each other. */
  strip?: boolean
  /** Under the finger now. */
  held?: boolean
}) {
  const { c, onClick, value } = p
  const cls = ['mcard', p.dim && 'dim', onClick && 'can', p.best && 'best', p.strip && (isRed(c[0]) ? 'strip red' : 'strip'), p.held && 'held'].filter(Boolean).join(' ')
  const label = `${rank(c)}${sym(c[0])}`
  const body = (
    <>
      {p.strip ? (
        <span>
          {rank(c)}
          <i>{sym(c[0])}</i>
        </span>
      ) : (
        <img src={cardUrl(c)} alt={label} draggable={false} />
      )}
      {value !== undefined && <em>{value}</em>}
    </>
  )
  return onClick ? (
    <button type="button" className={cls} onClick={onClick}>
      {body}
    </button>
  ) : (
    <span className={cls}>{body}</span>
  )
}

/** A card face down, in a hand or in a side column. */
const Back = ({ strip }: { strip?: boolean }) => (
  <span className={strip ? 'mcard strip back' : 'mcard'}>
    <img src={cardUrl('back')} alt="" />
  </span>
)

/** The auction so far, West–North–East–South as printed in books. */
export function AuctionGrid({ s }: { s: Pick<TableState, 'dealer' | 'calls' | 'alerts' | 'status'> & { vul: Vul | null } }) {
  const [open, setOpen] = useState<number | null>(null)
  const cols: Seat[] = ['W', 'N', 'E', 'S']
  const calls = s.calls
  const lead = cols.indexOf(s.dealer)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [calls.length])
  return (
    <div className="mauction" dir="ltr">
      <div className="mauction-head">
        {cols.map((q) => (
          <span key={q} className={vulnerable(s.vul, q) ? 'vul' : ''}>
            {q}
          </span>
        ))}
      </div>
      <div className="mauction-body">
        {Array.from({ length: lead }, (_, i) => (
          <span key={'e' + i} />
        ))}
        {calls.map((c, i) => (
          <button
            key={i}
            type="button"
            className={`cell${s.alerts[i] ? ' alerted' : ''}`}
            title={s.alerts[i]}
            onClick={() => setOpen(open === i || !s.alerts[i] ? null : i)}
          >
            <Call c={c} />
            {s.alerts[i] && <em>A</em>}
          </button>
        ))}
        {s.status === 'bidding' && <span className="cell waiting">?</span>}
      </div>
      <div ref={end} />
      {open !== null && s.alerts[open] && (
        <p className="alert-text" dir="auto">
          <b>Alert</b> {showCall(calls[open])}: {s.alerts[open]}
        </p>
      )}
    </div>
  )
}

/** Whose place it is: compass letter (red = vulnerable), name and role. */
export function SeatPlate(p: { seat: Seat; vul: Vul | null; turn: boolean; name: string; roles: string[]; children?: ReactNode }) {
  const vul = vulnerable(p.vul, p.seat)
  const role = p.roles.filter(Boolean).join(' · ')
  return (
    <div className={`mplate${p.turn ? ' turn' : ''}`} dir="rtl">
      <b className={vul ? 'vul' : ''} title={`${seatName[p.seat]}${vul ? ', פגיע' : ''}`}>
        {p.seat}
      </b>
      <span className="mplate-name">
        {p.name}
        {role && <small>{role}</small>}
      </span>
      {p.children}
    </div>
  )
}

/** A player's plate in a match, with the last call while bidding. */
function Plate({ s, seat, turn, dummy, present }: { s: TableState; seat: Seat; turn: boolean; dummy: boolean; present?: Seat[] | null }) {
  const p = s.players[seat]
  const bot = isBotSeat(s, seat)
  const away = !!p && !bot && present && s.mode === 'online' && !present.includes(seat)
  const from = (SEATS.indexOf(seat) - SEATS.indexOf(s.dealer) + 4) % 4
  const call = s.status === 'bidding' ? s.calls.filter((_, i) => i % 4 === from).at(-1) : null
  const roles = [seat === s.declarer ? 'כרוז' : dummy ? 'דומם' : '', seat === s.dealer ? 'מחלק' : '', p && bot ? 'בוט מחליף' : away ? 'לא מחובר/ת' : '']
  return (
    <SeatPlate seat={seat} vul={s.vul} turn={turn} name={p ? p.name : 'בוט'} roles={roles}>
      {call && (
        <span className="mplate-call" dir="ltr" key={s.calls.length - ((s.calls.length - 1 - from) % 4)}>
          <Call c={call} />
        </span>
      )}
    </SeatPlate>
  )
}

/** The trick in the middle. A finished one stays a moment, then slides to its winner (`still`: stays until the next lead). */
export function TrickCards({ st, me, still, tagLead }: { st: PlayState; me: Seat; still?: boolean; tagLead?: boolean }) {
  const last = st.tricks.at(-1)
  const done = !st.current.length && !!last
  const cards: PlayedCard[] = done ? last.cards : st.current
  const win = done ? posOf(last.winner, me) : null
  return (
    <div className={`mtrick${done && !still ? ' sweep to-' + win : ''}`} key={st.tricks.length - (done ? 1 : 0)}>
      {cards.map((p, i) => (
        <div key={p.card} className={`tcard from-${posOf(p.seat, me)}${done && last.winner === p.seat ? ' winner' : ''}`} style={{ zIndex: i + 1 }}>
          <MCard c={p.card} />
          {tagLead && !done && i === 0 && <span className="tlead">הובלה</span>}
        </div>
      ))}
    </div>
  )
}

/**
 * Playing with a finger: the card under it shows bigger beside the finger, sliding along the hand changes
 * the card, lifting plays it, and lifting away from the hand plays nothing.
 */
function useFinger(legal: Set<string> | null, play: (c: string) => void) {
  const [held, setHeld] = useState<string | null>(null)
  /** A touch is followed by a click on the same card – not a second play. */
  const touched = useRef(false)
  const find = (e: PointerEvent<HTMLElement>, cards: string[], side: boolean) => {
    const box = e.currentTarget.getBoundingClientRect()
    const away = side ? Math.max(box.left - e.clientX, e.clientX - box.right) : Math.max(box.top - e.clientY, e.clientY - box.bottom)
    if (away > 50) return null
    // Each card shows its near edge, up to where the next one starts.
    const at = [...e.currentTarget.children].findLastIndex((el) => {
      const r = el.getBoundingClientRect()
      return side ? r.top <= e.clientY : r.left <= e.clientX
    })
    const c = cards[Math.max(0, at)]
    return legal?.has(c) ? c : null
  }
  const hand = (cards: string[], side: boolean) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      touched.current = e.pointerType === 'touch'
      if (!touched.current) return
      e.currentTarget.setPointerCapture(e.pointerId)
      setHeld(find(e, cards, side))
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'touch') setHeld(find(e, cards, side))
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType !== 'touch') return
      const c = find(e, cards, side)
      setHeld(null)
      setTimeout(() => (touched.current = false), 400)
      if (c) play(c)
    },
    onPointerCancel: () => {
      setHeld(null)
      touched.current = false
    },
  })
  const click = (c: string) => {
    if (!touched.current) play(c)
  }
  return { held, hand, click }
}

/** The table itself: four places around the middle. */
export function TableView(p: {
  /** The seat at the bottom. */
  me: Seat
  /** The cards of each hand; a number = that many cards face down. */
  hands: Record<Seat, string[] | number>
  trump: string | null
  turn: Seat | null
  /** The cards that may be played now; null = it isn't this person's move. */
  legal: Set<string> | null
  onCard?: (c: string) => void
  plate: (seat: Seat) => ReactNode
  /** Lessons: the solver's tricks per card, and the best of them. */
  values?: Record<string, number> | null
  best?: number | null
  /** No dealing. */
  still?: boolean
  bidding?: boolean
  center: ReactNode
  children?: ReactNode
}) {
  const { legal, trump, values } = p
  const phone = useMedia('(max-width: 760px)')
  // Phones: during the auction the closed side hands shrink to a small fan, for the auction and the bidding box.
  const flat = !!p.bidding && phone && SEATS.every((q) => ['bottom', 'top'].includes(posOf(q, p.me)) || typeof p.hands[q] === 'number')
  const finger = useFinger(legal, (c) => p.onCard?.(c))
  return (
    <div className={`mtable${p.bidding ? ' bidding' : ''}${flat ? ' flat' : ''}`} dir="ltr">
      {SEATS.map((q) => {
        const pos = posOf(q, p.me)
        const hand = p.hands[q]
        const cards = typeof hand === 'number' ? [] : order(hand, trump)
        const mine = p.turn === q && legal
        const side = pos === 'left' || pos === 'right'
        const touch = mine ? finger.hand(cards, side) : undefined
        const card = (c: string) => <MCard key={c} c={c} strip={side} held={finger.held === c} dim={!!mine && !mine.has(c)} onClick={mine && mine.has(c) ? () => finger.click(c) : undefined} value={values?.[c]} best={values?.[c] !== undefined && values[c] === p.best} />
        return (
          <div key={q} className={`mside ${pos}`}>
            {p.plate(q)}
            {typeof hand === 'number' ? (
              p.bidding && (flat || !side) ? (
                <div className="mbacks" aria-label={`${hand} קלפים`}>
                  {Array.from({ length: hand }, (_, i) => (
                    <img key={i} src={cardUrl('back')} alt="" />
                  ))}
                </div>
              ) : (
                <div className={side ? 'mstack' : 'mhand'} aria-label={`${hand} קלפים`}>
                  {Array.from({ length: hand }, (_, i) => (
                    <div key={i} className={side ? undefined : 'mslot'}>
                      <Back strip={side} />
                    </div>
                  ))}
                </div>
              )
            ) : side ? (
              <div className={mine ? 'mstack live' : 'mstack'} {...touch}>
                {cards.map((c) => (
                  <div key={c}>{card(c)}</div>
                ))}
              </div>
            ) : (
              <div className={`mhand${p.still ? '' : ' dealt'}${mine ? ' live' : ''}`} {...touch}>
                {cards.map((c, i) => (
                  <div key={c} className="mslot" style={{ '--i': i } as CSSProperties}>
                    {card(c)}
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })}
      <div className="mcenter">{p.center}</div>
      {p.children}
    </div>
  )
}

export function MatchTableView(p: {
  s: TableState
  onCard?: (c: string) => void
  /** Replays: no sweeping, no dealing. */
  still?: boolean
  present?: Seat[] | null
  /** What fills the middle while bidding; by default the auction. */
  center?: ReactNode
  children?: ReactNode
}) {
  const { s, onCard, still } = p
  const me: Seat = s.me ?? 'S'
  const st = playOf(s)
  const dummy = s.declarer ? partnerOf(s.declarer) : null
  const turn = s.status !== 'done' ? s.turn : null
  // Whose cards I play: my own, and dummy's when I'm declarer.
  const mine = (q: Seat) => q === s.me ? q !== dummy : q === dummy && s.me === s.declarer
  const cardsOf = (q: Seat) => {
    const hand = s.hands[q]
    if (!hand) return st ? st.left[q].length : 13
    return st ? st.left[q] : hand.flatMap((h, i) => [...h].map((r) => 'SHDC'[i] + r))
  }
  return (
    <TableView
      me={me}
      hands={{ N: cardsOf('N'), E: cardsOf('E'), S: cardsOf('S'), W: cardsOf('W') }}
      trump={s.contract && s.contract[1] !== 'N' ? s.contract[1] : null}
      turn={turn}
      legal={st && onCard && turn && mine(turn) && !st.done ? new Set(legalCards(st)) : null}
      onCard={onCard}
      plate={(q) => <Plate s={s} seat={q} dummy={q === dummy} turn={turn === q} present={p.present} />}
      still={still}
      bidding={!st}
      center={st ? <TrickCards st={st} me={me} still={still} /> : (p.center ?? <AuctionGrid s={s} />)}
    >
      {p.children}
    </TableView>
  )
}

/** Tricks won: declarer's side on the left (a standing card), the defence on the right (a lying one). `bar`: a progress bar between them, its line is where the contract is made. */
export function Tricks({ contract, decl, def, declaring, bar }: { contract: string; bar?: boolean; decl: number; def: number; /** The person's side declares. */ declaring: boolean }) {
  const need = Number(contract[0]) + 6
  return (
    <div className={bar ? 'mtricks' : 'mtricks big'} dir="ltr" title={`${decl} לקיחות לכרוז, ${def} למגנים`}>
      <span className={`mpile up${declaring ? ' ours' : ''}`}>
        <b>{decl}</b>
        <small>כרוז</small>
      </span>
      {bar && (
        <span className="mtricks-bar" aria-hidden>
          {Array.from({ length: 13 }, (_, i) => (
            <i key={i} className={`${i < decl ? (declaring ? 'ours' : 'theirs') : i >= 13 - def ? (declaring ? 'theirs' : 'ours') : ''}${i === need - 1 ? ' goal' : ''}`} />
          ))}
        </span>
      )}
      <span className={`mpile down${declaring ? '' : ' ours'}`}>
        <b>{def}</b>
        <small>מגנים</small>
      </span>
    </div>
  )
}

/** The contract, who plays it, the tricks and what is still missing (wide screens). */
export function ContractBox(p: { contract: string; declarer: Seat; name?: string; decl: number; def: number; declaring: boolean }) {
  const need = Number(p.contract[0]) + 6
  const left = p.declaring ? need - p.decl : 14 - need - p.def
  return (
    <>
      <p className="minfo-contract">
        <Contract c={p.contract} />
        <span>
          {p.name ?? seatName[p.declarer]}
          <small>{p.name ? seatName[p.declarer] : 'כרוז'}</small>
        </span>
      </p>
      <Tricks {...p} />
      <p className="minfo-goal">{left > 0 ? `${p.declaring ? 'לביצוע' : 'להכשלה'} חסרות ${left === 1 ? 'לקיחה אחת' : left + ' לקיחות'}` : p.declaring ? 'החוזה בוצע' : 'החוזה הוכשל'}</p>
    </>
  )
}

/** Phones: contract and tricks above the table; the contract opens the auction over it. */
export function InfoStrip(p: { contract: string; declarer: Seat; decl: number; def: number; declaring: boolean; label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mstrip">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Contract c={p.contract} by={p.declarer} />
        <small>{p.label ?? 'הכרזה'}</small>
      </button>
      <Tricks {...p} bar />
      {open && (
        <div className="mstrip-open" onClick={() => setOpen(false)}>
          {p.children}
        </div>
      )}
    </div>
  )
}

/** Contract, tricks and (once it is over) the auction: a panel beside the table on wide screens, a strip above it on phones. */
export function BoardInfo({ s, wide }: { s: TableState; wide: boolean }) {
  const st = playOf(s)
  const box = st && {
    contract: s.contract!,
    declarer: s.declarer!,
    decl: st.declarerTricks,
    def: st.tricks.length - st.declarerTricks,
    declaring: sameSide(s.me ?? 'S', s.declarer!),
  }
  if (!wide) return (
      box && (
        <InfoStrip {...box}>
          <AuctionGrid s={s} />
        </InfoStrip>
      )
    )
  return (
    <aside className="minfo" dir="rtl">
      <section>
        <h4>חוזה</h4>
        {box ? <ContractBox {...box} name={s.players[box.declarer]?.name ?? 'בוט'} /> : <p className="minfo-goal">{s.status === 'bidding' ? 'בשלב ההכרזה' : 'כולם עברו'}</p>}
      </section>
      {s.status !== 'bidding' && (
        <section>
          <h4>הכרזה</h4>
          <AuctionGrid s={s} />
        </section>
      )}
    </aside>
  )
}

/** The bidding box: every bid at once (`full`), or a level and then its suit; an optional ALERT with an explanation for the opponents. */
export function BiddingBox({ s, onCall, full }: { s: TableState; onCall: (c: string, alert?: string) => void; full?: boolean }) {
  const [level, setLevel] = useState<number | null>(null)
  const [alerting, setAlerting] = useState(false)
  const [why, setWhy] = useState('')
  const last = lastBid(s.calls)
  const lowest = last ? Math.floor((bidRank(last) + 1) / 5) + 1 : 1
  const at = level && level >= lowest ? level : null
  const make = (c: string) => {
    onCall(c, alerting ? why.trim() || 'הכרזה מלאכותית' : undefined)
    setLevel(null)
    setAlerting(false)
    setWhy('')
  }
  const bid = (l: number, u: string) => (
    <button key={l + u} type="button" disabled={!isLegalCall(s.calls, l + u)} className={u === 'N' ? 'nt' : isRed(u) ? 'red' : 'black'} onClick={() => make(l + u)}>
      {l}
      <i>{u === 'N' ? 'NT' : sym(u)}</i>
    </button>
  )
  return (
    <div className={full ? 'mbox full' : 'mbox'} dir="ltr">
      {full && (
        <div className="mbox-grid">
          {[...'NSHDC'].map((u) => [1, 2, 3, 4, 5, 6, 7].map((l) => bid(l, u)))}
        </div>
      )}
      {!full && (
      <div className="mbox-row levels">
        {[1, 2, 3, 4, 5, 6, 7].map((l) => (
          <button key={l} type="button" disabled={l < lowest} className={at === l ? 'on' : ''} onClick={() => setLevel(l)}>
            {l}
          </button>
        ))}
      </div>
      )}
      {!full && at && (
        <div className="mbox-row strains" key={at}>
          {[...'CDHSN'].map((u) => bid(at, u))}
        </div>
      )}
      <div className="mbox-row calls">
        <button type="button" className="pass" onClick={() => make('P')}>
          Pass
        </button>
        <button type="button" className="dbl" disabled={!isLegalCall(s.calls, 'X')} onClick={() => make('X')}>
          X
        </button>
        <button type="button" className="rdbl" disabled={!isLegalCall(s.calls, 'XX')} onClick={() => make('XX')}>
          XX
        </button>
        <button type="button" className={alerting ? 'alert on' : 'alert'} aria-pressed={alerting} onClick={() => setAlerting(!alerting)}>
          Alert
        </button>
      </div>
      {alerting && <input dir="rtl" autoFocus maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="הסבר ליריבים, ואז בחרו הכרזה (השותף לא רואה)" />}
    </div>
  )
}

/** Sounds for what changed at the table since the last state. */
export function useTableSounds(s: TableState | null) {
  const before = useRef<TableState | null>(null)
  useEffect(() => {
    const b = before.current
    before.current = s
    if (!s) return
    if (!b || b.id !== s.id) {
      if (s.status !== 'done' && !s.cards.length && (s.bidding === 'contract' || s.calls.length < 4)) Snd.deal()
      return
    }
    if (s.calls.length > b.calls.length) {
      const i = s.calls.length - 1
      if (s.alerts[i] && s.dealer && s.me && (i - SEATS.indexOf(s.me) + SEATS.indexOf(s.dealer) + 8) % 2 === 1) Snd.alert()
      else Snd.bid(s.calls[i])
    }
    if (s.cards.length > b.cards.length) {
      Snd.card()
      const st = playOf(s)
      if (st && s.cards.length % 4 === 0) {
        const mine = sameSide(st.tricks.at(-1)!.winner, s.me ?? 'S')
        const t = setTimeout(() => Snd.trick(mine), 650)
        return () => clearTimeout(t)
      }
    }
    const mine = (x: TableState) => !!x.me && x.turn === x.me
    if (mine(s) && !mine(b) && s.mode !== 'solo') setTimeout(() => Snd.turn(), 250)
  }, [s])
}

export const contractText = (contract: string | null | undefined, declarer?: Seat | null) => (contract ? showContract(contract) + (declarer ? ' ' + declarer : '') : 'Pass')

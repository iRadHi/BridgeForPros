import { useState } from 'react'
import {
  SEATS,
  SUITS,
  boardProblems,
  contractFromAuction,
  parseAuction,
  parseContract,
  parseHolding,
  parseLead,
  seatName,
  showAuction,
  showContract,
  showLead,
  vulName,
  type Board,
  type Seat,
  type Vul,
} from '../lib/board'
import { completeDeal, playablePrefix } from '../lib/play'
import { autoPosition, readPlay } from '../lib/playText'

const showRaw = (h: string) => h.replace(/T/g, '10')

/** Draft of the form: what the person typed, parsed on save. */
interface Draft {
  hands: Record<Seat, string[] | null>
  dealer: Seat | ''
  vul: Vul | ''
  auction: string
  contract: string
  declarer: Seat | ''
  lead: string
  text: string
  /** The question's position: cards already played, from the lead ("HQ H3 Hx H4"). */
  played: string
}

/** 'HT' → '♥10', 'Hx' → '♥x'. */
const showCard = (c: string) => (c[1] === 'x' ? showLead(c[0] + '2').slice(0, -1) + 'x' : showLead(c))

/** "♥Q h3 Hx 10H" → cards, or the first word that isn't one. */
function parsePlayed(s: string): { cards: string[]; bad: string | null } {
  const cards: string[] = []
  for (const w of s.split(/[\s,]+/).filter(Boolean)) {
    const small = /^([CDHS♣♦♥♠])x$/i.exec(w)
    const c = small ? parseLead(small[1] + '2')?.[0] + 'x' : parseLead(w)
    if (!c) return { cards, bad: w }
    cards.push(c)
  }
  return { cards, bad: null }
}

const toDraft = (b: Board): Draft => ({
  hands: Object.fromEntries(SEATS.map((s) => [s, b.hands[s] ? b.hands[s]!.map(showRaw) : null])) as Draft['hands'],
  dealer: b.dealer ?? '',
  vul: b.vul ?? '',
  auction: b.auction.map((c) => (c === '?' ? '?' : showAuction([c]))).join(' '),
  contract: showContract(b.contract),
  declarer: b.declarer ?? '',
  lead: showLead(b.lead),
  text: b.text,
  played: (b.played ?? []).map(showCard).join(' '),
})

/** Draft → board, or the errors that stop it. */
function fromDraft(d: Draft): { board: Board | null; errors: string[] } {
  const errors: string[] = []
  const hands: Board['hands'] = {}
  for (const seat of SEATS) {
    const h = d.hands[seat]
    if (!h) continue
    const parsed = h.map(parseHolding)
    parsed.forEach((x, i) => {
      if (x === null) errors.push(`${seatName[seat]} ${SUITS[i]}: "${h[i]}" – קלפים לא תקינים`)
    })
    hands[seat] = parsed.map((x) => x ?? '')
  }
  const auction = parseAuction(d.auction)
  if (auction.bad) errors.push(`הכרזה: לא הבנתי את "${auction.bad}"`)
  const contract = parseContract(d.contract)
  if (contract === null) errors.push(`חוזה: לא הבנתי את "${d.contract}" (למשל 4S או 3NT)`)
  const lead = parseLead(d.lead)
  if (lead === null) errors.push(`הובלה: לא הבנתי את "${d.lead}" (למשל HQ = מלכה ♥)`)
  const played = parsePlayed(d.played)
  if (played.bad) errors.push(`קלפים ששוחקו: לא הבנתי את "${played.bad}" (למשל HQ H3 Hx)`)
  if (errors.length) return { board: null, errors }
  return {
    errors,
    board: {
      hands,
      dealer: d.dealer || null,
      vul: d.vul || null,
      auction: auction.calls,
      contract: contract!,
      declarer: d.declarer || null,
      lead: lead!,
      text: d.text.trim(),
      ...(played.cards.length ? { played: played.cards } : {}),
      source: 'manual',
    },
  }
}

const red = (i: number) => i === 1 || i === 2

function HandInput(p: { seat: Seat; hand: string[] | null; onChange: (h: string[] | null) => void }) {
  return (
    <div className={`hand-edit seat-${p.seat}`}>
      <div className="hand-head">
        <strong>{seatName[p.seat]}</strong>
        {p.hand ? (
          <button type="button" className="link small" onClick={() => p.onChange(null)}>
            הסר יד
          </button>
        ) : (
          <button type="button" className="link small" onClick={() => p.onChange(['', '', '', ''])}>
            + הוסף יד
          </button>
        )}
      </div>
      {p.hand &&
        SUITS.map((s, i) => (
          <label key={s} className="suit-row">
            <span className={red(i) ? 'suit red' : 'suit'}>{s}</span>
            <input
              dir="ltr"
              value={p.hand![i]}
              placeholder="—"
              autoCapitalize="characters"
              onChange={(e) => p.onChange(p.hand!.map((x, j) => (j === i ? e.target.value : x)))}
              onBlur={() => {
                const n = parseHolding(p.hand![i])
                if (n !== null) p.onChange(p.hand!.map((x, j) => (j === i ? showRaw(n) : x)))
              }}
            />
          </label>
        ))}
      {p.hand && (
        <span className="muted small">{p.hand.map((h) => parseHolding(h) ?? '').join('').length} קלפים</span>
      )}
    </div>
  )
}

/**
 * The question as text: hands, auction, contract… Filled by OCR from the image (a draft),
 * then checked and fixed by the coach. Saving marks it as checked.
 */
export default function BoardEditor(p: {
  board: Board
  /** false = a new, unsaved board (manual entry). */
  saved: boolean
  disabled: boolean
  onSave: (b: Board) => void
  /** Coach only: read the image again / delete the conversion. */
  onReconvert?: () => void
  onRemove?: () => void
  /** The solution's diagram (coach): its hands check the position, its real cards are shown. */
  solution?: Board | null
  /** The solution's diagram: no position field (its real cards are kept as they are). */
  handsOnly?: boolean
  /** Overrides the status line and the save button (the player's fix form). */
  status?: string
  saveLabel?: string
}) {
  const [d, setD] = useState<Draft>(() =>
    toDraft(p.solution?.played?.length ? { ...p.board, played: p.solution.played } : p.board),
  )
  const [errors, setErrors] = useState<string[]>([])
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch })

  const preview = fromDraft(d).board
  const problems = preview ? boardProblems(preview) : []
  if (p.board.auction.includes('?') && d.auction.includes('?')) problems.push('בהכרזה יש קריאות שלא זוהו (?) – תקנו אותן')
  if (preview?.contract && !preview.lead) problems.push('אין הובלה – אם השאלה מציינת הובלה, הוסיפו אותה (למשל HQ)')

  const save = () => {
    const r = fromDraft(d)
    setErrors(r.errors)
    if (!r.board) return
    // Contract/declarer from the auction when they were left empty.
    if (r.board.dealer && r.board.auction.length && !r.board.contract) {
      const c = contractFromAuction(r.board.dealer, r.board.auction)
      if (c) Object.assign(r.board, c)
    }
    // The position must be playable: each card legal, in turn, from a hand that can hold it.
    const b = r.board
    if (p.handsOnly) return p.onSave({ ...b, played: p.board.played })
    if (b.played?.length) {
      if (!b.contract || !b.declarer) return setErrors(['קלפים ששוחקו: צריך חוזה ומבצע'])
      const deal = completeDeal(b, p.solution?.hands)
      const ok = deal ? playablePrefix(deal, b.contract, b.declarer, b.played) : []
      if (ok.length < b.played.length)
        return setErrors([
          `קלפים ששוחקו: הקלף ה-${ok.length + 1} (${showCard(b.played[ok.length])}) לא חוקי במצב הזה – בדקו את הסדר ואת הידיים`,
        ])
    }
    p.onSave(b)
  }

  /** Fill the position from the question's text (the same reading as on import). */
  const readFromText = () => {
    if (!preview) return
    const pos = autoPosition(preview, p.solution?.hands)
    const cards = pos?.real ?? pos?.masked ?? readPlay(preview)
    set({ played: cards.map(showCard).join(' ') })
    if (!cards.length) setErrors(['לא מצאתי בטקסט קלפים ששוחקו'])
  }

  return (
    <div className="board-editor">
      <p className={p.status || !p.saved || p.board.source !== 'manual' ? 'board-status ocr' : 'board-status ok'}>
        {p.status ??
          (!p.saved
            ? 'הזנה ידנית – מלאו ושמרו'
            : p.board.source === 'ocr'
              ? '⚠ זוהה אוטומטית מהתמונה – בדקו מול התמונה, תקנו ושמרו'
              : p.board.source === 'player'
                ? '🛠 שחקן תיקן את הבורד – בדקו מול התמונה ושמרו'
                : '✓ נבדק ונשמר')}
      </p>

      <details className="format-help" open>
        <summary>❓ איך כותבים בלי הסימנים ♠♥♦♣?</summary>
        <ul>
          <li>
            סדרות באותיות אנגליות: <b dir="ltr">S</b> = ♠ ספייד · <b dir="ltr">H</b> = <span className="red">♥</span> הארט ·{' '}
            <b dir="ltr">D</b> = <span className="red">♦</span> דיאמונד · <b dir="ltr">C</b> = ♣ קלאב · <b dir="ltr">NT</b> = ללא
            שליט
          </li>
          <li>
            קלפים: <b dir="ltr">A K Q J 10 9 8 7 6 5 4 3 2</b> (אפשר <b dir="ltr">T</b> במקום 10). אותיות קטנות או גדולות –
            לא משנה.
          </li>
          <li>
            <b>יד:</b> כל שורה כבר מסומנת בסדרה שלה – כותבים רק את הקלפים, למשל <b dir="ltr">AKJ105</b>. שורה ריקה = אין
            קלפים בסדרה.
          </li>
          <li>
            <b>הובלה:</b> סדרה וקלף – <b dir="ltr">HQ</b> = מלכה ♥, <b dir="ltr">S10</b> = עשר ♠ (גם <b dir="ltr">QH</b> או{' '}
            <b dir="ltr">10S</b> בסדר).
          </li>
          <li>
            <b>חוזה:</b> <b dir="ltr">4S</b> = <span dir="ltr">4♠</span>, <b dir="ltr">3NT</b> = 3 ללא שליט,{' '}
            <b dir="ltr">4HX</b> = <span dir="ltr">4♥</span> מוכפל.
          </li>
          <li>
            <b>הכרזה:</b> מהמחלק לפי הסדר, רווח בין הכרזות: <b dir="ltr">1S P 2D P 4S P P P</b> (P = פאס, X = כפל, XX =
            רה-כפל).
          </li>
        </ul>
      </details>

      <div className="hands-grid">
        {SEATS.map((s) => (
          <HandInput key={s} seat={s} hand={d.hands[s]} onChange={(h) => set({ hands: { ...d.hands, [s]: h } })} />
        ))}
      </div>
      <p className="muted small">
        כתבו את הקלפים בכל סדרה, למשל <span dir="ltr">AKJ1095</span> (אפשר T במקום 10). ריק = חוסר בסדרה.
      </p>

      <div className="board-fields">
        <label>
          מחלק
          <select value={d.dealer} onChange={(e) => set({ dealer: e.target.value as Seat | '' })}>
            <option value="">לא ידוע</option>
            {SEATS.map((s) => (
              <option key={s} value={s}>
                {seatName[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          פגיעוּת
          <select value={d.vul} onChange={(e) => set({ vul: e.target.value as Vul | '' })}>
            <option value="">לא ידוע</option>
            {(Object.keys(vulName) as Vul[]).map((v) => (
              <option key={v} value={v}>
                {vulName[v]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        הכרזה (מהמחלק, לפי הסדר)
        <input
          dir="ltr"
          value={d.auction}
          placeholder="1S P 2D P 2S P 4S P P P"
          onChange={(e) => set({ auction: e.target.value })}
        />
      </label>
      <p className="muted small">
        אפשר לכתוב <span dir="ltr">1S P 2D P X XX 3NT</span> או עם הסמלים. Pass = <span dir="ltr">P</span>, כפל ={' '}
        <span dir="ltr">X</span>.
      </p>
      <div className="board-fields">
        <label>
          חוזה
          <input dir="ltr" value={d.contract} placeholder="4S" onChange={(e) => set({ contract: e.target.value })} />
        </label>
        <label>
          כרוז
          <select value={d.declarer} onChange={(e) => set({ declarer: e.target.value as Seat | '' })}>
            <option value="">לא ידוע</option>
            {SEATS.map((s) => (
              <option key={s} value={s}>
                {seatName[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          הובלה
          <input dir="ltr" value={d.lead} placeholder="HQ" onChange={(e) => set({ lead: e.target.value })} />
        </label>
      </div>
      <label>
        טקסט השאלה
        <textarea dir="ltr" rows={4} value={d.text} onChange={(e) => set({ text: e.target.value })} />
      </label>
      {!p.handsOnly && (
        <>
      <label>
        מצב השאלה – קלפים שכבר שוחקו, לפי הסדר מההובלה (x = קלף קטן; ריק = מתחילים מההובלה)
        <input dir="ltr" value={d.played} placeholder="HQ H3 Hx H4" onChange={(e) => set({ played: e.target.value })} />
      </label>
      <button type="button" className="link small" onClick={readFromText}>
        📖 קרא את הקלפים מטקסט השאלה
      </button>
        </>
      )}

      {[...errors, ...problems].length > 0 && (
        <ul className="board-problems">
          {[...errors, ...problems].map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      <div className="row spread">
        <button type="button" disabled={p.disabled} onClick={save}>
          {p.saveLabel ?? '✓ שמור כנבדק'}
        </button>
        {(p.onReconvert || p.onRemove) && (
          <span className="row">
            {p.onReconvert && (
              <button type="button" className="secondary small" disabled={p.disabled} onClick={p.onReconvert}>
                זהה מחדש מהתמונה
              </button>
            )}
            {p.onRemove && (
              <button type="button" className="danger small" disabled={p.disabled} onClick={p.onRemove}>
                מחק המרה
              </button>
            )}
          </span>
        )}
      </div>
    </div>
  )
}

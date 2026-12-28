import { useState } from 'react'
import { check, db, imageUrl, type Question, type Solution } from '../lib/api'
import type { Board } from '../lib/board'
import { checkBoard } from '../lib/checkBoard'
import { maskHidden } from '../lib/playText'
import BoardDiagram from './BoardDiagram'
import BoardEditor from './BoardEditor'
import PlayTable from './PlayTable'

/**
 * The question's board as text, under its image. A player who thinks it's wrong compares it with the
 * image, then fixes it or just reports it. The coach sees who fixed what.
 */
export default function PlayerBoard({
  q,
  solution,
  onFixed,
  onAnswer,
  heading,
}: {
  q: Question
  /** The question's solution – present only once the player may see it (RLS). */
  solution?: Solution
  onFixed: (b: Board) => void
  /** The answer can still be written: the play table may write the play as the answer. */
  onAnswer?: (text: string) => void
  /** Which homework, SET and question – shown on the play table. */
  heading?: string
}) {
  const [step, setStep] = useState<'view' | 'compare' | 'fix' | 'sent'>('view')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  /** The solution's hands (and real cards played) before the player may see the solution: kept face down. */
  const [secret, setSecret] = useState<Board | null>(null)
  const board = q.board!

  const play = async () => {
    // The bot should play the book's layout, not a random one: ask the server for the hidden hands only.
    if (!solution?.board && !secret) {
      const { data } = await db().rpc('solution_hands', { p_question: q.id })
      if (data?.hands) setSecret({ ...board, hands: data.hands, played: data.played ?? undefined })
    }
    setPlaying(true)
  }

  const send = async (fixed: Board | null) => {
    // Cards of hidden hands stay hidden from the other players (as in the coach's position).
    if (fixed?.played) fixed = { ...fixed, played: maskHidden(fixed, fixed.played) }
    // A person set the position: only the rules of the game are checked.
    if (fixed) fixed = { ...fixed, issues: checkBoard(fixed, solution?.board?.hands, true) }
    setBusy(true)
    setError(null)
    try {
      check(
        await db().rpc('player_fix_board', {
          p_question: q.id,
          p_board: fixed,
          p_note: note,
        }),
      )
      if (fixed) onFixed({ ...fixed, source: 'player' })
      setStep('sent')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {board.issues?.length ? (
        <p className="muted small">🔒 הבורד עוד לא מוכן למשחק – המאמן בודק אותו. אפשר לענות על השאלה לפי התמונה.</p>
      ) : (
        <button type="button" className="gold small play-btn" onClick={play}>
          ▶ שחק את הבורד
        </button>
      )}
      {playing && (
        <PlayTable
          board={board}
          solution={solution?.board ?? secret}
          solver={!!solution}
          secretHands={!solution?.board && !!secret}
          onClose={() => setPlaying(false)}
          onAnswer={onAnswer}
          heading={heading}
        />
      )}
      <details className="player-board">
        <summary>
          הבורד כטקסט
          {board.source !== 'manual' && (
            <span className="muted small"> · {board.source === 'player' ? 'תוקן על ידי שחקן' : 'זוהה אוטומטית'}</span>
          )}
        </summary>

        <BoardDiagram board={board} />

        {step === 'view' && (
          <button type="button" className="secondary small" onClick={() => setStep('compare')}>
            ⚠ יש בעיה בבורד
          </button>
        )}

        {step === 'compare' && (
          <div className="report-box">
            <p>
              <strong>השוו את הבורד לתמונה של השאלה.</strong> מה לא מתאים – קלף, יד, הכרזה, הקלפים שכבר שוחקו?
            </p>
            {q.image_paths.map((p) => (
              <img key={p} src={imageUrl(p)} alt="תמונת השאלה" />
            ))}
            <label>
              מה הבעיה? (לא חובה)
              <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <div className="row">
              <button type="button" onClick={() => setStep('fix')}>
                🛠 תקן את הבורד
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => send(null)}>
                שלח דיווח בלי לתקן
              </button>
              <button type="button" className="link" onClick={() => setStep('view')}>
                ביטול
              </button>
            </div>
          </div>
        )}

        {step === 'fix' && (
          <div className="report-box">
            {q.image_paths.map((p) => (
              <img key={p} src={imageUrl(p)} alt="תמונת השאלה" />
            ))}
            <BoardEditor
              board={board}
              saved
              disabled={busy}
              solution={solution?.board}
              status="תקנו לפי התמונה ושלחו. המאמן יראה את התיקון."
              saveLabel="שלח תיקון"
              onSave={send}
            />
            <button type="button" className="link" onClick={() => setStep('view')}>
              ביטול
            </button>
          </div>
        )}

        {step === 'sent' && (
          <>
            <p className="board-status ok">✓ תודה! המאמן יקבל הודעה.</p>
            <button
              type="button"
              className="secondary small"
              onClick={() => {
                setNote('')
                setStep('compare')
              }}
            >
              🛠 מצאתי עוד בעיה – תקן שוב
            </button>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </details>
    </>
  )
}

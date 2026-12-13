import { SEATS, SUITS, nextSeat, seatName, showCall, showContract, showHolding, showLead, vulName, type Board, type Seat } from '../lib/board'

const red = (i: number) => i === 1 || i === 2

/** A board as a diagram (read only): the hands around the table, then auction, contract and lead. */
export default function BoardDiagram({ board }: { board: Board }) {
  // Auction table in the order West North East South, starting at the dealer's column.
  const order: Seat[] = ['W', 'N', 'E', 'S']
  const rows: (string | null)[][] = []
  if (board.dealer && board.auction.length) {
    let row: (string | null)[] = order.map(() => null)
    let col = order.indexOf(board.dealer)
    let seat = board.dealer
    for (const call of board.auction) {
      row[col] = call
      seat = nextSeat(seat)
      col = order.indexOf(seat)
      if (col === 0) {
        rows.push(row)
        row = order.map(() => null)
      }
    }
    if (row.some((c) => c)) rows.push(row)
  }

  return (
    <div className="board-diagram">
      <div className="hands-grid">
        {SEATS.map((s) => (
          <div key={s} className={`hand-view seat-${s}`}>
            <strong>{seatName[s]}</strong>
            {board.hands[s] ? (
              board.hands[s]!.map((h, i) => (
                <div key={i} className="suit-line">
                  <span className={red(i) ? 'suit red' : 'suit'}>{SUITS[i]}</span>
                  <span>{showHolding(h)}</span>
                </div>
              ))
            ) : (
              <span className="muted small">לא מוצג</span>
            )}
          </div>
        ))}
      </div>

      {(board.dealer || board.vul) && (
        <p className="muted small">
          {board.dealer && `מחלק: ${seatName[board.dealer]}`}
          {board.dealer && board.vul && ' · '}
          {board.vul && `פגיעים: ${vulName[board.vul]}`}
        </p>
      )}

      {rows.length > 0 && (
        <table className="auction">
          <thead>
            <tr>
              {order.map((s) => (
                <th key={s}>{seatName[s]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className={c && /[HD]$/.test(c) ? 'red' : undefined}>
                    {c ? (c === '?' ? '?' : showCall(c)) : ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {(board.contract || board.lead) && (
        <p className="small">
          {board.contract && (
            <>
              חוזה: <strong dir="ltr">{showContract(board.contract)}</strong>
              {board.declarer && ` (${seatName[board.declarer]})`}
            </>
          )}
          {board.contract && board.lead && ' · '}
          {board.lead && (
            <>
              הובלה: <strong dir="ltr">{showLead(board.lead)}</strong>
            </>
          )}
        </p>
      )}
    </div>
  )
}

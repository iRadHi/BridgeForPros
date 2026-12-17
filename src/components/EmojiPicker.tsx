import { useState } from 'react'
import { EMOJI, recentEmoji, rememberEmoji } from '../lib/emoji'

const isText = (e: string) => /^([1-7](♣|♦|♥|♠|NT)|Pass|XX?)$/.test(e)
const red = (e: string) => /[♥♦♡♢]/.test(e)

/** Emoji grid by category (incl. bridge: suits, cards and bids). */
export default function EmojiPicker({ onPick }: { onPick: (e: string) => void }) {
  const recent = recentEmoji()
  const [cat, setCat] = useState(recent.length ? 'recent' : 'bridge')
  const cats = [...(recent.length ? [{ id: 'recent', label: 'אחרונים', icon: '🕘', items: recent }] : []), ...EMOJI]
  const current = cats.find((c) => c.id === cat) ?? cats[0]

  return (
    <div className="emoji-picker">
      <div className="emoji-tabs" role="tablist">
        {cats.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={c.id === current.id}
            title={c.label}
            className={c.id === current.id ? 'on' : ''}
            onClick={() => setCat(c.id)}
          >
            {c.icon}
          </button>
        ))}
      </div>
      <div className="emoji-label">{current.label}</div>
      <div className="emoji-grid">
        {current.items.map((e) => (
          <button
            key={e}
            type="button"
            className={(isText(e) ? 'bid' : '') + (red(e) ? ' red' : '')}
            onClick={() => {
              rememberEmoji(e)
              onPick(e)
            }}
          >
            {e}
          </button>
        ))}
      </div>
    </div>
  )
}

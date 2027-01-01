/** Line icons of the app, one weight and one size. */
const PATHS = {
  back: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
  sound: 'M4 9.5v5h3.5l4.5 4v-13l-4.5 4ZM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  mute: 'M4 9.5v5h3.5l4.5 4v-13l-4.5 4ZM16 9.5l5 5M21 9.5l-5 5',
  chat: 'M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  undo: 'M8 5L4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-4',
  redo: 'M16 5l4 4-4 4M20 9H10a5.5 5.5 0 0 0 0 11h4',
  restart: 'M4 4v5h5M4.6 9A8.5 8.5 0 1 1 3.6 13.5',
  flag: 'M6 21V4M6 5c4-3 7 3 12 0v9c-5 3-8-3-12 0',
  solo: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c.5-4 3.5-6 7.5-6s7 2 7.5 6',
  online: 'M8.5 11a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.6ZM2.5 19.5c.3-3.5 2.8-5.2 6-5.2s5.7 1.7 6 5.2M16 10.8a2.9 2.9 0 1 0-.8-5.6M17 14.5c2.7.3 4.3 2 4.5 5',
  turns: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5.2l3.5 2',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  lock: 'M6 11h12v9H6ZM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  play: 'M8 5.5v13l10.5-6.5Z',
  pause: 'M8.5 6v12M15.5 6v12',
  prev: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  start: 'M17 6l-6 6 6 6M7 6v12',
  trophy: 'M8 4h8v6a4 4 0 0 1-8 0ZM8 6H4.5c0 3 1.2 4.5 3.7 4.8M16 6h3.5c0 3-1.2 4.5-3.7 4.8M12 14v3.5M8.5 20h7M10 17.5h4V20h-4Z',
  chart: 'M4 20h16M7 16v-4M12 16V6M17 16V9.5',
  cards: 'M9 4.5h8.5a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H9A1.5 1.5 0 0 1 7.5 18V6A1.5 1.5 0 0 1 9 4.5ZM7.5 7L5 7.8a1.3 1.3 0 0 0-.8 1.6l2.7 8.6M13.2 9l2.3 3-2.3 3-2.3-3Z',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4Z',
  book: 'M5 5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2ZM5 20a2 2 0 0 0 2 1h12',
  calendar: 'M5 6h14v14H5ZM5 10.5h14M9 3.5V7M15 3.5V7',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.5 14c1.8 2.5 5.2 2.5 7 0M9 9.5v.1M15 9.5v.1',
  plus: 'M12 5v14M5 12h14',
  login: 'M13 4h5a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 18 20h-5M3.5 12H14M10 8l4 4-4 4',
  more: 'M5 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2ZM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2ZM19 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z',
  dd: 'M9.5 2.5h5v6h-5ZM9.5 15.5h5v6h-5ZM2.5 9.5h6v5h-6ZM15.5 9.5h6v5h-6Z',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15ZM10 21h4',
} as const
export type IconName = keyof typeof PATHS

export default function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg className="micon" viewBox="0 0 24 24" width={size} height={size} fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  )
}

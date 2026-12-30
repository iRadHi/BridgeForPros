import Icon from './Icon'
import type { MouseEvent } from 'react'

/** Calendar file: event on the due date at 14:30 (phone's local time), alerts then and two days before. */
function ics(id: string, title: string, due: string) {
  const day = due.slice(0, 10).replace(/-/g, '')
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  const text = `הגשת שיעורי בית: ${title}`.replace(/([,;\\])/g, '\\$1')
  const alarm = (trigger: string) =>
    ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text}`, `TRIGGER:${trigger}`, 'END:VALARM']
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Bridge For Pros//HE',
    'BEGIN:VEVENT',
    `UID:hw-${id}@bridgeforpros`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${day}T143000`,
    `DTEND:${day}T150000`,
    `SUMMARY:${text}`,
    `URL:${location.origin}${location.pathname}#/hw/${id}`,
    ...alarm('-P2D'),
    ...alarm('PT0M'),
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
}

/** "Add to calendar" for a homework's due date. Safe inside a <Link>: it doesn't navigate. */
export default function ReminderButton({ id, title, due }: { id: string; title: string; due: string | null }) {
  if (!due) return null
  const save = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const url = URL.createObjectURL(new Blob([ics(id, title, due)], { type: 'text/calendar;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'reminder.ics'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  return (
    <button type="button" className="reminder-btn" onClick={save} title="צור תזכורת ביומן">
      <Icon name="calendar" size={18} /> צור תזכורת
    </button>
  )
}

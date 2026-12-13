import { useEffect, useState } from 'react'
import { check, db, fmtDateTime } from '../lib/api'
import type { Role } from '../lib/supabase'

const roleLabel: Record<Role, string> = { admin: 'אדמין', coach: 'מאמן', player: 'שחקן' }
const PAGE = 25

type Row = {
  id: number
  created_at: string
  role: Role | null
  kind: 'login' | 'visit'
  ip: string | null
  user_agent: string | null
  profiles: { full_name: string; username: string } | null
}

/** Rough browser / device names from a user-agent string. */
function parseUA(ua: string | null) {
  if (!ua) return { browser: '—', device: '—' }
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /SamsungBrowser/.test(ua)
      ? 'Samsung Internet'
      : /OPR\//.test(ua)
        ? 'Opera'
        : /Firefox|FxiOS/.test(ua)
          ? 'Firefox'
          : /Chrome|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari/.test(ua)
              ? 'Safari'
              : 'אחר'
  const device = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? /Mobile/.test(ua)
          ? 'Android נייד'
          : 'Android טאבלט'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'אחר'
  return { browser, device }
}

// Admin only (route + RLS): sign-ins and app visits (max one per 30 min), newest first.
export default function AdminLogins() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [page, setPage] = useState(0)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const load = async (p: number) => {
    const res = await db()
      .from('login_events')
      .select('id, created_at, role, kind, ip, user_agent, profiles(full_name, username)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(p * PAGE, p * PAGE + PAGE - 1)
    setRows(check(res) as unknown as Row[])
    setTotal(res.count ?? 0)
    setPage(p)
    window.scrollTo(0, 0)
  }

  useEffect(() => {
    load(0).catch((e) => setError(e.message))
  }, [])

  const pages = Math.max(1, Math.ceil(total / PAGE))
  const go = (p: number) => load(p).catch((e) => setError(e.message))

  if (error) return <p className="error">{error}</p>
  if (!rows) return <p className="center">טוען…</p>

  return (
    <section>
      <div className="page-head">
        <h2>התחברויות</h2>
      </div>
      {rows.length === 0 ? (
        <p className="empty">עוד אין התחברויות רשומות</p>
      ) : (
        <div className="table-card">
          <table className="data">
            <thead>
              <tr>
                <th>מי</th>
                <th>תפקיד</th>
                <th>סוג</th>
                <th>תאריך ושעה</th>
                <th className="hide-sm">IP</th>
                <th className="hide-sm">דפדפן</th>
                <th className="hide-sm">מכשיר</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const { browser, device } = parseUA(r.user_agent)
                return (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.profiles ? r.profiles.full_name || r.profiles.username : '—'}</strong>
                      <div className="muted small show-sm" dir="ltr">
                        {r.ip ?? ''}
                      </div>
                      <div className="muted small show-sm">
                        {browser} · {device}
                      </div>
                    </td>
                    <td>{r.role && <span className={`role role-${r.role}`}>{roleLabel[r.role]}</span>}</td>
                    <td>{r.kind === 'visit' ? 'כניסה' : 'התחברות'}</td>
                    <td>{fmtDateTime(r.created_at)}</td>
                    <td className="hide-sm" dir="ltr">
                      {r.ip ?? '—'}
                    </td>
                    <td className="hide-sm">{browser}</td>
                    <td className="hide-sm">{device}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <p className="center-row row">
          <button className="secondary-light" disabled={page === 0} onClick={() => go(page - 1)}>
            → הקודם
          </button>
          <span className="pager-text">
            עמוד {page + 1} מתוך {pages} <small>({total} רשומות)</small>
          </span>
          <button className="secondary-light" disabled={page >= pages - 1} onClick={() => go(page + 1)}>
            הבא ←
          </button>
        </p>
      )}
    </section>
  )
}

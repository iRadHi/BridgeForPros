import { useEffect, useState, type FormEvent } from 'react'
import { supabase, type Profile, type Role } from '../lib/supabase'
import Modal from '../components/Modal'
import { useAuth } from '../lib/auth'

const roleLabel: Record<Role, string> = { admin: 'אדמין', coach: 'מאמן', player: 'שחקן' }

type Form = {
  id?: string
  username: string
  full_name: string
  email: string
  password: string
  role: Role
  coach_id: string
}
const emptyForm: Form = { username: '', full_name: '', email: '', password: '', role: 'player', coach_id: '' }

/** Call the user-management Edge Function and surface its error message. */
async function callUsers(body: object) {
  const { error } = await supabase!.functions.invoke('create-user', { body })
  if (error) {
    const res = await error.context?.json?.().catch(() => null)
    throw new Error(res?.error ?? error.message)
  }
}

export default function AdminUsers() {
  const { impersonate } = useAuth()
  const [users, setUsers] = useState<Profile[]>([])
  const [emails, setEmails] = useState<Map<string, string>>(new Map())
  const [form, setForm] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  // Password field stays read-only until the user focuses it, so the browser can't silently
  // autofill a saved password into it (which would overwrite the user's password on save).
  const [pwArmed, setPwArmed] = useState(false)

  const load = () =>
    supabase!
      .from('profiles')
      .select('*')
      .order('role')
      .order('full_name')
      .then(({ data }) => setUsers((data ?? []) as Profile[]))
      .then(() => supabase!.from('user_emails').select('user_id, email'))
      .then(({ data }) =>
        setEmails(new Map(((data ?? []) as { user_id: string; email: string }[]).map((r) => [r.user_id, r.email]))),
      )

  useEffect(() => {
    load()
  }, [])

  const coaches = users.filter((u) => u.role === 'coach')
  const nameOf = (id: string | null) => {
    const u = users.find((x) => x.id === id)
    return u ? u.full_name || u.username : '—'
  }

  const open = (u?: Profile) => {
    setError(null)
    setPwArmed(false)
    setForm(
      u
        ? {
            id: u.id,
            username: u.username,
            full_name: u.full_name,
            email: emails.get(u.id) ?? '',
            password: '',
            role: u.role,
            coach_id: u.coach_id ?? '',
          }
        : { ...emptyForm, coach_id: coaches.length === 1 ? coaches[0].id : '' },
    )
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!form) return
    setBusy(true)
    setError(null)
    try {
      await callUsers({ action: form.id ? 'update' : 'create', ...form })
      setMsg(form.id ? 'המשתמש עודכן' : 'המשתמש נוצר')
      setForm(null)
      load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (u: Profile) => {
    const extra = u.role === 'coach' ? '\nשימו לב: כל שיעורי הבית של המאמן יימחקו גם הם.' : ''
    if (!confirm(`למחוק את ${u.full_name || u.username}? אי אפשר לבטל.${extra}`)) return
    try {
      await callUsers({ action: 'delete', id: u.id })
      setMsg('המשתמש נמחק')
      load()
    } catch (err) {
      setMsg('שגיאה: ' + (err as Error).message)
    }
  }

  const isNew = !form?.id
  const valid = form && form.username && (isNew ? form.password.length >= 6 : !form.password || form.password.length >= 6)

  return (
    <section>
      <div className="page-head">
        <h2>משתמשים</h2>
        <button className="gold" onClick={() => open()}>
          + משתמש חדש
        </button>
      </div>
      {msg && <p className="flash">{msg}</p>}

      <div className="table-card">
        <table className="data">
          <thead>
            <tr>
              <th>שם</th>
              <th className="hide-sm">שם משתמש</th>
              <th>תפקיד</th>
              <th className="hide-sm">מאמן</th>
              <th className="hide-sm">אימייל</th>
              <th className="actions-col" />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <strong>{u.full_name || u.username}</strong>
                  <div className="muted small show-sm" dir="ltr">
                    {u.username}
                  </div>
                </td>
                <td className="hide-sm" dir="ltr">
                  {u.username}
                </td>
                <td>
                  <span className={`role role-${u.role}`}>{roleLabel[u.role]}</span>
                  {u.role === 'player' && <div className="muted small show-sm">{nameOf(u.coach_id)}</div>}
                </td>
                <td className="hide-sm">{u.role === 'player' ? nameOf(u.coach_id) : ''}</td>
                <td className="hide-sm muted small" dir="ltr">
                  {emails.get(u.id) ?? ''}
                </td>
                <td className="actions-col">
                  <button className="link" onClick={() => open(u)}>
                    עדכון
                  </button>
                  {u.role !== 'admin' && (
                    <button className="link" onClick={() => impersonate(u.id).catch((e) => alert((e as Error).message))}>
                      התחבר בתור
                    </button>
                  )}
                  {u.role !== 'admin' && (
                    <button className="link danger-link" onClick={() => remove(u)}>
                      מחיקה
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {form && (
        <Modal title={isNew ? 'משתמש חדש' : 'עדכון משתמש'} onClose={() => setForm(null)}>
          <form onSubmit={save} autoComplete="off">
            <label>
              שם מלא
              <input autoFocus value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </label>
            <label>
              שם משתמש (אנגלית, לכניסה)
              <input
                dir="ltr"
                name="bridge-username"
                autoComplete="off"
                autoCapitalize="none"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
              />
            </label>
            <label>
              אימייל (לשליחת הודעות בעתיד)
              <input
                dir="ltr"
                type="email"
                autoComplete="off"
                placeholder="name@example.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </label>
            <label>
              {isNew ? 'סיסמה (לפחות 6 תווים)' : 'סיסמה חדשה (להשאיר ריק כדי לא לשנות)'}
              <input
                dir="ltr"
                type="password"
                name="bridge-new-password"
                autoComplete="new-password"
                readOnly={!pwArmed}
                onFocus={() => setPwArmed(true)}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </label>
            {form.role !== 'admin' && (
              <div className="field">
                <span>תפקיד</span>
                <div className="segmented">
                  {(['player', 'coach'] as Role[]).map((r) => (
                    <button
                      type="button"
                      key={r}
                      className={form.role === r ? 'on' : ''}
                      onClick={() => setForm({ ...form, role: r })}
                    >
                      {roleLabel[r]}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {form.role === 'player' && (
              <label>
                מאמן
                <select value={form.coach_id} onChange={(e) => setForm({ ...form, coach_id: e.target.value })}>
                  <option value="">— ללא מאמן —</option>
                  {coaches.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name || c.username}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {error && <p className="error">{error}</p>}
            <div className="sheet-actions">
              <button type="button" className="secondary" onClick={() => setForm(null)}>
                ביטול
              </button>
              <button disabled={busy || !valid}>{busy ? 'שומר…' : isNew ? 'צור משתמש' : 'שמור'}</button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  )
}

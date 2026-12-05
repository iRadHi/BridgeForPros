import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'

/** Change password through the server (checks the current password and the last 3). */
export default function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setMsg(null)
    if (next !== confirmPw) return setMsg({ ok: false, text: 'הסיסמאות החדשות לא זהות' })
    setBusy(true)
    const { error } = await supabase!.rpc('change_my_password', { p_current: current, p_new: next })
    setBusy(false)
    if (error) return setMsg({ ok: false, text: error.message })
    setCurrent('')
    setNext('')
    setConfirmPw('')
    setMsg({ ok: true, text: 'הסיסמה עודכנה' })
    onDone?.()
  }

  return (
    <form className="card" onSubmit={submit} autoComplete="off">
      <h3>החלפת סיסמה</h3>
      <label>
        סיסמה נוכחית
        <input
          dir="ltr"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      </label>
      <label>
        סיסמה חדשה (לפחות 6 תווים, לא אחת מ-3 האחרונות)
        <input
          dir="ltr"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
      </label>
      <label>
        הסיסמה החדשה שוב
        <input
          dir="ltr"
          type="password"
          autoComplete="new-password"
          value={confirmPw}
          onChange={(e) => setConfirmPw(e.target.value)}
        />
      </label>
      {msg && <p className={msg.ok ? 'flash' : 'error'}>{msg.text}</p>}
      <button disabled={busy || !current || next.length < 6 || !confirmPw}>{busy ? 'מעדכן…' : 'החלף סיסמה'}</button>
    </form>
  )
}

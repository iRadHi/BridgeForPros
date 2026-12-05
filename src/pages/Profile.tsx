import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { supabase, usernameToEmail } from '../lib/supabase'
import { Snd, setSoundOn, soundOn } from '../lib/sound'
import { disablePush, enablePush, needsHomeScreen, pushEnabled, pushSupported } from '../lib/push'

const roleLabel = { admin: 'אדמין', coach: 'מאמן', player: 'שחקן' }

/** Each user edits their own name, contact email and password. Username and role stay admin-only. */
export default function Profile() {
  const { profile, reloadProfile } = useAuth()
  const p = profile!
  const [fullName, setFullName] = useState(p.full_name)
  const [email, setEmail] = useState('')
  const [savedEmail, setSavedEmail] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pwBusy, setPwBusy] = useState(false)
  const [sound, setSound] = useState(soundOn())
  const [push, setPush] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushMsg, setPushMsg] = useState<string | null>(null)

  useEffect(() => {
    pushEnabled().then(setPush)
  }, [])

  const togglePush = async (on: boolean) => {
    setPushBusy(true)
    setPushMsg(null)
    try {
      if (on) await enablePush()
      else await disablePush()
      setPush(on)
    } catch (e) {
      setPushMsg((e as Error).message)
    }
    setPushBusy(false)
  }

  useEffect(() => {
    supabase!
      .from('user_emails')
      .select('email')
      .eq('user_id', p.id)
      .maybeSingle()
      .then(({ data }) => {
        setEmail(data?.email ?? '')
        setSavedEmail(data?.email ?? '')
      })
  }, [p.id])

  const dirty = fullName !== p.full_name || email !== savedEmail

  const saveDetails = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const { error } = await supabase!.rpc('update_my_profile', {
      p_full_name: fullName,
      p_email: email,
    })
    if (error) setMsg({ ok: false, text: error.message })
    else {
      setSavedEmail(email.trim())
      setEmail(email.trim())
      await reloadProfile()
      setMsg({ ok: true, text: 'הפרטים נשמרו' })
    }
    setBusy(false)
  }

  const changePassword = async (e: FormEvent) => {
    e.preventDefault()
    setPwMsg(null)
    if (next !== confirmPw) return setPwMsg({ ok: false, text: 'הסיסמאות החדשות לא זהות' })
    setPwBusy(true)
    // Confirm the current password first, so an unattended open session can't change it.
    const check = await supabase!.auth.signInWithPassword({
      email: usernameToEmail(p.username),
      password: current,
    })
    if (check.error) {
      setPwMsg({ ok: false, text: 'הסיסמה הנוכחית שגויה' })
    } else {
      const { error } = await supabase!.auth.updateUser({ password: next })
      if (error) setPwMsg({ ok: false, text: error.message })
      else {
        setCurrent('')
        setNext('')
        setConfirmPw('')
        setPwMsg({ ok: true, text: 'הסיסמה עודכנה' })
      }
    }
    setPwBusy(false)
  }

  return (
    <section className="narrow">
      <h2>הפרופיל שלי</h2>

      <form className="card" onSubmit={saveDetails}>
        <h3>פרטים</h3>
        <p className="muted small">
          שם משתמש: <span dir="ltr">{p.username}</span> · {roleLabel[p.role]}
        </p>
        <label>
          שם מלא
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </label>
        <label>
          אימייל
          <input
            dir="ltr"
            type="email"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {msg && <p className={msg.ok ? 'flash' : 'error'}>{msg.text}</p>}
        <button disabled={busy || !dirty}>{busy ? 'שומר…' : 'שמור פרטים'}</button>
      </form>

      <div className="card">
        <h3>צלילים</h3>
        <label className="inline">
          <input
            type="checkbox"
            checked={sound}
            onChange={(e) => {
              setSoundOn(e.target.checked)
              setSound(e.target.checked)
              if (e.target.checked) Snd.correct()
            }}
          />
          צלילים בדירוג ובכוכבים (בטלפון הזה)
        </label>
      </div>

      <div className="card">
        <h3>התראות</h3>
        {!pushSupported() || needsHomeScreen() ? (
          <p className="muted small">
            {needsHomeScreen()
              ? 'באייפון: הוסיפו את האתר למסך הבית (שיתוף ← "הוספה למסך הבית"), פתחו אותו משם ואשרו כאן התראות.'
              : 'הדפדפן הזה לא תומך בהתראות.'}
          </p>
        ) : (
          <label className="inline">
            <input
              type="checkbox"
              checked={push}
              disabled={pushBusy}
              onChange={(e) => togglePush(e.target.checked)}
            />
            קבלת התראות (PUSH) במכשיר הזה
          </label>
        )}
        {pushMsg && <p className="error">{pushMsg}</p>}
      </div>

      <form className="card" onSubmit={changePassword} autoComplete="off">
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
          סיסמה חדשה (לפחות 6 תווים)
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
        {pwMsg && <p className={pwMsg.ok ? 'flash' : 'error'}>{pwMsg.text}</p>}
        <button disabled={pwBusy || !current || next.length < 6 || !confirmPw}>
          {pwBusy ? 'מעדכן…' : 'החלף סיסמה'}
        </button>
      </form>
    </section>
  )
}

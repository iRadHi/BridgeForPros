import { Link } from 'react-router-dom'
import InstallApp from '../components/InstallApp'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import ChangePasswordForm from '../components/ChangePasswordForm'
import { Snd, setSoundOn, soundOn } from '../lib/sound'
import { disablePush, enablePush, needsHomeScreen, pushEnabled, pushSupported } from '../lib/push'

const roleLabel = { admin: 'אדמין', coach: 'מאמן', player: 'שחקן' }

/** Each user edits their own name, contact email and password. Username and role stay admin-only. */
export default function Profile() {
  const { profile, reloadProfile, impersonator } = useAuth()
  const p = profile!
  const [fullName, setFullName] = useState(p.full_name)
  const [email, setEmail] = useState('')
  const [savedEmail, setSavedEmail] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const [sound, setSound] = useState(soundOn())
  const [push, setPush] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushMsg, setPushMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    pushEnabled().then(setPush)
  }, [])

  const testPush = async () => {
    setPushBusy(true)
    setPushMsg(null)
    const { data, error } = await supabase!.functions.invoke('send-push', { body: { test: true } })
    setPushBusy(false)
    if (error) return setPushMsg({ ok: false, text: 'שליחת הבדיקה נכשלה: ' + error.message })
    if (!data.devices)
      return setPushMsg({ ok: false, text: 'המכשיר לא רשום בשרת. בטלו את הסימון של "קבלת התראות" וסמנו שוב.' })
    if (!data.sent) return setPushMsg({ ok: false, text: 'השליחה נכשלה: ' + data.errors.join(', ') })
    setPushMsg({ ok: true, text: 'נשלחה התראת בדיקה – היא אמורה להופיע בטלפון תוך כמה שניות.' })
  }

  const togglePush = async (on: boolean) => {
    setPushBusy(true)
    setPushMsg(null)
    try {
      if (on) await enablePush()
      else await disablePush()
      setPush(on)
    } catch (e) {
      setPushMsg({ ok: false, text: (e as Error).message })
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

  return (
    <section className="narrow">
      <h2>הפרופיל שלי</h2>
      <div className="row profile-links">
        <InstallApp />
        {p.role === 'admin' && !impersonator && (
          <>
            <Link className="button secondary show-sm" to="/users">
              משתמשים
            </Link>
            <Link className="button secondary show-sm" to="/logins">
              התחברויות
            </Link>
          </>
        )}
      </div>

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

      {impersonator ? (
        <p className="muted small">במצב "התחבר בתור" אי אפשר לשנות התראות או סיסמה של המשתמש.</p>
      ) : (
        <>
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
            {push && (
              <button type="button" className="secondary" onClick={testPush} disabled={pushBusy}>
                שלח התראת בדיקה
              </button>
            )}
            {pushMsg && <p className={pushMsg.ok ? 'flash' : 'error push-error'}>{pushMsg.text}</p>}
          </div>

          <ChangePasswordForm onDone={reloadProfile} />
        </>
      )}
    </section>
  )
}

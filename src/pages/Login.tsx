import { useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'

export default function Login() {
  const { signIn } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(await signIn(username, password))
    setBusy(false)
  }

  return (
    <form className="card login" onSubmit={submit}>
      <div className="suits">
        ♠<span className="r">♥</span>
        <span className="r">♦</span>♣
      </div>
      <h1 dir="ltr">Bridge For Pros</h1>
      <label>
        שם משתמש
        <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" dir="ltr" />
      </label>
      <label>
        סיסמה
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          dir="ltr"
        />
      </label>
      {error && <p className="error">{error}</p>}
      <button disabled={busy || !username || !password}>כניסה</button>
    </form>
  )
}

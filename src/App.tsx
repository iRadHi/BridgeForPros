import { useState } from 'react'
import { HashRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { supabase } from './lib/supabase'
import { AuthProvider, useAuth } from './lib/auth'
import Login from './pages/Login'
import SetupNeeded from './pages/SetupNeeded'
import PlayerHome from './pages/PlayerHome'
import CoachHome from './pages/CoachHome'
import AdminUsers from './pages/AdminUsers'
import HomeworkEditor from './pages/HomeworkEditor'
import GradePlayer from './pages/GradePlayer'
import PlayerHomework from './pages/PlayerHomework'
import Submissions from './pages/Submissions'
import Dashboard from './pages/Dashboard'
import Profile from './pages/Profile'
import AdminLogins from './pages/AdminLogins'
import ChangePasswordForm from './components/ChangePasswordForm'
import PushPrompt from './components/PushPrompt'

/** A password lasts 6 months; null = initial / admin-set password, change now. */
const passwordExpired = (changedAt: string | null) => {
  if (!changedAt) return true
  const limit = new Date(changedAt)
  limit.setMonth(limit.getMonth() + 6)
  return limit < new Date()
}

const roleLabel = { admin: 'אדמין', coach: 'מאמן', player: 'שחקן' }

function Shell() {
  const { loading, session, profile, signOut, reloadProfile } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)

  if (loading) return <div className="center">טוען…</div>
  if (!session) return <Login />
  if (!profile) return <div className="center">לא נמצא פרופיל למשתמש הזה.</div>

  if (passwordExpired(profile.password_changed_at))
    return (
      <main>
        <section className="narrow">
          <h2>יש להחליף סיסמה</h2>
          <p className="muted">
            {profile.password_changed_at
              ? 'עברו 6 חודשים מאז החלפת הסיסמה האחרונה. בחרו סיסמה חדשה כדי להמשיך.'
              : 'זו הכניסה הראשונה עם סיסמה זמנית. בחרו סיסמה חדשה כדי להמשיך.'}
          </p>
          <ChangePasswordForm onDone={reloadProfile} />
          <button className="link" onClick={signOut}>
            יציאה
          </button>
        </section>
      </main>
    )

  const staff = profile.role !== 'player'

  return (
    <>
      <header className="topbar">
        <span className="brand">
          <span className="g">♠</span>
          <span className="r">♥</span> <span dir="ltr">Bridge For Pros</span> <span className="r">♦</span>
          <span className="g">♣</span>
        </span>
        <button
          className={menuOpen ? 'menu-btn open' : 'menu-btn'}
          aria-label={menuOpen ? 'סגור תפריט' : 'פתח תפריט'}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <i />
          <i />
          <i />
        </button>
        <div className={menuOpen ? 'drawer-backdrop open' : 'drawer-backdrop'} onClick={() => setMenuOpen(false)} />
        <nav className={menuOpen ? 'open' : ''} onClick={() => setMenuOpen(false)}>
          <NavLink to="/" end>
            <span className="nav-suit">♣</span>לוח בקרה
          </NavLink>
          <NavLink to="/hw" end>
            <span className="nav-suit">♠</span>שיעורים
          </NavLink>
          {profile.role === 'admin' && (
            <NavLink to="/users">
              <span className="nav-suit r">♥</span>משתמשים
            </NavLink>
          )}
          {profile.role === 'admin' && (
            <NavLink to="/logins">
              <span className="nav-suit">♣</span>התחברויות
            </NavLink>
          )}
          <NavLink to="/profile">
            <span className="nav-suit r">♦</span>פרופיל
          </NavLink>
          <span className="user">
            {profile.full_name || profile.username} · {roleLabel[profile.role]}
            <button className="link" onClick={signOut}>
              יציאה
            </button>
          </span>
        </nav>
      </header>
      {profile.role === 'player' && <PushPrompt />}
      <main>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/hw" element={staff ? <CoachHome /> : <PlayerHome />} />
          <Route path="/profile" element={<Profile />} />
          {staff && <Route path="/hw/new" element={<HomeworkEditor />} />}
          {staff && <Route path="/hw/:id/edit" element={<HomeworkEditor />} />}
          {staff && <Route path="/hw/:id/grade/:playerId" element={<GradePlayer />} />}
          {staff && <Route path="/hw/:id/submissions" element={<Submissions />} />}
          {!staff && <Route path="/hw/:id" element={<PlayerHomework />} />}
          {profile.role === 'admin' && <Route path="/users" element={<AdminUsers />} />}
          {profile.role === 'admin' && <Route path="/logins" element={<AdminLogins />} />}
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </>
  )
}

export default function App() {
  return (
    <HashRouter>
      {supabase ? (
        <AuthProvider>
          <Shell />
        </AuthProvider>
      ) : (
        <SetupNeeded />
      )}
    </HashRouter>
  )
}

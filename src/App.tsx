import { Suspense, lazy } from 'react'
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
import Matches, { MatchBadge } from './pages/Matches'
import MatchPage from './pages/Match'
import MatchTablePage, { OpenTable } from './pages/MatchTable'
import ChangePasswordForm from './components/ChangePasswordForm'
import PushPrompt from './components/PushPrompt'
import UpdateBanner from './components/UpdateBanner'
import Icon from './components/Icon'
import MoreMenu from './components/MoreMenu'
import { ChatButton, ChatLink, ChatPanel, ChatToast } from './components/Chat'
import { ChatProvider } from './lib/chat'

/** Admin only for now, so nobody else downloads it. */
const DoubleDummy = lazy(() => import('./pages/DoubleDummy'))

/** A password lasts 6 months; null = initial / admin-set password, change now. */
const passwordExpired = (changedAt: string | null) => {
  if (!changedAt) return true
  const limit = new Date(changedAt)
  limit.setMonth(limit.getMonth() + 6)
  return limit < new Date()
}

const roleLabel = { admin: 'אדמין', coach: 'מאמן', player: 'שחקן' }

function Shell() {
  const { loading, session, profile, signOut, reloadProfile, impersonator, stopImpersonating } = useAuth()

  if (loading) return <div className="center">טוען…</div>
  if (!session) return <Login />
  if (!profile) return <div className="center">לא נמצא פרופיל למשתמש הזה.</div>

  if (!impersonator && passwordExpired(profile.password_changed_at))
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
  const profileLink = (
    <NavLink to="/profile">
      <Icon name="solo" />
      פרופיל
    </NavLink>
  )

  return (
    <>
      {impersonator && (
        <div className="impersonate-bar">
          מחובר/ת בתור <strong>{profile.full_name || profile.username}</strong> ({roleLabel[profile.role]})
          <button className="link" onClick={stopImpersonating}>
            חזרה ל{impersonator}
          </button>
        </div>
      )}
      <header className="topbar">
        <span className="brand" dir="ltr">
          Bridge For Pros
        </span>
        <nav>
          <NavLink to="/" end>
            <Icon name="home" />
            לוח בקרה
          </NavLink>
          <NavLink to="/hw">
            <Icon name="book" />
            שיעורים
          </NavLink>
          <NavLink to="/matches">
            <Icon name="cards" />
            מאצ'ים
            <MatchBadge />
          </NavLink>
          <ChatButton />
          {profile.role === 'admin' ? (
            <MoreMenu paths={['/dd', '/users', '/logins', '/profile']}>
              <NavLink to="/dd">
                <Icon name="dd" />
                <span dir="ltr">DoubleDummy</span>
              </NavLink>
              <NavLink to="/users">
                <Icon name="online" />
                משתמשים
              </NavLink>
              <NavLink to="/logins">
                <Icon name="login" />
                התחברויות
              </NavLink>
              {profileLink}
            </MoreMenu>
          ) : (
            profileLink
          )}
        </nav>
        <span className="user">
          <span className="hide-sm">
            {profile.full_name || profile.username} · {roleLabel[profile.role]}
          </span>
          <button className="link" onClick={signOut}>
            יציאה
          </button>
        </span>
      </header>
      <ChatPanel />
      <ChatToast />
      {profile.role !== 'admin' && !impersonator && <PushPrompt />}
      <main>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/hw" element={staff ? <CoachHome /> : <PlayerHome />} />
          <Route path="/matches" element={<Matches />} />
          <Route path="/matches/table/:id" element={<MatchTablePage />} />
          <Route path="/matches/:id" element={<MatchPage />} />
          <Route path="/matches/:id/play/:n" element={<OpenTable />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/chat/:id" element={<ChatLink />} />
          {staff && <Route path="/hw/new" element={<HomeworkEditor />} />}
          {staff && <Route path="/hw/:id/edit" element={<HomeworkEditor />} />}
          {staff && <Route path="/hw/:id/grade/:playerId" element={<GradePlayer />} />}
          {staff && <Route path="/hw/:id/submissions" element={<Submissions />} />}
          {!staff && <Route path="/hw/:id" element={<PlayerHomework />} />}
          {profile.role === 'admin' && <Route path="/users" element={<AdminUsers />} />}
          {profile.role === 'admin' && <Route path="/logins" element={<AdminLogins />} />}
          {profile.role === 'admin' && (
            <Route
              path="/dd/:id?"
              element={
                <Suspense fallback={<div className="center">טוען…</div>}>
                  <DoubleDummy />
                </Suspense>
              }
            />
          )}
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </>
  )
}

export default function App() {
  return (
    <HashRouter>
      <UpdateBanner />
      {supabase ? (
        <AuthProvider>
          <ChatProvider>
            <Shell />
          </ChatProvider>
        </AuthProvider>
      ) : (
        <SetupNeeded />
      )}
    </HashRouter>
  )
}

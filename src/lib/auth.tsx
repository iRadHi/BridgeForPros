import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, usernameToEmail, type Profile } from './supabase'

interface AuthState {
  loading: boolean
  session: Session | null
  profile: Profile | null
  signIn: (username: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
  reloadProfile: () => Promise<void>
  /** Set while an admin is logged in as someone else: the admin's name. */
  impersonator: string | null
  impersonate: (userId: string) => Promise<void>
  stopImpersonating: () => Promise<void>
}

// The admin's own session, kept aside while they are logged in as another user.
const ADMIN_KEY = 'impersonator'
type Saved = { name: string; access_token: string; refresh_token: string }
const saved = (): Saved | null => JSON.parse(localStorage.getItem(ADMIN_KEY) ?? 'null')

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [impersonator, setImpersonator] = useState(saved()?.name ?? null)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  // Supabase hands us a new session object on every token refresh (e.g. when the tab regains focus).
  // Reload the profile only when the signed-in user actually changes, so the page isn't torn down
  // and unsaved typing isn't lost.
  const userId = session?.user.id

  useEffect(() => {
    if (!supabase) return
    if (!userId) {
      setProfile(null)
      setLoading(false)
      return
    }
    setLoading(true)
    supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single()
      .then(({ data }) => {
        setProfile(data as Profile | null)
        setLoading(false)
      })
  }, [userId])

  // Log this app open in the admin's login history (the server keeps at most one row per 30 min).
  // Not while an admin is "logged in as" someone – that isn't the user's own visit.
  useEffect(() => {
    if (!supabase || !userId || saved()) return
    supabase.rpc('log_visit').then(() => {})
  }, [userId])

  const signIn = async (username: string, password: string) => {
    const { error } = await supabase!.auth.signInWithPassword({ email: usernameToEmail(username), password })
    return error ? 'שם משתמש או סיסמה שגויים' : null
  }

  // Refresh the profile in place (no loading screen), e.g. after the user edits their name.
  const reloadProfile = async () => {
    if (!userId) return
    const { data } = await supabase!.from('profiles').select('*').eq('id', userId).single()
    if (data) setProfile(data as Profile)
  }

  const impersonate = async (id: string) => {
    const { data: cur } = await supabase!.auth.getSession()
    if (!cur.session || !profile) return
    const { data, error } = await supabase!.functions.invoke('create-user', {
      body: { action: 'impersonate', id },
    })
    if (error) {
      const res = await error.context?.json?.().catch(() => null)
      throw new Error(res?.error ?? error.message)
    }
    const admin: Saved = {
      name: profile.full_name || profile.username,
      access_token: cur.session.access_token,
      refresh_token: cur.session.refresh_token,
    }
    localStorage.setItem(ADMIN_KEY, JSON.stringify(admin))
    setImpersonator(admin.name)
    window.location.hash = '#/'
    await supabase!.auth.setSession(data)
  }

  const stopImpersonating = async () => {
    const admin = saved()
    if (!admin) return
    const { data: cur } = await supabase!.auth.getSession()
    localStorage.removeItem(ADMIN_KEY)
    setImpersonator(null)
    window.location.hash = '#/users'
    const { error } = await supabase!.auth.setSession(admin)
    if (error) await supabase!.auth.signOut({ scope: 'local' })
    // End the borrowed session on the server (only that one – the user's own devices stay logged in).
    if (cur.session)
      await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/logout?scope=local`, {
        method: 'POST',
        headers: {
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${cur.session.access_token}`,
        },
      }).catch(() => {})
  }

  const signOut = async () => {
    // Never a global sign-out of the impersonated user – just go back to the admin.
    if (saved()) return stopImpersonating()
    await supabase!.auth.signOut()
  }


  return (
    <AuthContext.Provider
      value={{ loading, session, profile, signIn, signOut, reloadProfile, impersonator, impersonate, stopImpersonating }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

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
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)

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

  const signOut = async () => {
    await supabase!.auth.signOut()
  }

  return (
    <AuthContext.Provider value={{ loading, session, profile, signIn, signOut, reloadProfile }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

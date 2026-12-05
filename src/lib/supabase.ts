import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

// null until .env.local is filled in – the app shows a setup screen instead
export const supabase: SupabaseClient | null =
  url && key && !url.includes('YOUR-PROJECT') ? createClient(url, key) : null

// Users log in with a username; Supabase Auth needs an email, so we map it.
export const usernameToEmail = (username: string) => {
  const u = username.trim().toLowerCase()
  return u.includes('@') ? u : `${u}@bridge.local`
}

export type Role = 'admin' | 'coach' | 'player'

export interface Profile {
  id: string
  username: string
  full_name: string
  role: Role
  coach_id: string | null
  /** null = must change now (initial / admin-set password) */
  password_changed_at: string | null
}

// Supabase Edge Function: create / update / delete a user.
// body.action: 'create' (default) | 'update' | 'delete'. Optional body.email = contact email.
// Create: admin may create any role; a coach may only create players attached to themself.
// Update / delete: admin only.
// Deploy:  supabase functions deploy create-user
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  const url = Deno.env.get('SUPABASE_URL')!
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  // Who is calling?
  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
  const { data: caller } = await admin.auth.getUser(token)
  if (!caller.user) return json({ error: 'לא מחובר' }, 401)
  const { data: me, error: meError } = await admin.from('profiles').select('role').eq('id', caller.user.id).single()
  if (meError) return json({ error: meError.message }, 500)

  const body = await req.json()
  const action = body.action ?? 'create'
  const username = body.username ? String(body.username).trim().toLowerCase() : ''
  const { password, full_name, role, coach_id } = body
  const email = body.email ? String(body.email).trim().toLowerCase() : ''
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'כתובת האימייל לא תקינה' }, 400)

  // Contact email lives in its own table (readable only by admin + the user).
  const saveEmail = async (userId: string) => {
    const { error } = email
      ? await admin.from('user_emails').upsert({ user_id: userId, email })
      : await admin.from('user_emails').delete().eq('user_id', userId)
    return error
  }

  if (action === 'update' || action === 'delete') {
    if (me?.role !== 'admin') return json({ error: 'אין הרשאה' }, 403)
    if (!body.id) return json({ error: 'חסר מזהה משתמש' }, 400)

    if (action === 'delete') {
      if (body.id === caller.user.id) return json({ error: 'אי אפשר למחוק את עצמך' }, 400)
      const { error } = await admin.auth.admin.deleteUser(body.id)
      if (error) return json({ error: error.message }, 400)
      return json({ ok: true })
    }

    const { data: target } = await admin.from('profiles').select('role').eq('id', body.id).single()
    if (!target) return json({ error: 'משתמש לא נמצא' }, 404)
    const authPatch: { email?: string; password?: string } = {}
    if (username) authPatch.email = `${username}@bridge.local`
    if (password) authPatch.password = password
    if (Object.keys(authPatch).length) {
      const { error } = await admin.auth.admin.updateUserById(body.id, authPatch)
      if (error) return json({ error: error.message }, 400)
    }
    // An admin stays admin; others may switch between coach and player.
    const newRole = target.role === 'admin' ? 'admin' : role
    if (!['admin', 'coach', 'player'].includes(newRole)) return json({ error: 'תפקיד לא תקין' }, 400)
    const { error } = await admin
      .from('profiles')
      .update({
        ...(username ? { username } : {}),
        full_name: full_name ?? '',
        role: newRole,
        coach_id: newRole === 'player' ? coach_id || null : null,
      })
      .eq('id', body.id)
    if (error) return json({ error: error.message }, 400)
    const emailError = await saveEmail(body.id)
    if (emailError) return json({ error: emailError.message }, 500)
    return json({ ok: true })
  }

  if (!username || !password || !['coach', 'player'].includes(role)) {
    return json({ error: 'חסרים פרטים' }, 400)
  }

  let coach: string | null = coach_id || null
  if (me?.role === 'coach') {
    if (role !== 'player') return json({ error: 'מאמן יכול ליצור רק שחקנים' }, 403)
    coach = caller.user.id
  } else if (me?.role !== 'admin') {
    return json({ error: 'אין הרשאה' }, 403)
  }

  const { data, error } = await admin.auth.admin.createUser({
    email: `${username}@bridge.local`,
    password,
    email_confirm: true,
    user_metadata: { username, full_name },
  })
  if (error) return json({ error: error.message }, 400)
  // The signup trigger always creates a plain player; set the real role and coach here.
  const { error: roleError } = await admin
    .from('profiles')
    .update({ role, coach_id: role === 'player' ? coach : null })
    .eq('id', data.user.id)
  if (roleError) return json({ error: roleError.message }, 500)
  const emailError = await saveEmail(data.user.id)
  if (emailError) return json({ error: emailError.message }, 500)
  return json({ id: data.user.id })
})

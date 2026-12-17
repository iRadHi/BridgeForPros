// Supabase Edge Function: push "homework published" to the homework's assigned players.
// body: { homework_id }. Caller must be the homework's coach or an admin; the homework must be published.
// body: { test: true } → a test notification to the caller's own devices only.
// body: { chat_message_id } → a chat message, to the recipient's devices, unless they are looking at
//   the app right now (chat_status.focused_until). Caller must be the sender; once per message.
// Sends once per homework (homeworks.push_sent_at). Dead subscriptions (404/410) are removed.
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (see .env.local), optional VAPID_SUBJECT.
// Deploy:  npx supabase functions deploy send-push --project-ref <ref>
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') ?? 'https://iradhi.github.io/BridgeForPros/',
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
)

type Sub = { endpoint: string; p256dh: string; auth: string }

/** Send one payload to each subscription; drop the ones the push service says are gone. */
async function sendAll(admin: ReturnType<typeof createClient>, subs: Sub[], payload: string) {
  let sent = 0
  const errors: string[] = []
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          TTL: 60 * 60 * 24 * 3,
        })
        sent++
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode
        if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
        else console.error('push failed', code, (e as Error).message)
        errors.push(`${code ?? ''} ${(e as Error).message}`.trim())
      }
    }),
  )
  return { sent, devices: subs.length, errors }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
  const { data: caller } = await admin.auth.getUser(token)
  if (!caller.user) return json({ error: 'לא מחובר' }, 401)

  const { homework_id, test, chat_message_id } = await req.json()

  if (chat_message_id) {
    const { data: m } = await admin
      .from('chat_messages')
      .select('id, sender_id, recipient_id, body, created_at, push_sent_at, deleted_at')
      .eq('id', chat_message_id)
      .single()
    if (!m || m.sender_id !== caller.user.id) return json({ error: 'אין הרשאה' }, 403)
    if (m.push_sent_at || m.deleted_at || Date.now() - new Date(m.created_at).getTime() > 2 * 60 * 1000)
      return json({ sent: 0, already: true })

    const { data: st } = await admin
      .from('chat_status')
      .select('focused_until')
      .eq('user_id', m.recipient_id)
      .maybeSingle()
    if (st?.focused_until && new Date(st.focused_until) > new Date()) return json({ sent: 0, focused: true })

    const { data: claimed } = await admin
      .from('chat_messages')
      .update({ push_sent_at: new Date().toISOString() })
      .eq('id', m.id)
      .is('push_sent_at', null)
      .select('id')
    if (!claimed?.length) return json({ sent: 0, already: true })

    const { data: sender } = await admin.from('profiles').select('full_name, username').eq('id', m.sender_id).single()
    const { data: subs } = await admin
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth')
      .eq('user_id', m.recipient_id)
    // Drop the WhatsApp-style marks (*bold* _italic_ ~strike~ `code`) for the notification text.
    const text = m.body.replace(/```|[*_~`]/g, '').replace(/\s+/g, ' ').trim()
    const payload = JSON.stringify({
      title: `💬 ${sender?.full_name || sender?.username || 'הודעה חדשה'}`,
      body: text.length > 140 ? text.slice(0, 140) + '…' : text,
      url: `#/chat/${m.sender_id}`,
      tag: `chat-${m.sender_id}`,
    })
    return json(await sendAll(admin, subs ?? [], payload))
  }

  if (test) {
    const { data: subs } = await admin
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth')
      .eq('user_id', caller.user.id)
    const payload = JSON.stringify({ title: 'התראת בדיקה', body: 'ההתראות עובדות 👍', url: '#/profile' })
    return json(await sendAll(admin, subs ?? [], payload))
  }

  const { data: hw } = await admin
    .from('homeworks')
    .select('id, coach_id, title, due_date, published, push_sent_at')
    .eq('id', homework_id)
    .single()
  if (!hw) return json({ error: 'שיעור לא נמצא' }, 404)
  if (hw.coach_id !== caller.user.id) {
    const { data: me } = await admin.from('profiles').select('role').eq('id', caller.user.id).single()
    if (me?.role !== 'admin') return json({ error: 'אין הרשאה' }, 403)
  }
  if (!hw.published) return json({ error: 'השיעור לא פורסם' }, 400)
  if (hw.push_sent_at) return json({ sent: 0, already: true })

  // Claim the send first, so two quick saves can't both send.
  const { data: claimed } = await admin
    .from('homeworks')
    .update({ push_sent_at: new Date().toISOString() })
    .eq('id', hw.id)
    .is('push_sent_at', null)
    .select('id')
  if (!claimed?.length) return json({ sent: 0, already: true })

  const { data: hp } = await admin.from('homework_players').select('player_id').eq('homework_id', hw.id)
  const ids = (hp ?? []).map((r) => r.player_id)
  const { data: subs } = ids.length
    ? await admin.from('push_subscriptions').select('endpoint, p256dh, auth').in('user_id', ids)
    : { data: [] }

  const due = hw.due_date ? hw.due_date.split('-').reverse().join('/') : ''
  const payload = JSON.stringify({
    title: 'פורסמו שיעורי בית',
    body: due ? `${hw.title} · להגשה עד ${due}` : hw.title,
    url: `#/hw/${hw.id}`,
  })

  return json(await sendAll(admin, subs ?? [], payload))
})

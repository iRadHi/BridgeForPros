import { supabase } from './supabase'

// Public half of the VAPID key pair (the private half stays on the server that will send pushes).
const VAPID_PUBLIC_KEY = 'BMWg7Wg_x3m3HgW3bpHNO6nYF6WGkuBJCcZSxNYYc7gqDoqpaMmv7sI0qInTP0OdZt9I9c0GzPT26cJ43MCBjhM'

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** iPhone allows push only for an app added to the home screen. */
export const needsHomeScreen = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches

const PUSH_SERVICE_HELP = `הטלפון לא הצליח להירשם לשירות ההתראות. בדרך כלל זה חסימה בטלפון, לא באתר. נסו לפי הסדר:
1. חנות Play ← תמונת הפרופיל ← ניהול אפליקציות ומכשיר ← עדכן הכל. אחר כך הפעילו מחדש את הטלפון.
2. הגדרות ← אפליקציות ← ניהול אפליקציות ← שירותי Google Play (או Google Play Services): הפעילו "הפעלה אוטומטית", ב"חיסכון בסוללה" בחרו "ללא הגבלות", וב"שימוש בנתונים" הפעילו "נתוני רקע".
3. אותו הדבר עבור Chrome, וגם ב"התראות" ודאו שהן מותרות.
4. הגדרות ← חיבור ושיתוף ← DNS פרטי: "כבוי" או "אוטומטי". כבו VPN או חוסם פרסומות, ואל תשתמשו בגלישה בסתר.
5. חזרו לפרופיל ← התראות וסמנו שוב "קבלת התראות".
(שמות התפריטים עשויים להשתנות מעט בין טלפונים – אפשר להשתמש בחיפוש בהגדרות.)
אם זה עדיין לא עובד – ייתכן שבטלפון אין שירותי Google מלאים, ואז אפשר להשתמש בתזכורות ביומן.`

const registration = () => navigator.serviceWorker.register('./sw.js')

const toBytes = (b64url: string) => {
  const b64 = (b64url + '='.repeat((4 - (b64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

/** Is this device currently subscribed? */
export async function pushEnabled() {
  if (!pushSupported() || Notification.permission !== 'granted') return false
  const reg = await navigator.serviceWorker.getRegistration('./')
  return !!(await reg?.pushManager.getSubscription())
}

/** Ask permission, subscribe this device and save the subscription for the current user. */
export async function enablePush() {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('ההרשאה להתראות נדחתה')
  const reg = await registration()
  await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  try {
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(VAPID_PUBLIC_KEY) })
  } catch (e) {
    // "Registration failed - push service error": the browser can't reach the phone's push service.
    throw new Error(`${PUSH_SERVICE_HELP}\n\n(${(e as Error).message})`)
  }
  const j = sub.toJSON()
  const { error } = await supabase!.from('push_subscriptions').upsert(
    { endpoint: sub.endpoint, p256dh: j.keys!.p256dh, auth: j.keys!.auth, user_agent: navigator.userAgent },
    { onConflict: 'endpoint' },
  )
  if (error) throw new Error(error.message)
}

/** Unsubscribe this device and forget it. */
export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration('./')
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await supabase!.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}

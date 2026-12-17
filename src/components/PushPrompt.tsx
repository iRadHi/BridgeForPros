import { useEffect, useState } from 'react'
import Modal from './Modal'
import { enablePush, needsHomeScreen, pushEnabled, pushSupported } from '../lib/push'

const KEY = 'pushAskedAt'
const WEEK = 7 * 24 * 60 * 60 * 1000

/** Once a week at most: ask a player or coach without an active push subscription (on this device) to allow notifications. */
export default function PushPrompt() {
  const [show, setShow] = useState<'ask' | 'homescreen' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      if (needsHomeScreen()) {
        if (Date.now() - Number(localStorage.getItem(KEY) ?? 0) < WEEK) return
        localStorage.setItem(KEY, String(Date.now()))
        return setShow('homescreen')
      }
      if (!pushSupported() || Notification.permission === 'denied') return
      // Already subscribed: re-save quietly so the server copy stays current.
      if (await pushEnabled()) return void enablePush().catch(() => {})
      if (Date.now() - Number(localStorage.getItem(KEY) ?? 0) < WEEK) return
      localStorage.setItem(KEY, String(Date.now()))
      setShow('ask')
    })()
  }, [])

  if (!show) return null
  const close = () => setShow(null)
  const allow = async () => {
    setBusy(true)
    setError(null)
    try {
      await enablePush()
      close()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }

  return (
    <Modal title="התראות" onClose={close}>
      {show === 'homescreen' ? (
        <p>
          כדי לקבל התראות באייפון (הודעות בצ'אט ושיעורי בית): הוסיפו את האתר למסך הבית (שיתוף ← "הוספה למסך הבית"), פתחו אותו משם
          ואשרו התראות.
        </p>
      ) : (
        <>
          <p>רוצים לקבל התראות על הודעות בצ'אט, שיעורי בית חדשים ותזכורות להגשה?</p>
          {error && <p className="error push-error">{error}</p>}
          <div className="row">
            <button onClick={allow} disabled={busy}>
              {busy ? 'רגע…' : 'כן, אשר התראות'}
            </button>
            <button className="secondary" onClick={close}>
              לא עכשיו
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}

import { useEffect, useState } from 'react'

declare const __BUILD_ID__: string

const CHECK_EVERY = 5 * 60 * 1000

/** Shows a "new version – tap to update" bar when a newer build was deployed than the one running. */
export default function UpdateBanner() {
  const [newId, setNewId] = useState<string | null>(null)

  useEffect(() => {
    const check = async () => {
      try {
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
        const { id } = await res.json()
        if (id && id !== __BUILD_ID__) setNewId(id)
      } catch {
        // offline / dev server (no version.json) – try again later
      }
    }
    check()
    const timer = setInterval(check, CHECK_EVERY)
    const onVisible = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  if (!newId) return null
  // A new ?v= makes the browser fetch index.html fresh instead of a cached copy; the #route is kept.
  const update = () => location.replace(`${location.pathname}?v=${newId}${location.hash}`)

  return (
    <button className="update-banner" onClick={update}>
      יש גרסה חדשה של האתר – לחצו כאן לעדכון
    </button>
  )
}

// "Install the app" (add to home screen). Chrome/Android hands us an install prompt we can show on demand;
// iPhone has no such API, so there we show instructions instead.

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

let deferred: InstallPrompt | null = null

// Chrome fires this early, once the app is installable – keep it for the menu item.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  deferred = e as InstallPrompt
})
window.addEventListener('appinstalled', () => (deferred = null))

/** Already running as an installed app (opened from the home screen). */
export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)

/** Show the browser's own install dialog. false = not available here (show instructions instead). */
export async function promptInstall() {
  if (!deferred) return false
  const e = deferred
  deferred = null
  await e.prompt()
  await e.userChoice
  return true
}

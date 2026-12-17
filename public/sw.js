// Service worker: shows push notifications and opens the app when one is tapped.
// Payload (JSON, all optional): { "title": "...", "body": "...", "url": "#/hw/<id>", "tag": "..." }
// A tag (e.g. one per chat sender) replaces that sender's previous notification instead of piling up.

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Bridge For Pros', {
      body: data.body || '',
      icon: './icon-192.png',
      dir: 'rtl',
      lang: 'he',
      data: { url: data.url || './' },
      ...(data.tag ? { tag: data.tag, renotify: true } : {}),
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data.url, self.registration.scope).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.registration.scope))
      if (open) return open.navigate(url).then((c) => (c || open).focus())
      return self.clients.openWindow(url)
    }),
  )
})

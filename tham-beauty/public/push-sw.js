// Chargé par le service worker principal : affiche une notification quand le serveur réveille le téléphone (app fermée).
const hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('')
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let d = { title: 'THAM BEAUTY', body: 'Nouvelle alerte. Ouvrez l’application.', url: './' }
    try {
      const sub = await self.registration.pushManager.getSubscription()
      if (sub) {
        const r = await fetch('push/latest.php?e=' + (await hex(sub.endpoint)), { cache: 'no-store' })
        if (r.ok) d = Object.assign(d, await r.json())
      }
    } catch (_) { /* notification générique */ }
    await self.registration.showNotification(d.title, { body: d.body, icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag || 'tb-sale', renotify: true, vibrate: [120, 60, 120], timestamp: Date.now(), data: { url: d.url || './' } })
  })())
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) { if ('focus' in c) { try { await c.navigate(url) } catch (_) { /* rien */ } return c.focus() } }
    return self.clients.openWindow(url)
  })())
})

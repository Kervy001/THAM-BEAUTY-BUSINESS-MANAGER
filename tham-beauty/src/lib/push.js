// Notifications push même quand l'application est fermée (serveur PHP sur Hostinger : dossier /push/).
export const VAPID_PUBLIC = 'BPzkywvCEAfgSUW_UCGQLPGd0k3kOdGWgkGzU2Zj2mi_dyL4F2kYU5iz7M9WlxDkN368Bpu-f7wzZuFRh6jH3Ig'
const base = () => new URL('push/', location.href.split('#')[0]).href
export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const toKey = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0))

async function post(file, authUser, extra) {
  const idToken = await authUser.getIdToken()
  const r = await fetch(base() + file, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken, ...extra }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Serveur push indisponible (' + r.status + ')')
  return j
}

export async function pushIsOn() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return false
    const reg = await navigator.serviceWorker.ready
    return !!(await reg.pushManager.getSubscription())
  } catch { return false }
}

export async function enablePush(authUser) {
  if (!pushSupported()) throw new Error('Ce navigateur ne gère pas le push. Sur iPhone : installez d’abord l’app sur l’écran d’accueil (Partager → Sur l’écran d’accueil).')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Notifications refusées dans le navigateur.')
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(VAPID_PUBLIC) })
  await post('subscribe.php', authUser, { subscription: sub.toJSON() })
  return true
}

export async function disablePush(authUser) {
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.getSubscription()
  if (!sub) return
  await post('subscribe.php', authUser, { action: 'unsubscribe', subscription: sub.toJSON() }).catch(() => {})
  await sub.unsubscribe()
}

// Appelé par le vendeur après une vente : les administrateurs reçoivent l'alerte, même application fermée
export function pushSale(authUser, saleId, total, locationName = '') {
  if (!authUser?.getIdToken) return Promise.resolve()
  return post('notify.php', authUser, { kind: 'sale', saleId, total: Math.round((Number(total) || 0) * 100) / 100, locationName }).catch(() => {})
}

// Appelé par le livreur après sa confirmation (au mieux : si le téléphone est hors ligne, l'alerte dans l'appli reste le filet de sécurité)
export function pushDelivery(authUser, saleId) {
  if (!authUser?.getIdToken) return Promise.resolve()
  return post('notify.php', authUser, { saleId }).catch(() => {})
}

// Appelé par le vendeur quand une vente est attribuée à un livreur : son téléphone sonne même application fermée
export function pushAssign(authUser, saleId) {
  if (!authUser?.getIdToken) return Promise.resolve()
  return post('notify.php', authUser, { kind: 'assign', saleId }).catch(() => {})
}

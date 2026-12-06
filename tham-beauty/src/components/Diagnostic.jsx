import { useState } from 'react'
import { firebaseConfig } from '../lib/firebaseConfig.js'
import Icon from './Icon.jsx'

// « Tester l'installation » : vérifie que l'application est correctement installée sur son domaine (Hostinger ou autre) et reliée à Firebase.
async function run() {
  const out = []
  const add = (ok, label, hint = '') => out.push({ ok, label, hint })
  add(location.protocol === 'https:' || location.hostname === 'localhost', `Adresse sécurisée (HTTPS) : ${location.host}`, 'Sans HTTPS : pas de caméra, pas de Bluetooth, pas d’installation. Activez le SSL dans Hostinger.')
  add(window.isSecureContext, 'Contexte sécurisé du navigateur')
  add(navigator.onLine, 'Connexion Internet')
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    add(!!reg?.active, 'Mode hors ligne (service worker actif)', 'Rechargez la page une fois ; si ça reste rouge, vérifiez le fichier .htaccess et que sw.js existe sur le site.')
  } catch { add(false, 'Mode hors ligne (service worker)', 'Non disponible sur ce navigateur.') }
  try {
    const r = await fetch('./manifest.webmanifest', { cache: 'no-store' })
    add(r.ok, 'Fichier d’installation (manifest) trouvé', 'Vérifiez que tous les fichiers du dossier dist sont bien envoyés sur le site.')
  } catch { add(false, 'Fichier d’installation (manifest) trouvé', 'Vérifiez que tous les fichiers du dossier dist sont bien envoyés sur le site.') }
  // Clé Firebase : si elle est limitée à un autre domaine (ex. github.io), Google répond « referer blocked »
  try {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: 'test' }) })
    const j = await r.json().catch(() => ({}))
    const msg = String(j?.error?.message || '')
    const blocked = r.status === 403 || /referer|blocked|not allowed/i.test(msg)
    add(!blocked, 'Clé Firebase acceptée pour ce domaine', 'Google Cloud Console → API et services → Identifiants → votre clé API → « Restrictions relatives aux sites » : ajoutez ce domaine (https://votre-domaine/*).')
  } catch { add(false, 'Clé Firebase joignable', 'Pas de réponse de Google : vérifiez la connexion.') }
  add(!!navigator.mediaDevices?.getUserMedia, 'Caméra (scan des codes-barres)', 'Nécessite HTTPS.')
  add(!!navigator.bluetooth, 'Bluetooth direct (Chrome Android, Bluefy)', 'Normal sur Safari iPhone : utiliser Bluefy ou « Envoyer à une autre application ».')
  add(!!navigator.share, 'Partage (WhatsApp, images)')
  add(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true, 'Application installée sur l’écran d’accueil', 'Pas obligatoire : Chrome → Installer / Safari → Partager → Sur l’écran d’accueil.')
  return out
}

export default function Diagnostic() {
  const [res, setRes] = useState(null)
  const [busy, setBusy] = useState(false)
  async function go() { setBusy(true); try { setRes(await run()) } finally { setBusy(false) } }
  const bad = res ? res.filter((x) => !x.ok).length : 0
  return (
    <div className="card mb-4">
      <div className="mb-1 font-display text-base font-semibold">Tester l’installation</div>
      <p className="mb-3 text-sm text-neutral-600">Vérifie le domaine, le HTTPS, le mode hors ligne et la liaison avec Firebase.</p>
      <button className="btn-primary" onClick={go} disabled={busy}>{busy ? 'Test en cours…' : res ? 'Refaire le test' : 'Lancer le test'}</button>
      {res && (
        <div className="mt-3 space-y-1.5">
          <div className={'rounded-xl px-3 py-2 text-sm font-medium ' + (bad ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800')}>{bad ? `${bad} point(s) à corriger` : 'Tout est en ordre ✓'}</div>
          {res.map((x, i) => (
            <div key={i} className="flex items-start gap-2 text-sm">
              <Icon name={x.ok ? 'check' : 'alert'} size={16} className={'mt-0.5 shrink-0 ' + (x.ok ? 'text-emerald-600' : 'text-amber-600')} />
              <div><div>{x.label}</div>{!x.ok && x.hint && <div className="text-xs text-neutral-500">{x.hint}</div>}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

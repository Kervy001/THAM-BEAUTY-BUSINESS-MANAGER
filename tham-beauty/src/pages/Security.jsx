import { useEffect, useState } from 'react'
import { useApp } from '../lib/store.jsx'
import { bioSupported, enableBio, getLockOpts, hasBio, hasPin, LOCK_CHOICES, removeBio, removePin, setLockOpts, checkPin } from '../lib/security.js'
import { PasswordGate, PinForm } from '../components/LockScreen.jsx'
import { Notice, PageHeader, Select } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import Diagnostic from '../components/Diagnostic.jsx'
import { disablePush, enablePush, pushCheck, pushIsOn, pushSupported, pushTest } from '../lib/push.js'

// Sécurité de l'appareil : PIN, empreinte / visage, verrouillage automatique. Disponible pour TOUS les utilisateurs.
export default function Security() {
  const app = useApp()
  const uid = app.authUser?.uid
  const policy = app.settings?.security || {}
  const [, bump] = useState(0)
  const refresh = () => bump((v) => v + 1)
  const [form, setForm] = useState(false)
  const [gate, setGate] = useState(false) // mot de passe du compte demandé avant de changer le PIN
  const [bioOk, setBioOk] = useState(false)
  const [msg, setMsg] = useState('')
  const [removing, setRemoving] = useState(false)
  const [cur, setCur] = useState('')
  const [pw, setPw] = useState({ cur: '', next: '', again: '' })
  const [pwMsg, setPwMsg] = useState(null)
  const [pwBusy, setPwBusy] = useState(false)
  const [pushOn, setPushOn] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushRes, setPushRes] = useState(null)
  const showPush = pushSupported() && (app.isAdmin || app.canSeeDelivery || app.profile?.role === 'livreur')
  useEffect(() => { if (showPush) pushIsOn().then(setPushOn) }, [showPush])
  async function togglePush() {
    setPushBusy(true); setPushRes(null)
    try { if (pushOn) { await disablePush(app.authUser); setPushOn(false) } else { await enablePush(app.authUser); setPushOn(true) } } catch (ex) { setPushRes({ ok: false, t: ex.message || 'Erreur' }) }
    setPushBusy(false)
  }
  async function checkPush() {
    setPushBusy(true); setPushRes(null)
    try {
      const c = await pushCheck()
      const bad = []
      if (!c.curl) bad.push('curl absent sur le serveur')
      if (!c.openssl) bad.push('openssl absent sur le serveur')
      if (!c.data_writable) bad.push('le dossier push/data n’est pas modifiable')
      if (c.project_id !== 'tham-beauty') bad.push(`PROJECT_ID = « ${c.project_id} » (devrait être tham-beauty)`)
      if (!c.subject_ok) bad.push('VAPID_SUBJECT invalide (ex. mailto:vous@exemple.com)')
      if (!c.private_key_ok) bad.push('clé privée VAPID illisible dans config.php')
      else if (!c.public_matches_private) bad.push('la clé publique de config.php ne correspond pas à la clé privée')
      if (!c.public_matches_app) bad.push('la clé publique de config.php est différente de celle de l’appli')
      const roles = Object.entries(c.devices_by_role || {}).map(([k, v]) => `${k}: ${v}`).join(', ')
      setPushRes(bad.length ? { ok: false, t: 'Problèmes trouvés : ' + bad.join(' ; ') + '.' } : { ok: true, t: `Serveur OK (PHP ${c.php}). Appareils enregistrés : ${c.devices}${roles ? ' (' + roles + ')' : ''}.` })
    } catch (ex) { setPushRes({ ok: false, t: ex.message || 'Erreur' }) }
    setPushBusy(false)
  }
  async function testPush() {
    setPushBusy(true); setPushRes(null)
    try {
      const r = await pushTest(app.authUser)
      const ok = (r.codes || []).filter((c) => c >= 200 && c < 300).length
      setPushRes(!r.devices ? { ok: false, t: 'Le serveur ne connaît pas cet appareil. Désactivez puis réactivez les alertes.' }
        : ok ? { ok: true, t: `Test envoyé (${ok}/${r.devices} appareil${r.devices > 1 ? 's' : ''}). La notification doit arriver dans quelques secondes. Si rien n’arrive, fermez l’appli et refaites le test.` }
        : { ok: false, t: `Le serveur a trouvé ${r.devices} appareil(s) mais l’envoi a été refusé (code ${(r.codes || []).join(', ') || '?'}). Désactivez puis réactivez les alertes.` })
    } catch (ex) { setPushRes({ ok: false, t: ex.message || 'Erreur' }) }
    setPushBusy(false)
  }
  useEffect(() => { bioSupported().then(setBioOk) }, [])
  const pin = hasPin(uid)
  const bio = hasBio(uid)
  const o = getLockOpts(uid, policy)
  const setO = (patch) => { setLockOpts(uid, { ...o, ...patch }); window.dispatchEvent(new Event('tb-security-changed')); refresh() }

  async function toggleBio() {
    setMsg('')
    try {
      if (bio) removeBio(uid)
      else await enableBio(uid, app.profile?.name)
      refresh()
    } catch (e) { setMsg(e?.name === 'NotAllowedError' ? 'Opération annulée ou refusée. Vérifiez qu’une empreinte / un visage est enregistré dans les réglages du téléphone.' : 'Impossible d’activer l’empreinte sur cet appareil.') }
  }
  async function savePassword(e) {
    e.preventDefault()
    setPwMsg(null)
    if (pw.next.length < 8) return setPwMsg({ ok: false, t: 'Le nouveau mot de passe doit avoir au moins 8 caractères.' })
    if (pw.next !== pw.again) return setPwMsg({ ok: false, t: 'Les deux nouveaux mots de passe ne sont pas identiques.' })
    if (pw.next === pw.cur) return setPwMsg({ ok: false, t: 'Le nouveau mot de passe doit être différent de l’ancien.' })
    setPwBusy(true)
    try {
      await app.changePassword(pw.cur, pw.next)
      setPw({ cur: '', next: '', again: '' })
      setPwMsg({ ok: true, t: 'Mot de passe changé.' })
    } catch (ex) {
      const c = ex?.code
      setPwMsg({ ok: false, t: c === 'auth/wrong-password' || c === 'auth/invalid-credential' ? 'Mot de passe actuel incorrect.' : c === 'auth/weak-password' ? 'Mot de passe trop faible (8 caractères minimum).' : c === 'auth/too-many-requests' ? 'Trop de tentatives. Réessayez dans quelques minutes.' : c === 'app/offline' ? 'Internet est nécessaire pour changer le mot de passe.' : 'Impossible de changer le mot de passe. Réessayez.' })
    } finally { setPwBusy(false) }
  }
  async function doRemove(e) {
    e.preventDefault()
    if (await checkPin(uid, cur)) { removePin(uid); window.dispatchEvent(new Event('tb-security-changed')); setRemoving(false); setCur(''); setMsg(''); refresh() } else setMsg('PIN incorrect.')
  }

  return (
    <>
      <PageHeader title="Sécurité" subtitle="Protégez l'application sur ce téléphone avec un PIN et/ou votre empreinte." />
      <div className="space-y-4">
        <form onSubmit={savePassword} className="card space-y-3">
          <div><div className="font-medium">Mot de passe du compte</div><div className="text-sm text-neutral-500">{app.authUser?.email}</div></div>
          <label className="block"><span className="label">Mot de passe actuel</span><input className="input" type="password" autoComplete="current-password" value={pw.cur} onChange={(e) => setPw({ ...pw, cur: e.target.value })} required /></label>
          <label className="block"><span className="label">Nouveau mot de passe (8 caractères minimum)</span><input className="input" type="password" autoComplete="new-password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required /></label>
          <label className="block"><span className="label">Confirmer le nouveau mot de passe</span><input className="input" type="password" autoComplete="new-password" minLength={8} value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} required /></label>
          {pwMsg && <div className={'rounded-xl p-2.5 text-sm font-medium ' + (pwMsg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700')}>{pwMsg.t}</div>}
          <button className="btn-gold w-full" disabled={pwBusy}>{pwBusy ? 'Patientez…' : 'Changer mon mot de passe'}</button>
        </form>
        {showPush && (
          <div className="card space-y-3">
            <div><div className="font-medium">Notifications (même application fermée)</div><div className="text-sm text-neutral-500">{pushOn ? 'Activées sur cet appareil' : 'Non activées sur cet appareil'}</div></div>
            <div className="flex flex-wrap gap-2">
              <button className={pushOn ? 'btn-ghost' : 'btn-gold'} disabled={pushBusy} onClick={togglePush}>{pushBusy ? '…' : pushOn ? 'Désactiver' : 'Activer'}</button>
              {pushOn && <button className="btn-gold" disabled={pushBusy} onClick={testPush}>Envoyer un test</button>}
              <button className="btn-ghost" disabled={pushBusy} onClick={checkPush}>Vérifier le serveur</button>
            </div>
            {pushRes && <div className={'rounded-xl p-2.5 text-sm ' + (pushRes.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700')}>{pushRes.t}</div>}
            <p className="text-xs text-neutral-500">Sur iPhone : installez d’abord l’app sur l’écran d’accueil (Partager → Sur l’écran d’accueil).</p>
          </div>
        )}
        <div className="card space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div><div className="font-medium">Code PIN</div><div className="text-sm text-neutral-500">{pin ? 'Activé sur cet appareil' : 'Non créé'}</div></div>
            {!form && !removing && !gate && <button className="btn-gold" onClick={() => (pin ? setGate(true) : setForm(true))}>{pin ? 'Changer' : 'Créer un PIN'}</button>}
          </div>
          {gate && <PasswordGate verify={app.verifyPassword} onOk={() => { setGate(false); setForm(true) }} onCancel={() => setGate(false)} title="Changer le PIN" hint="Pour votre sécurité, entrez d'abord le mot de passe de votre compte." />}
          {form && <PinForm uid={uid} onDone={() => { setForm(false); refresh() }} onCancel={() => setForm(false)} title={pin ? 'Nouveau PIN' : 'Créer un PIN'} />}
          {pin && !form && !gate && !policy.requirePin && !removing && <button className="text-sm text-blush-600 underline" onClick={() => setRemoving(true)}>Supprimer le PIN</button>}
          {pin && policy.requirePin && <p className="text-xs text-neutral-500">L'administrateur exige un PIN : il ne peut pas être supprimé.</p>}
          {removing && (
            <form onSubmit={doRemove} className="space-y-2">
              <label className="block"><span className="label">Entrez votre PIN actuel pour le supprimer</span>
                <input className="input" type="password" inputMode="numeric" maxLength={6} value={cur} onChange={(e) => setCur(e.target.value.replace(/\D/g, ''))} autoFocus /></label>
              <div className="flex gap-2"><button type="button" className="btn-ghost flex-1" onClick={() => { setRemoving(false); setCur('') }}>Annuler</button><button className="btn-danger flex-1">Supprimer</button></div>
            </form>
          )}
          <p className="text-xs text-neutral-500">Le PIN reste uniquement sur ce téléphone (il n'est jamais envoyé en ligne). Le mot de passe du compte est demandé pour changer le PIN ; si vous oubliez le PIN, vous pouvez en créer un nouveau avec ce mot de passe, sans vous déconnecter.</p>
        </div>

        <div className="card space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3"><Icon name="fingerprint" size={28} className="text-gold-600" /><div><div className="font-medium">Empreinte / visage</div><div className="text-sm text-neutral-500">{bio ? 'Activé' : bioOk ? 'Utilise le verrouillage de votre téléphone' : 'Non disponible sur cet appareil'}</div></div></div>
            <button className={bio ? 'btn-ghost' : 'btn-gold'} disabled={!pin || (!bio && !bioOk)} onClick={toggleBio}>{bio ? 'Désactiver' : 'Activer'}</button>
          </div>
          {!pin && <Notice>Créez d'abord un PIN : il sert de secours si l'empreinte n'est pas reconnue.</Notice>}
          {msg && <Notice tone="red">{msg}</Notice>}
          <p className="text-xs text-neutral-500">Fonctionne avec l'empreinte ou le visage déjà enregistrés dans votre téléphone (Chrome Android, iPhone, Windows Hello). L'application ne reçoit jamais votre empreinte.</p>
        </div>

        <div className="card space-y-3">
          <div className="font-medium">Verrouillage automatique</div>
          <Select label="Verrouiller" value={String(o.minutes)} onChange={(v) => setO({ minutes: Number(v) })} options={LOCK_CHOICES.map(([v, l]) => ({ value: String(v), label: l }))} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={o.onOpen} onChange={(e) => setO({ onOpen: e.target.checked })} />Demander le PIN à chaque ouverture de l'application</label>
          <button className="btn-primary w-full" disabled={!pin} onClick={() => window.dispatchEvent(new Event('tb-lock-now'))}><Icon name="lock" size={16} />Verrouiller maintenant</button>
          {!pin && <p className="text-xs text-neutral-500">Le verrouillage ne s'active qu'après la création d'un PIN.</p>}
        </div>
        <Diagnostic />
        <p className="text-center text-xs text-neutral-400">Version de l'application : {typeof __BUILD__ !== 'undefined' ? new Date(__BUILD__).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'développement'}</p>
      </div>
    </>
  )
}

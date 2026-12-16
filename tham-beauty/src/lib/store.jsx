import { createContext, useContext, useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { onAuthStateChanged, signOut, reauthenticateWithCredential, EmailAuthProvider, updatePassword } from 'firebase/auth'
import { collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch, where, deleteField, arrayUnion, runTransaction, serverTimestamp, query, orderBy, limit, addDoc, getDocs } from 'firebase/firestore'
import { auth, db, isConfigured } from './firebase.js'
import { beep, systemNotify } from './alerts.js'
import { can } from './perms.js'
import { setCompanyPrint } from './printing.js'
import { projectCosting } from './calc.js'
import { deliveryState } from './delivery.js'
import { buildCatalog, catalogKey } from './assistantCatalog.js'
import { uid, nowIso, money, DEFAULT_EXPENSE_CATEGORIES } from './util.js'

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)

export const DEFAULT_SETTINGS = {
  rate: 135,
  refCurrency: 'USD',
  discountUsual: 5,
  discountWarn: 10,
  discountAuth: 20,
  lowStock: 3,
  company: { name: 'THAM BEAUTY', phone: '', address: 'Haïti', footer: 'Merci pour votre confiance !' },
  receipt: { showLogo: true, logoWidth: 90, format: 'a4' },
  print: { facture: 'a4', recu: '', colis: '', label: '' }, // format par défaut pour chaque type de document ('' = automatique)
  logo: '',
  expenseCategories: DEFAULT_EXPENSE_CATEGORIES,
  couriers: [], // livreurs : [{ id, name, phone }]
  locations: [{ id: 'main', name: 'Boutique principale' }], // boutiques / dépôts (le stock par lieu n'apparaît que s'il y en a plusieurs)
  whatsappCC: '509', // indicatif pays pour les numéros WhatsApp à 8 chiffres
  security: { requirePin: false, lockMinutes: 5 }, // verrouillage : PIN obligatoire pour tous ? délai par défaut
  commission: { enabled: false, rate: 0, basis: 'ca', target: 0, visibleToSellers: false } // commissions / objectif : visibles par l'admin seulement
}
const mergeSettings = (d) => ({
  ...DEFAULT_SETTINGS, ...d,
  company: { ...DEFAULT_SETTINGS.company, ...(d?.company || {}) },
  receipt: { ...DEFAULT_SETTINGS.receipt, ...(d?.receipt || {}) },
  print: { ...DEFAULT_SETTINGS.print, ...(d?.print || {}) },
  security: { ...DEFAULT_SETTINGS.security, ...(d?.security || {}) },
  commission: { ...DEFAULT_SETTINGS.commission, ...(d?.commission || {}) },
  locations: d?.locations?.length ? d.locations : DEFAULT_SETTINGS.locations
})

// Données essentielles chargées tout de suite ; les données secondaires (utilisateurs, historique des taux, journal)
// sont chargées juste après l'affichage de l'écran, pour que l'app s'ouvre plus vite.
const CORE = ['products', 'suppliers', 'customers', 'projects', 'expenses', 'sales']
const LATER = ['users', 'rateHistory', 'inventories']
export const TRASH_DAYS = 30
const addDaysIso = (d) => new Date(Date.now() + d * 86400000).toISOString()
const errText = (e) => (e?.code === 'permission-denied' ? 'permission refusée' : e?.message || 'erreur')

export function AppProvider({ children }) {
  const [authUser, setAuthUser] = useState(undefined)
  const [profile, setProfile] = useState(undefined) // undefined = chargement, null = aucun profil
  const [settings, setSettings] = useState(null)
  const [settingsReady, setSettingsReady] = useState(false) // true dès que les réglages ont été lus (évite les pages vides au démarrage)
  const [data, setData] = useState({})
  const [audit, setAudit] = useState([])
  const [online, setOnline] = useState(navigator.onLine)
  const [pending, setPending] = useState({})
  const [toasts, setToasts] = useState([])
  const wasPending = useRef(false)

  const notify = useCallback((msg, tone = 'ok') => {
    const id = uid()
    setToasts((t) => [...t, { id, msg, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 3200)
  }, [])

  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  useEffect(() => {
    if (!isConfigured) { setAuthUser(null); return }
    return onAuthStateChanged(auth, (u) => setAuthUser(u))
  }, [])

  // Session perdue sans déconnexion volontaire (navigateur qui efface les données du site, jeton révoqué…) : on l'explique sur la page de connexion
  const [sessionLost, setSessionLost] = useState(false)
  const [profileError, setProfileError] = useState('') // code d'erreur quand le profil n'a pas pu être LU (≠ profil inexistant)
  useEffect(() => {
    try {
      if (authUser) localStorage.setItem('tb-had-session', '1')
      else if (authUser === null && localStorage.getItem('tb-had-session') === '1') { localStorage.removeItem('tb-had-session'); setSessionLost(true) }
    } catch { /* rien */ }
  }, [authUser])

  // Profil de l'utilisateur connecté.
  // - Gardé sur l'appareil : au retour dans l'app, on affiche tout de suite (sans écran « Chargement » interminable).
  // - Une erreur passagère (réseau coupé, jeton en renouvellement) ne déconnecte plus : on garde le profil et on réessaie.
  useEffect(() => {
    if (!authUser) { setProfile(authUser === null ? null : undefined); if (authUser === null) { setSettings(null); setSettingsReady(false) } return }
    let dead = false, tries = 0, timer, unsub
    setProfileError('')
    const cacheKey = `tb-profile-${authUser.uid}`
    try { const c = JSON.parse(localStorage.getItem(cacheKey) || 'null'); if (c && c.role) setProfile(c) } catch { /* pas de cache */ }
    const start = () => {
      unsub = onSnapshot(doc(db, 'users', authUser.uid),
        (s) => {
          tries = 0
          setProfileError('')
          if (s.exists()) {
            const p = { id: s.id, ...s.data() }
            setProfile(p)
            try { localStorage.setItem(cacheKey, JSON.stringify(p)) } catch { /* stockage indisponible */ }
          } else if (!s.metadata.fromCache) {
            setProfile(null)
            try { localStorage.removeItem(cacheKey) } catch { /* rien */ }
          } // sinon : pas encore de réponse du serveur, on attend
        },
        (e) => {
          unsub?.()
          if (dead) return
          setProfileError(e?.code || e?.message || 'erreur')
          if (tries++ < 6) timer = setTimeout(start, 1500 * tries)
          else setProfile((p) => (p === undefined ? null : p))
        })
    }
    start()
    return () => { dead = true; clearTimeout(timer); unsub?.() }
  }, [authUser])

  const active = !!profile && profile.active !== false
  // Utilisateur limité à certains magasins : il ne charge que les ventes / dépenses / inventaires de ses magasins
  // (filtre côté serveur, une fois l'administrateur a « préparé l'isolation » dans Réglages → settings.locMigrated).
  const SCOPED = ['sales', 'expenses', 'inventories']
  const scopeIds = (() => {
    if (!profile || profile.role === 'admin' || profile.role === 'livreur' || can(profile, 'locations.all')) return null
    const ids = profile.locationIds?.length ? profile.locationIds : profile.locationId ? [profile.locationId] : []
    return ids.length ? ids : null
  })()
  const scopeKey = scopeIds ? scopeIds.join(',') : ''
  const scoped = !!scopeIds
  const migrated = settings?.locMigrated === true

  // Abonnements aux données (avec suivi des écritures en attente de synchronisation)
  const loaded = useRef({})
  useEffect(() => {
    if (!active) return
    loaded.current = {}
    const unsubs = []
    const track = (key, snap) => setPending((p) => (p[key] === snap.metadata.hasPendingWrites ? p : { ...p, [key]: snap.metadata.hasPendingWrites }))
    const listen = (c) => unsubs.push(onSnapshot(collection(db, c), { includeMetadataChanges: true },
      (snap) => {
        // Changement de métadonnées seulement (ex. « envoyé au serveur ») : pas besoin de tout redessiner.
        if (loaded.current[c] && snap.docChanges().length === 0) { track(c, snap); return }
        loaded.current[c] = true
        setData((d) => ({ ...d, [c]: snap.docs.map((x) => ({ id: x.id, ...x.data() })) }))
        track(c, snap)
      },
      () => setData((d) => ({ ...d, [c]: [] }))))
    unsubs.push(onSnapshot(doc(db, 'settings', 'main'), { includeMetadataChanges: true },
      (s) => {
        if (!s.exists() && s.metadata.fromCache) return // pas encore de réponse du serveur
        setSettings(s.exists() ? mergeSettings(s.data()) : null); setSettingsReady(true); track('settings', s)
      }, () => setSettingsReady(true)))
    if (profile.role === 'livreur') {
      // Compte livreur : il ne charge que SES livraisons (filtre vérifié aussi par les règles de sécurité)
      unsubs.push(onSnapshot(query(collection(db, 'sales'), where('deliveryFee.courierId', '==', profile.courierId || '__aucun__')), { includeMetadataChanges: true },
        (snap) => { loaded.current.sales = true; setData((d) => ({ ...d, sales: snap.docs.map((x) => ({ id: x.id, ...x.data() })) })); track('sales', snap) },
        () => setData((d) => ({ ...d, sales: [] }))))
      return () => unsubs.forEach((u) => u())
    }
    CORE.filter((c) => !(scoped && SCOPED.includes(c))).forEach(listen)
    const t = setTimeout(() => {
      LATER.filter((c) => !(scoped && SCOPED.includes(c))).forEach(listen)
      if (profile.role === 'admin') { listen('fundMoves'); listen('partnerMoves') } // fonds de réinvestissement : administrateur seulement
      if (can(profile, 'bundles.write')) listen('bundles') // boîtes (vente en gros) : seulement pour qui en a le droit
      // Clôtures de caisse : tout le monde voit les siennes ; l'admin / la finance voient toutes
      const allClosings = profile.role === 'admin' || (can(profile, 'finance.read') && !scoped)
      unsubs.push(onSnapshot(allClosings ? collection(db, 'cashClosings') : query(collection(db, 'cashClosings'), where('userId', '==', authUser?.uid || '')),
        (snap) => setData((d) => ({ ...d, cashClosings: snap.docs.map((x) => ({ id: x.id, ...x.data() })) })), () => setData((d) => ({ ...d, cashClosings: [] }))))
      if (can(profile, 'finance.read') || profile.role === 'admin') {
        unsubs.push(onSnapshot(query(collection(db, 'audit'), orderBy('at', 'desc'), limit(600)),
          (snap) => setAudit(snap.docs.map((x) => ({ id: x.id, ...x.data() }))), () => {}))
      }
    }, 1200)
    return () => { clearTimeout(t); unsubs.forEach((u) => u()) }
  }, [active, profile?.role, profile?.courierId, scoped])

  useEffect(() => {
    if (!active || !scoped || !settingsReady) return
    // Une requête par magasin (locationId == X) : c'est ce que les règles de sécurité savent vérifier
    const unsubs = []
    SCOPED.forEach((c) => {
      const parts = {}
      const publish = () => setData((d) => ({ ...d, [c]: Object.values(parts).flat() }))
      if (!migrated) {
        unsubs.push(onSnapshot(collection(db, c), { includeMetadataChanges: true },
          (snap) => { loaded.current[c] = true; setData((d) => ({ ...d, [c]: snap.docs.map((x) => ({ id: x.id, ...x.data() })) })); setPending((p) => (p[c] === snap.metadata.hasPendingWrites ? p : { ...p, [c]: snap.metadata.hasPendingWrites })) },
          () => setData((d) => ({ ...d, [c]: [] }))))
        return
      }
      scopeIds.forEach((id) => {
        parts[id] = []
        unsubs.push(onSnapshot(query(collection(db, c), where('locationId', '==', id)), { includeMetadataChanges: true },
          (snap) => { loaded.current[c] = true; parts[id] = snap.docs.map((x) => ({ id: x.id, ...x.data() })); publish(); setPending((p) => (p[c + id] === snap.metadata.hasPendingWrites ? p : { ...p, [c + id]: snap.metadata.hasPendingWrites })) },
          () => { parts[id] = []; publish() }))
      })
    })
    return () => unsubs.forEach((u) => u())
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, scopeKey, migrated, settingsReady])

  const locations = settings?.locations?.length ? settings.locations : DEFAULT_SETTINGS.locations
  setCompanyPrint(settings?.print)
  // Accès par magasin : l'admin (ou « Voir tous les magasins ») voit tout ; les autres seulement les magasins attribués.
  // Compte ancien sans attribution = tous les magasins (rien ne disparaît par surprise).
  const firstLocId = locations[0].id
  const seeAllLocs = !profile || profile.role === 'admin' || can(profile, 'locations.all')
  const allowedKey = (() => {
    if (seeAllLocs || locations.length < 2) return '*'
    const ids = (profile?.locationIds?.length ? profile.locationIds : profile?.locationId ? [profile.locationId] : []).filter((i) => locations.some((l) => l.id === i))
    return ids.length ? ids.join(',') : '*'
  })()
  const myLocations = allowedKey === '*' ? locations : locations.filter((l) => allowedKey.split(',').includes(l.id))
  const restrictedLocs = allowedKey !== '*'
  const defaultLoc = (myLocations.find((l) => l.id === profile?.locationId) || myLocations[0]).id
  const hasPending = Object.values(pending).some(Boolean)
  useEffect(() => {
    if (wasPending.current && !hasPending && online) notify('Données synchronisées ✓')
    wasPending.current = hasPending
  }, [hasPending, online, notify])

  const ref = settings?.refCurrency || 'USD'
  const rate = settings?.rate || DEFAULT_SETTINGS.rate

  // Les éléments mis à la corbeille sont exclus de TOUS les calculs (stock, ventes, rapports) ;
  // une vente dont tous les articles viennent d'un projet à la corbeille suit ce projet.
  const D = useMemo(() => {
    const allProjects = data.projects || []
    const mine = (x) => allowedKey === '*' || allowedKey.split(',').includes(x.locationId || firstLocId)
    const rawSales = data.sales || []
    const allSales = rawSales.filter(mine)
    // Dépenses générales : par magasin ; dépenses de projet (achats fournisseurs) : communes
    const allExpenses = (data.expenses || []).filter((e) => e.projectId || mine(e))
    const trashedP = allProjects.filter((p) => p.deletedAt)
    const tIds = new Set(trashedP.map((p) => p.id))
    const onlyInTrashedProject = (s) => (s.lines || []).length > 0 && s.lines.every((l) => tIds.has(l.projectId))
    const sales = allSales.filter((s) => !s.deletedAt && !onlyInTrashedProject(s))
    // Toutes les ventes (tous magasins) : sert uniquement à calculer le stock exact, jamais affichée
    const stockSales = rawSales.filter((s) => !s.deletedAt && !onlyInTrashedProject(s))
    const trashedSales = allSales.filter((s) => s.deletedAt && !onlyInTrashedProject(s))
    const expenses = allExpenses.filter((e) => !tIds.has(e.projectId))
    const trashProjects = trashedP.map((p) => ({
      ...p,
      saleCount: allSales.filter((s) => (s.lines || []).length > 0 && s.lines.every((l) => l.projectId === p.id)).length,
      expenseCount: allExpenses.filter((e) => e.projectId === p.id).length
    }))
    const trashItems = allProjects.filter((p) => !p.deletedAt).flatMap((p) => (p.trashedItems || []).map((it) => ({
      ...it, pid: p.id, projectNumber: p.number, projectName: p.name,
      saleCount: allSales.filter((x) => (x.lines || []).some((l) => l.itemId === it.id)).length
    })))
    return {
      locIds: allowedKey === '*' ? null : allowedKey.split(','), firstLoc: firstLocId,
      products: data.products || [], suppliers: data.suppliers || [], customers: data.customers || [],
      projects: allProjects.filter((p) => !p.deletedAt), expenses, sales, stockSales,
      bundles: data.bundles || [], fundMoves: data.fundMoves || [], partnerMoves: data.partnerMoves || [], users: data.users || [], inventories: (data.inventories || []).filter(mine), cashClosings: data.cashClosings || [], rateHistory: [...(data.rateHistory || [])].sort((a, b) => (b.at || '').localeCompare(a.at || '')),
      trash: { projects: trashProjects, sales: trashedSales, items: trashItems },
      deleteRequests: sales.filter((s) => s.deleteRequest?.status === 'pending')
    }
  }, [data, allowedKey, firstLocId])

  // Coût de revient par projet (devise de référence)
  const costing = useMemo(() => {
    const out = {}
    D.projects.forEach((p) => {
      out[p.id] = projectCosting(p, D.expenses.filter((e) => e.projectId === p.id), ref)
    })
    return out
  }, [D.projects, D.expenses, ref])

  // Écriture « hors ligne d'abord » : ne bloque jamais l'écran en attendant le serveur.
  // - en ligne : on attend la confirmation (erreur affichée si refus) ; si le réseau est lent (> 2,5 s), l'opération reste en file d'attente ;
  // - hors ligne : l'opération est enregistrée sur l'appareil et partira toute seule au retour d'Internet.
  const write = useCallback((p) => new Promise((resolve, reject) => {
    if (!navigator.onLine) {
      p.catch((e) => notify(`Échec de la synchronisation : ${errText(e)}`, 'error'))
      resolve('queued')
      return
    }
    let late = false
    const t = setTimeout(() => { late = true; resolve('queued') }, 2500)
    p.then(() => { clearTimeout(t); if (!late) resolve('ok') }, (e) => {
      clearTimeout(t)
      if (late) notify(`Échec de l'enregistrement : ${errText(e)}`, 'error')
      else reject(e)
    })
  }), [notify])

  const logAudit = useCallback((action, entity, entityId, detail = '') => {
    addDoc(collection(db, 'audit'), {
      at: nowIso(), action, entity, entityId, detail, userId: authUser?.uid || '', userName: profile?.name || profile?.email || ''
    }).catch(() => {})
  }, [authUser, profile])

  const save = useCallback(async (col, id, values, auditLabel) => {
    const _id = id || uid()
    const stamp = id ? { updatedAt: nowIso(), updatedBy: profile?.name || '' } : { createdAt: nowIso(), createdBy: profile?.name || '' }
    await write(setDoc(doc(db, col, _id), { ...values, ...stamp, _ts: serverTimestamp() }, { merge: true }))
    if (auditLabel) logAudit(auditLabel, col, _id, values.name || values.number || '')
    return _id
  }, [profile, logAudit, write])

  const saveSettings = useCallback(async (patch, auditLabel) => {
    await write(setDoc(doc(db, 'settings', 'main'), patch, { merge: true }))
    if (auditLabel) logAudit(auditLabel, 'settings', 'main')
  }, [write, logAudit])

  // Livreurs : on lit la liste SUR LE SERVEUR au moment d'écrire (transaction), jamais la copie locale de l'appareil.
  // Un appareil avec des réglages anciens ou vides ne peut donc plus écraser la liste des livreurs.
  const saveCouriers = useCallback(async (fn, auditLabel) => {
    if (!navigator.onLine) throw new Error('Connexion Internet requise pour modifier les livreurs.')
    if (!settingsReady || !settings) throw new Error('Réglages pas encore chargés. Patientez quelques secondes puis réessayez.')
    const sref = doc(db, 'settings', 'main')
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(sref)
      if (!snap.exists()) throw new Error('Réglages introuvables sur le serveur.')
      const cur = Array.isArray(snap.data().couriers) ? snap.data().couriers : []
      tx.set(sref, { couriers: fn(cur) }, { merge: true })
    })
    if (auditLabel) logAudit(auditLabel, 'settings', 'main')
  }, [settingsReady, settings, logAudit])

  // Numéros : séquentiels en ligne ; hors ligne, numéro local unique (lettre L) pour éviter les doublons entre appareils.
  const nextNumber = useCallback(async (prefix) => {
    const year = new Date().getFullYear()
    const local = () => `${prefix}-${year}-L${Date.now().toString(36).slice(-5).toUpperCase()}`
    if (!navigator.onLine) return local()
    const key = `${prefix}-${year}`
    try {
      const n = await Promise.race([
        runTransaction(db, async (tx) => {
          const r = doc(db, 'counters', key)
          const s = await tx.get(r)
          const v = (s.exists() ? s.data().value : 0) + 1
          tx.set(r, { value: v })
          return v
        }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))
      ])
      return `${prefix}-${year}-${String(n).padStart(4, '0')}`
    } catch { return local() }
  }, [])

  // ---------- Alertes « nouvelle vente » (administrateurs) ----------
  // Chaque vente enregistrée crée un document dans `notifications`. Tous les administrateurs connectés le reçoivent en direct
  // (bandeau + bip + notification système si autorisée), même si la vente a été faite par un autre administrateur.
  const [notifs, setNotifs] = useState([])
  const [seenAt, setSeenAt] = useState('')
  const seenKey = `tb-notif-seen-${authUser?.uid || ''}`
  useEffect(() => { try { setSeenAt(localStorage.getItem(seenKey) || '') } catch { setSeenAt('') } }, [seenKey])
  useEffect(() => {
    if (!active || profile?.role !== 'admin') { setNotifs([]); return }
    let first = true
    const startedMs = Date.now()
    const unsub = onSnapshot(query(collection(db, 'notifications'), orderBy('at', 'desc'), limit(60)), (snap) => {
      setNotifs(snap.docs.map((x) => ({ id: x.id, ...x.data() })))
      if (first) { first = false; return }
      snap.docChanges().forEach((ch) => {
        if (ch.type !== 'added' || ch.doc.metadata.hasPendingWrites) return
        const n = ch.doc.data()
        if (n.byId === authUser?.uid || Date.parse(n.at || '') < startedMs - 30000) return // ma propre vente, ou ancienne alerte
        const text = `Nouvelle vente ${n.number || ''} — ${n.total != null ? money(n.total, n.currency) : ''} · par ${n.byName || '—'}${n.customerName ? ' · ' + n.customerName : ''}`
        notify(text)
        beep()
        systemNotify('THAM BEAUTY — nouvelle vente', text)
      })
    }, () => {})
    return unsub
  }, [active, profile?.role, authUser?.uid])
  const markNotifsSeen = useCallback(() => {
    const t = nowIso()
    try { localStorage.setItem(seenKey, t) } catch { /* stockage indisponible */ }
    setSeenAt(t)
  }, [seenKey])
  const unreadNotifs = useMemo(() => notifs.filter((n) => n.byId !== authUser?.uid && (n.at || '') > seenAt).length, [notifs, seenAt, authUser?.uid])
  const pushSaleNotification = useCallback((sale, id, total) => {
    save('notifications', null, {
      type: 'sale', saleId: id, number: sale.number, customerName: sale.customerName || '', total: Math.round(total * 100) / 100, currency: sale.currency,
      itemCount: (sale.lines || []).reduce((t, l) => t + (Number(l.qty) || 0), 0), byId: authUser?.uid || '', byName: profile?.name || '', at: nowIso()
    }).catch(() => {})
  }, [save, authUser, profile])

  // ---------- Alertes de livraison (livreur → administrateurs + équipe du magasin concerné) ----------
  // Le livreur crée un document `deliveryAlerts` à chaque confirmation ; les administrateurs et les vendeurs du même magasin le reçoivent
  // en direct (bandeau + bip + notification système). Ce qui arrive pendant que l'application est fermée est annoncé à l'ouverture suivante.
  const [dAlerts, setDAlerts] = useState([])
  const canSeeDelivery = active && profile?.role !== 'livreur' && (profile?.role === 'admin' || can(profile, 'sales.write') || can(profile, 'sales.pay'))
  const DLABEL = { livre: 'Livraison réussie', echoue: 'Livraison échouée', verifier: 'Livraison à vérifier' }
  useEffect(() => {
    if (!canSeeDelivery) { setDAlerts([]); return }
    const mine = authUser?.uid
    const colRef = collection(db, 'deliveryAlerts')
    const q = profile.role === 'admin' || !scopeIds ? query(colRef, orderBy('at', 'desc'), limit(60)) : query(colRef, where('locationId', 'in', scopeIds.slice(0, 30)))
    let first = true
    const startedMs = Date.now()
    let seen = ''
    try { seen = localStorage.getItem(`tb-notif-seen-${mine || ''}`) || '' } catch { /* rien */ }
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map((x) => ({ id: x.id, ...x.data() })).sort((a, b) => (b.at || '').localeCompare(a.at || '')).slice(0, 60)
      setDAlerts(list)
      if (first) {
        first = false
        const missed = list.filter((n) => n.byId !== mine && (n.at || '') > seen).length
        if (missed > 0) notify(`${missed} mise(s) à jour de livraison depuis votre dernière visite (cloche).`, 'warn')
        return
      }
      snap.docChanges().forEach((ch) => {
        if (ch.type !== 'added' || ch.doc.metadata.hasPendingWrites) return
        const n = ch.doc.data()
        if (n.byId === mine || Date.parse(n.at || '') < startedMs - 30000) return
        const text = `${DLABEL[n.status] || 'Livraison'} ${n.number || ''} · ${n.courierName || 'livreur'}${n.customerName ? ' · ' + n.customerName : ''}${n.locationName ? ' · ' + n.locationName : ''}${n.status === 'echoue' && n.reasonLabel ? ' — ' + n.reasonLabel : ''}`
        notify(text, n.status === 'livre' ? 'ok' : 'warn')
        beep()
        systemNotify('THAM BEAUTY — livraison', text, 'tb-delivery')
      })
    }, () => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSeeDelivery, authUser?.uid, scopeKey, profile?.role])
  const unreadDelivery = useMemo(() => dAlerts.filter((n) => n.byId !== authUser?.uid && (n.at || '') > seenAt).length, [dAlerts, seenAt, authUser?.uid])
  const pushDeliveryAlert = useCallback((sale, id, status, extra = {}) => {
    const loc = (locations || []).find((l) => l.id === sale.locationId)
    return save('deliveryAlerts', null, {
      saleId: id, number: sale.number, customerName: sale.customerName || '', status, locationId: sale.locationId || '', locationName: loc?.name || '',
      courierId: profile?.courierId || '', courierName: profile?.name || '', byId: authUser?.uid || '', byName: profile?.name || '', at: nowIso(), ...extra
    })
  }, [save, authUser, profile, locations])

  // ---------- Alertes du livreur : nouvelle livraison à faire ----------
  const isCourier = active && profile?.role === 'livreur'
  const courierTodo = useMemo(() => (isCourier ? (data.sales || []).filter((s) => s.status !== 'annule' && !s.deletedAt && s.deliveryFee?.courierId && s.deliveryFee.courierId === profile.courierId && deliveryState(s) === 'attente').sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || '')) : []), [isCourier, data.sales, profile?.courierId])
  const unreadCourier = useMemo(() => courierTodo.filter((s) => (s.createdAtIso || '') > seenAt).length, [courierTodo, seenAt])
  const courierAlerted = useRef(new Set())
  const courierStartedMs = useRef(Date.now())
  useEffect(() => {
    if (!isCourier) return
    courierTodo.forEach((s) => {
      if (courierAlerted.current.has(s.id)) return
      courierAlerted.current.add(s.id)
      if (Date.parse(s.createdAtIso || '') < courierStartedMs.current - 30000 || !s.createdAtIso) return
      const text = `Nouvelle livraison ${s.number || ''} · ${s.customerName || ''}${s.customerAddress ? ' · ' + s.customerAddress : ''}`
      notify(text, 'ok'); beep(); systemNotify('THAM BEAUTY — nouvelle livraison', text, 'tb-assign')
    })
  }, [isCourier, courierTodo])

  // ---------- Sauvegarde / restauration (administrateur) ----------
  const BACKUP_COLS = ['products', 'suppliers', 'customers', 'projects', 'expenses', 'sales', 'rateHistory', 'inventories', 'cashClosings', 'bundles', 'fundMoves', 'partnerMoves']
  const stripTs = ({ _ts, ...rest }) => rest
  const exportAll = useCallback(() => {
    const d = dataRef.current
    const collections = {}
    BACKUP_COLS.forEach((c) => { collections[c] = (d[c] || []).map(stripTs) })
    return { app: 'tham-beauty', version: 1, exportedAt: nowIso(), by: profile?.name || '', settings, collections }
  }, [settings, profile])
  const restoreAll = useCallback(async (json) => {
    if (json?.app !== 'tham-beauty' || !json.collections) throw new Error('Ce fichier n’est pas une sauvegarde THAM BEAUTY.')
    if (!navigator.onLine) throw new Error('Connexion Internet requise pour restaurer.')
    const ops = []
    BACKUP_COLS.forEach((c) => (json.collections[c] || []).forEach(({ id, ...rest }) => { if (typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id) && rest && typeof rest === 'object') ops.push({ ref: doc(db, c, id), data: { ...rest, _ts: serverTimestamp() } }) }))
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(db)
      ops.slice(i, i + 400).forEach((o) => b.set(o.ref, o.data))
      await b.commit()
    }
    if (json.settings) await setDoc(doc(db, 'settings', 'main'), json.settings, { merge: true })
    logAudit('restauration d’une sauvegarde', 'settings', 'main', `${ops.length} éléments`)
    return ops.length
  }, [logAudit])

  // Copies de sauvegarde dans Firebase (collections backups + backupParts) : on garde les 4 dernières.
  const CHUNK = 300000
  const cloudBackup = useCallback(async (auto = false) => {
    if (!navigator.onLine) throw new Error('Connexion Internet requise.')
    const json = JSON.stringify(exportAll())
    const parts = []
    for (let i = 0; i < json.length; i += CHUNK) parts.push(json.slice(i, i + CHUNK))
    const id = 'b' + Date.now().toString(36)
    const at = nowIso()
    const counts = {}
    BACKUP_COLS.forEach((c) => { counts[c] = (dataRef.current[c] || []).length })
    for (let i = 0; i < parts.length; i += 3) {
      const b = writeBatch(db)
      parts.slice(i, i + 3).forEach((data, k) => b.set(doc(db, 'backupParts', `${id}_${i + k}`), { b: id, i: i + k, data }))
      await b.commit()
    }
    await setDoc(doc(db, 'backups', id), { at, by: profile?.name || '', auto, parts: parts.length, size: json.length, counts })
    await setDoc(doc(db, 'settings', 'main'), { backup: { lastAt: at, lastAuto: auto } }, { merge: true })
    // ne garder que les 4 dernières copies
    const snap = await getDocs(query(collection(db, 'backups'), orderBy('at', 'desc')))
    for (const old of snap.docs.slice(4)) {
      const n = old.data().parts || 0
      const b = writeBatch(db)
      for (let k = 0; k < n; k++) b.delete(doc(db, 'backupParts', `${old.id}_${k}`))
      b.delete(old.ref)
      await b.commit()
    }
    logAudit(auto ? 'sauvegarde automatique' : 'sauvegarde dans Firebase', 'settings', 'main', `${(json.length / 1024).toFixed(0)} Ko`)
    return id
  }, [exportAll, profile, logAudit]) // eslint-disable-line react-hooks/exhaustive-deps
  const listCloudBackups = useCallback(async () => {
    const snap = await getDocs(query(collection(db, 'backups'), orderBy('at', 'desc')))
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
  }, [])
  const loadCloudBackup = useCallback(async (b) => {
    const snap = await getDocs(query(collection(db, 'backupParts'), where('b', '==', b.id)))
    const parts = snap.docs.map((d) => d.data()).sort((x, y) => x.i - y.i)
    if (parts.length !== b.parts) throw new Error('Copie incomplète.')
    return JSON.parse(parts.map((p) => p.data).join(''))
  }, [])
  // Sauvegarde automatique : une fois par semaine, quand l'administrateur ouvre l'application (connexion + données chargées)
  const autoBackedUp = useRef(false)
  useEffect(() => {
    if (profile?.role !== 'admin' || !online || autoBackedUp.current || !settings || !data.sales || !data.projects || !data.customers) return
    if (settings.backup?.auto === false) return
    const last = settings.backup?.lastAt ? Date.parse(settings.backup.lastAt) : 0
    if (Date.now() - last < 7 * 864e5) return
    autoBackedUp.current = true
    const t = setTimeout(() => { cloudBackup(true).then(() => notify('Sauvegarde automatique faite ✓')).catch(() => { autoBackedUp.current = false }) }, 12000)
    return () => clearTimeout(t)
  }, [profile?.role, online, settings, data.sales, data.projects, data.customers, cloudBackup, notify])

  // ---------- Catalogue pour l'assistant WhatsApp (administrateur seulement) ----------
  // Publie nom / prix / stock disponible dans `assistantCatalog/main` quand quelque chose change (au plus une écriture toutes les 8 s).
  // Aucun coût d'achat, fournisseur ni client n'y figure. Mise à jour seulement si l'assistant est activé dans les réglages.
  const catKey = useRef('')
  useEffect(() => {
    if (profile?.role !== 'admin' || !online || !settings?.assistant?.enabled) return
    if (!loaded.current.products || !loaded.current.projects || !loaded.current.sales) return
    const t = setTimeout(() => {
      try {
        const c = buildCatalog(D, rate)
        const k = catalogKey(c)
        if (k === catKey.current) return
        setDoc(doc(db, 'assistantCatalog', 'main'), { items: c.items, rate: c.rate, count: c.count, updatedAt: nowIso() })
          .then(() => { catKey.current = k }, () => {})
      } catch { /* ne bloque jamais l'application */ }
    }, 8000)
    return () => clearTimeout(t)
  }, [profile?.role, online, settings?.assistant?.enabled, D, rate])

  // ---------- Corbeille, suppression de projets et de ventes ----------
  const isAdmin = profile?.role === 'admin'
  const dataRef = useRef(data)
  dataRef.current = data

  // Suppression définitive d'une dépense (administrateur seulement ; mot de passe demandé dans l'interface)
  const removeExpense = useCallback(async (x, reason = '') => {
    await write(deleteDoc(doc(db, 'expenses', x.id)))
    logAudit('dépense supprimée', 'expenses', x.id, `${x.number || ''} ${x.category || ''} ${x.amount} ${x.currency}${reason ? ' — ' + reason : ''}`.trim())
  }, [write, logAudit])

  // Vérifie le mot de passe de l'administrateur connecté (Internet requis)
  const verifyPassword = useCallback(async (pw) => {
    if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'app/offline' })
    const u = auth.currentUser
    if (!u?.email) throw Object.assign(new Error('no-user'), { code: 'app/no-user' })
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, pw))
  }, [])

  // Tout utilisateur : change son propre mot de passe (le mot de passe actuel est redemandé)
  const changePassword = useCallback(async (current, next) => {
    if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'app/offline' })
    const u = auth.currentUser
    if (!u?.email) throw Object.assign(new Error('no-user'), { code: 'app/no-user' })
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, current))
    await updatePassword(u, next)
  }, [])

  // Administrateur : donne un magasin (le premier) à toutes les anciennes ventes / dépenses générales / inventaires qui n'en ont pas,
  // puis active l'isolation par magasin côté serveur (settings.locMigrated).
  const stampLocations = useCallback(async () => {
    const d = dataRef.current
    const first = settings?.locations?.[0]?.id || DEFAULT_SETTINGS.locations[0].id
    const ops = []
    ;(d.sales || []).forEach((x) => { if (!x.locationId) ops.push(['sales', x.id]) })
    ;(d.expenses || []).forEach((x) => { if (!x.projectId && !x.locationId) ops.push(['expenses', x.id]) })
    ;(d.inventories || []).forEach((x) => { if (!x.locationId) ops.push(['inventories', x.id]) })
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(db)
      ops.slice(i, i + 400).forEach(([c, id]) => b.set(doc(db, c, id), { locationId: first }, { merge: true }))
      await b.commit()
    }
    await saveSettings({ locMigrated: true }, 'isolation des magasins activée')
    return ops.length
  }, [settings, saveSettings])
  const countUnstamped = useCallback(() => {
    const d = dataRef.current
    return (d.sales || []).filter((x) => !x.locationId).length + (d.expenses || []).filter((x) => !x.projectId && !x.locationId).length + (d.inventories || []).filter((x) => !x.locationId).length
  }, [])

  const trashFields = (reason) => ({ deletedAt: nowIso(), deletedBy: profile?.name || '', deleteReason: reason || '', purgeAt: addDaysIso(TRASH_DAYS) })
  const clearTrashFields = { deletedAt: deleteField(), deletedBy: deleteField(), deleteReason: deleteField(), purgeAt: deleteField() }

  const trashProject = useCallback(async (p, reason) => {
    await save('projects', p.id, trashFields(reason))
    logAudit('projet mis à la corbeille', 'projects', p.id, `${p.number || ''} ${p.name || ''}`.trim())
  }, [save, logAudit, profile])
  const restoreProject = useCallback(async (p) => {
    await save('projects', p.id, clearTrashFields)
    logAudit('projet restauré', 'projects', p.id, `${p.number || ''} ${p.name || ''}`.trim())
  }, [save, logAudit])
  // Suppression définitive d'un projet + ses dépenses + les ventes qui ne contiennent que ses articles
  const purgeProject = useCallback(async (pid, label = '') => {
    const d = dataRef.current
    const sales = (d.sales || []).filter((x) => (x.lines || []).length > 0 && x.lines.every((l) => l.projectId === pid))
    const exps = (d.expenses || []).filter((x) => x.projectId === pid)
    await write(Promise.all([...sales.map((x) => deleteDoc(doc(db, 'sales', x.id))), ...exps.map((x) => deleteDoc(doc(db, 'expenses', x.id)))]))
    await write(deleteDoc(doc(db, 'projects', pid)))
    logAudit('projet supprimé définitivement', 'projects', pid, label)
  }, [write, logAudit])

  // Ventes : un non-administrateur DEMANDE la suppression ; seul l'administrateur l'autorise (→ corbeille 30 jours).
  const requestSaleDeletion = useCallback(async (s, reason) => {
    await save('sales', s.id, { deleteRequest: { status: 'pending', by: profile?.name || '', byId: authUser?.uid || '', at: nowIso(), reason } })
    logAudit('demande de suppression de vente', 'sales', s.id, s.number)
  }, [save, logAudit, profile, authUser])
  const refuseSaleDeletion = useCallback(async (s, note) => {
    await save('sales', s.id, { deleteRequest: { ...s.deleteRequest, status: 'refused', answeredBy: profile?.name || '', answeredAt: nowIso(), answerNote: note || '' } })
    logAudit('demande de suppression refusée', 'sales', s.id, s.number)
  }, [save, logAudit, profile])
  const trashSale = useCallback(async (s, reason) => {
    await save('sales', s.id, trashFields(reason || s.deleteRequest?.reason))
    logAudit('vente mise à la corbeille', 'sales', s.id, s.number)
  }, [save, logAudit, profile])
  const restoreSale = useCallback(async (s) => {
    await save('sales', s.id, { ...clearTrashFields, deleteRequest: deleteField() })
    logAudit('vente restaurée', 'sales', s.id, s.number)
  }, [save, logAudit])
  const purgeSale = useCallback(async (id, label = '') => {
    await write(deleteDoc(doc(db, 'sales', id)))
    logAudit('vente supprimée définitivement', 'sales', id, label)
  }, [write, logAudit])

  // Articles en stock : l'article quitte `items` (donc stock, coûts et rapports) et va dans `trashedItems` du projet.
  // Les ventes déjà faites gardent leur historique (libellé, prix et coût d'origine).
  const byProject = (list) => list.reduce((m, { pid, itemId }) => { (m[pid] ||= []).push(itemId); return m }, {})
  const histEntry = (text) => ({ at: nowIso(), by: profile?.name || '', text })
  const trashItems = useCallback(async (list, reason) => {
    const stamp = trashFields(reason)
    const names = []
    for (const [pid, ids] of Object.entries(byProject(list))) {
      const p = (dataRef.current.projects || []).find((x) => x.id === pid)
      const moving = (p?.items || []).filter((i) => ids.includes(i.id))
      if (!moving.length) continue
      names.push(...moving.map((i) => i.label))
      await save('projects', pid, {
        items: p.items.filter((i) => !ids.includes(i.id)),
        trashedItems: [...(p.trashedItems || []), ...moving.map((i) => ({ ...i, ...stamp }))],
        history: arrayUnion(histEntry(`Article mis à la corbeille : ${moving.map((i) => i.label).join(', ')}`))
      })
    }
    if (names.length) logAudit('produit en stock mis à la corbeille', 'projects', '', names.join(', '))
  }, [save, logAudit, profile])
  const restoreItems = useCallback(async (list) => {
    for (const [pid, ids] of Object.entries(byProject(list))) {
      const p = (dataRef.current.projects || []).find((x) => x.id === pid)
      const back = (p?.trashedItems || []).filter((i) => ids.includes(i.id))
      if (!back.length) continue
      const clean = back.map(({ deletedAt, deletedBy, deleteReason, purgeAt, ...it }) => it)
      await save('projects', pid, {
        items: [...(p.items || []), ...clean],
        trashedItems: p.trashedItems.filter((i) => !ids.includes(i.id)),
        history: arrayUnion(histEntry(`Article restauré : ${clean.map((i) => i.label).join(', ')}`))
      })
      logAudit('produit en stock restauré', 'projects', pid, clean.map((i) => i.label).join(', '))
    }
  }, [save, logAudit, profile])
  const purgeItems = useCallback(async (list) => {
    for (const [pid, ids] of Object.entries(byProject(list))) {
      const p = (dataRef.current.projects || []).find((x) => x.id === pid)
      if (!p?.trashedItems) continue
      await save('projects', pid, { trashedItems: p.trashedItems.filter((i) => !ids.includes(i.id)) })
      logAudit('produit en stock supprimé définitivement', 'projects', pid, p.trashedItems.filter((i) => ids.includes(i.id)).map((i) => i.label).join(', '))
    }
  }, [save, logAudit])

  // Nettoyage automatique : l'administrateur qui ouvre l'app supprime définitivement ce qui est à la corbeille depuis plus de 30 jours.
  const purged = useRef(false)
  useEffect(() => {
    if (!isAdmin || !online || purged.current || !data.projects || !data.sales) return
    purged.current = true
    const now = new Date().toISOString()
    data.projects.filter((p) => p.deletedAt && p.purgeAt && p.purgeAt < now).forEach((p) => purgeProject(p.id, `${p.number || ''} ${p.name || ''}`.trim()).catch(() => {}))
    data.sales.filter((x) => x.deletedAt && x.purgeAt && x.purgeAt < now).forEach((x) => purgeSale(x.id, x.number).catch(() => {}))
    const oldItems = data.projects.filter((p) => !p.deletedAt).flatMap((p) => (p.trashedItems || []).filter((i) => i.purgeAt && i.purgeAt < now).map((i) => ({ pid: p.id, itemId: i.id })))
    if (oldItems.length) purgeItems(oldItems).catch(() => {})
  }, [isAdmin, online, data.projects, data.sales, purgeProject, purgeSale, purgeItems])

  const value = {
    authUser, profile, active, settings: settings || DEFAULT_SETTINGS, settingsExists: !!settings, settingsReady, ref, rate, online, hasPending, toasts,
    D, costing, audit, save, saveSettings, saveCouriers, write, notify, logAudit, nextNumber, isAdmin,
    verifyPassword, changePassword, removeExpense, exportAll, restoreAll, cloudBackup, listCloudBackups, loadCloudBackup, stampLocations, countUnstamped, locations, multiLoc: locations.length > 1, myLocations, restrictedLocs, defaultLoc, seeAllLocs, notifs, unreadNotifs, markNotifsSeen, pushSaleNotification, dAlerts, unreadDelivery, pushDeliveryAlert, canSeeDelivery, courierTodo, unreadCourier, trashProject, restoreProject, purgeProject, trashItems, restoreItems, purgeItems, requestSaleDeletion, refuseSaleDeletion, trashSale, restoreSale, purgeSale,
    can: (p) => can(profile, p),
    sessionLost, profileError,
    logout: () => { try { localStorage.removeItem('tb-had-session'); localStorage.removeItem(`tb-profile-${authUser?.uid}`) } catch { /* rien */ } return signOut(auth) }
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

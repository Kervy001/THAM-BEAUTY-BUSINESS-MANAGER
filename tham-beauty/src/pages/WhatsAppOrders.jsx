import { useEffect, useMemo, useState } from 'react'
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc, deleteDoc } from 'firebase/firestore'
import { db } from '../lib/firebase.js'
import { useApp } from '../lib/store.jsx'
import { waLink } from '../lib/delivery.js'
import { fdt, nowIso } from '../lib/util.js'
import { Badge, Empty, PageHeader } from '../components/ui.jsx'

const TABS = [['pending', 'En attente'], ['done', 'Traitées'], ['cancelled', 'Annulées']]
const TONE = { pending: 'amber', done: 'green', cancelled: 'gray' }
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR')

// Commandes prises par l'assistant WhatsApp : l'administrateur les confirme ici, puis crée la vente normalement.
export default function WhatsAppOrders() {
  const app = useApp()
  const [orders, setOrders] = useState(null)
  const [cat, setCat] = useState(undefined)
  const [err, setErr] = useState('')
  const [tab, setTab] = useState('pending')
  const enabled = !!app.settings?.assistant?.enabled

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, 'whatsappOrders'), orderBy('createdAt', 'desc'), limit(150)),
      (s) => { setErr(''); setOrders(s.docs.map((d) => ({ id: d.id, ...d.data() }))) },
      (e) => { setOrders([]); setErr(e?.code === 'permission-denied' ? 'Règles Firestore pas encore publiées (firestore-44.rules).' : String(e?.message || e)) })
    const u2 = onSnapshot(doc(db, 'assistantCatalog', 'main'), (s) => setCat(s.exists() ? s.data() : null), () => setCat(null))
    return () => { u1(); u2() }
  }, [])

  const list = useMemo(() => (orders || []).filter((o) => (o.status || 'pending') === tab), [orders, tab])
  const count = (st) => (orders || []).filter((o) => (o.status || 'pending') === st).length
  const setStatus = (o, status) => updateDoc(doc(db, 'whatsappOrders', o.id), { status, handledBy: app.profile?.name || '', handledAt: nowIso() }).catch((e) => app.notify(`Échec : ${e?.message || e}`, 'error'))
  const remove = (o) => { if (window.confirm('Supprimer cette commande ?')) deleteDoc(doc(db, 'whatsappOrders', o.id)).catch((e) => app.notify(`Échec : ${e?.message || e}`, 'error')) }
  const toggle = () => app.saveSettings({ assistant: { ...(app.settings?.assistant || {}), enabled: !enabled } }, enabled ? 'assistant WhatsApp désactivé' : 'assistant WhatsApp activé')

  return (
    <>
      <PageHeader title="Commandes WhatsApp" subtitle="Prises par l’assistant · à confirmer ici" />
      <div className="card mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-medium">Assistant WhatsApp : {enabled ? <span className="text-emerald-700">activé</span> : <span className="text-neutral-500">désactivé</span>}</div>
          <div className="text-xs text-neutral-500">
            {enabled
              ? cat ? `Catalogue publié : ${cat.count ?? (cat.items || []).length} articles · mis à jour ${fdt(cat.updatedAt)}` : 'Catalogue : en attente de publication (ouvrez cette page quelques secondes, en ligne).'
              : 'Activé : l’application publie nom, prix et stock disponible (jamais les coûts ni les clients) pour l’assistant.'}
          </div>
        </div>
        <button className={enabled ? 'btn-ghost btn-sm' : 'btn-gold btn-sm'} onClick={toggle}>{enabled ? 'Désactiver' : 'Activer'}</button>
      </div>
      {err && <div className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</div>}
      <div className="mb-3 flex gap-2">
        {TABS.map(([k, l]) => <button key={k} className={tab === k ? 'btn-gold btn-sm' : 'btn-ghost btn-sm'} onClick={() => setTab(k)}>{l} ({count(k)})</button>)}
      </div>
      {orders === null ? <div className="text-sm text-neutral-500">Chargement…</div> : !list.length ? <Empty>Aucune commande.</Empty> : (
        <div className="space-y-3">
          {list.map((o) => {
            const st = o.status || 'pending'
            const total = (o.lines || []).reduce((t, l) => t + (Number(l.qty) || 0) * (Number(l.unitPriceHTG) || 0), 0)
            const wa = waLink(o.phone)
            return (
              <div key={o.id} className="card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold">{o.customerName || 'Client sans nom'} <Badge tone={TONE[st]}>{TABS.find((t) => t[0] === st)?.[1]}</Badge>{o.kind === 'question' && <Badge tone="blue">Question</Badge>}</div>
                    <div className="text-xs text-neutral-500">{fdt(o.createdAt)} · {o.phone || '—'}</div>
                    {o.address && <div className="mt-1 text-sm">📍 {o.address}</div>}
                  </div>
                  {wa && <a className="btn-ghost btn-sm" href={wa} target="_blank" rel="noreferrer">WhatsApp</a>}
                </div>
                {o.kind === 'question' ? (
                  <div className="mt-2 rounded bg-sky-50 p-2 text-sm text-sky-900">Le client a besoin d’aide ou d’une personne : il attend votre réponse sur WhatsApp.</div>
                ) : <>
                <ul className="mt-2 space-y-1 text-sm">
                  {(o.lines || []).map((l, i) => (
                    <li key={i} className="flex justify-between gap-2">
                      <span>{l.qty} × {l.name}{l.variant ? ` · ${l.variant}` : ''}</span>
                      <span className="text-neutral-600">{fmt((Number(l.qty) || 0) * (Number(l.unitPriceHTG) || 0))} HTG</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-1 flex justify-between border-t pt-1 text-sm font-semibold"><span>Total estimé</span><span>{fmt(total)} HTG</span></div>
                </>}
                {o.note && <div className="mt-2 rounded bg-neutral-50 p-2 text-sm">{o.note}</div>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {st === 'pending' && <><button className="btn-gold btn-sm" onClick={() => setStatus(o, 'done')}>Marquer traitée</button><button className="btn-ghost btn-sm" onClick={() => setStatus(o, 'cancelled')}>Annuler</button></>}
                  {st !== 'pending' && <button className="btn-ghost btn-sm" onClick={() => setStatus(o, 'pending')}>Remettre en attente</button>}
                  <button className="btn-ghost btn-sm text-red-600" onClick={() => remove(o)}>Supprimer</button>
                </div>
                {st !== 'pending' && o.handledBy && <div className="mt-1 text-xs text-neutral-500">Par {o.handledBy} · {fdt(o.handledAt)}</div>}
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

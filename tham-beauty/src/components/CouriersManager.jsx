import { useMemo, useState } from 'react'
import { useApp } from '../lib/store.jsx'
import { orphanCouriers } from '../lib/delivery.js'

// Livreurs : ajouter, renommer, supprimer (la vente garde le nom du livreur choisi à l'époque)
export default function CouriersManager() {
  const app = useApp()
  const list = app.settings.couriers || []
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const put = (fn, label) => app.saveCouriers(fn, label).catch((e) => app.notify(e?.message || 'Échec', 'error'))
  const add = (e) => { e.preventDefault(); if (!name.trim()) return; const n = name.trim(); const p = phone.trim(); put((cur) => [...cur, { id: Math.random().toString(36).slice(2, 10), name: n, phone: p, status: 'contractuel' }], 'livreur ajouté'); setName(''); setPhone('') }
  const rename = (c) => { const n = window.prompt('Nouveau nom du livreur', c.name); if (n && n.trim()) put((cur) => cur.map((x) => (x.id === c.id ? { ...x, name: n.trim() } : x)), 'livreur renommé') }
  const toggleStatus = (c) => put((cur) => cur.map((x) => (x.id === c.id ? { ...x, status: x.status === 'employe' ? 'contractuel' : 'employe' } : x)), 'statut du livreur')
  const del = (c) => { if (window.confirm(`Supprimer le livreur « ${c.name} » ?`)) put((cur) => cur.filter((x) => x.id !== c.id), 'livreur supprimé') }
  // Livreurs retrouvés dans les anciennes ventes (absents de la liste)
  const orphans = useMemo(() => orphanCouriers(app.D.sales, list), [app.D.sales, list])
  const [pick, setPick] = useState({})
  const [busy, setBusy] = useState('')
  const target = (o) => pick[o.id] ?? (list.find((c) => c.name.trim().toLowerCase() === o.name.trim().toLowerCase())?.id || '')
  const restore = async (o) => {
    const tid = target(o)
    const t = list.find((c) => c.id === tid)
    if (!window.confirm(t ? `Fusionner « ${o.name} » (${o.count} ventes) avec le livreur actuel « ${t.name} » ?` : `Remettre « ${o.name} » dans la liste des livreurs ?`)) return
    setBusy(o.id)
    try {
      if (!t) {
        await app.saveCouriers((cur) => (cur.some((c) => c.id === o.id) ? cur : [...cur, { id: o.id, name: o.name, phone: '', status: 'contractuel' }]), 'livreur restauré')
      } else {
        await app.saveCouriers((cur) => cur.map((c) => (c.id === t.id ? { ...c, id: o.id } : c)), 'livreur restauré')
        const users = (app.D.users || []).filter((u) => u.courierId === t.id)
        const sales = (app.D.sales || []).filter((s) => s.deliveryFee?.courierId === t.id)
        await Promise.all([
          ...users.map((u) => app.save('users', u.id, { courierId: o.id })),
          ...sales.map((s) => app.save('sales', s.id, { deliveryFee: { ...s.deliveryFee, courierId: o.id } }))
        ])
      }
      app.notify('Livreur remis. Les livraisons et le bilan sont retrouvés.', 'ok')
    } catch (e) { app.notify(e?.message || 'Échec', 'error') }
    setBusy('')
  }
  const [tip, setTip] = useState('')
  return (
    <div className="card mb-4 space-y-2">
      <div className="font-display text-base font-semibold">Livreurs</div>
      <p className="text-sm text-neutral-600">Les frais de livraison ne comptent pas dans le chiffre d’affaires.</p>
      {list.length === 0 && <div className="text-sm text-neutral-500">Aucun livreur.</div>}
      {list.map((c) => {
        const emp = c.status === 'employe'
        return (
          <div key={c.id} className="relative border-b border-line/70 py-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <b>{c.name}</b>
              <span className={'rounded-full px-2 py-0.5 text-[11px] font-semibold ' + (emp ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800')}>{emp ? 'Employé' : 'Contractuel'}</span>
              <button type="button" aria-label="Info" onClick={() => setTip(tip === c.id ? '' : c.id)} className="grid h-6 w-6 place-items-center rounded-full bg-gold-100 text-xs font-bold text-gold-700 ring-1 ring-gold-300">!</button>
            </div>
            {c.phone && <div className="text-xs text-neutral-500">{c.phone}</div>}
            {tip === c.id && (
              <div className="mt-2 rounded-xl bg-paper p-3 text-xs leading-relaxed text-neutral-700 shadow ring-1 ring-line" onClick={() => setTip('')}>
                {emp ? (
                  <><b>Employé</b><br />Il remet <b>tout</b> l’argent encaissé.<br />Ses frais s’accumulent : vous le payez par mois ou par quinzaine (bouton « Payer »).</>
                ) : (
                  <><b>Contractuel</b><br />Il <b>garde ses frais</b> et remet le reste.<br />Rien à payer ensuite.</>
                )}
                <br /><span className="text-neutral-500">Les frais sont toujours payés en gourdes (HTG).</span>
              </div>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button className="btn-ghost btn-sm" onClick={() => toggleStatus(c)}>{emp ? '→ Contractuel' : '→ Employé'}</button>
              <button className="btn-ghost btn-sm" onClick={() => rename(c)}>Renommer</button>
              <button className="btn-ghost btn-sm" onClick={() => del(c)}>Suppr.</button>
            </div>
          </div>
        )
      })}
      {orphans.length > 0 && (
        <div className="rounded-xl bg-amber-50 p-3 text-sm ring-1 ring-amber-200">
          <div className="font-semibold text-amber-900">Livreurs retrouvés dans les anciennes ventes</div>
          <p className="mb-2 text-xs text-amber-900/80">Ces livreurs ont des livraisons mais ne sont plus dans la liste. Remettez-les pour retrouver leur historique et leur bilan.</p>
          {orphans.map((o) => (
            <div key={o.id} className="flex flex-wrap items-center gap-2 border-t border-amber-200 py-2">
              <div className="min-w-[8rem] flex-1"><b>{o.name}</b><div className="text-xs text-neutral-600">{o.count} livraison(s){o.last ? ` · dernière : ${String(o.last).slice(0, 10)}` : ''}</div></div>
              <select className="input !w-auto" value={target(o)} onChange={(e) => setPick({ ...pick, [o.id]: e.target.value })}>
                <option value="">Remettre comme livreur</option>
                {list.map((c) => <option key={c.id} value={c.id}>Fusionner avec {c.name}</option>)}
              </select>
              <button type="button" className="btn-gold btn-sm" disabled={busy === o.id} onClick={() => restore(o)}>{busy === o.id ? '…' : 'Appliquer'}</button>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <input className="input" placeholder="Nom" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input" placeholder="Téléphone" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <button className="btn-gold">Ajouter</button>
      </form>
    </div>
  )
}

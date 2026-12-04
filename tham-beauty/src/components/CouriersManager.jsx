import { useState } from 'react'
import { useApp } from '../lib/store.jsx'

// Livreurs : ajouter, renommer, supprimer (la vente garde le nom du livreur choisi à l'époque)
export default function CouriersManager() {
  const app = useApp()
  const list = app.settings.couriers || []
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const put = (next, label) => app.saveSettings({ couriers: next }, label)
  const add = (e) => { e.preventDefault(); if (!name.trim()) return; put([...list, { id: Math.random().toString(36).slice(2, 10), name: name.trim(), phone: phone.trim(), status: 'contractuel' }], 'livreur ajouté'); setName(''); setPhone('') }
  const rename = (c) => { const n = window.prompt('Nouveau nom du livreur', c.name); if (n && n.trim()) put(list.map((x) => (x.id === c.id ? { ...x, name: n.trim() } : x)), 'livreur renommé') }
  const toggleStatus = (c) => put(list.map((x) => (x.id === c.id ? { ...x, status: x.status === 'employe' ? 'contractuel' : 'employe' } : x)), 'statut du livreur')
  const del = (c) => { if (window.confirm(`Supprimer le livreur « ${c.name} » ?`)) put(list.filter((x) => x.id !== c.id), 'livreur supprimé') }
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
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <input className="input" placeholder="Nom" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input" placeholder="Téléphone" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <button className="btn-gold">Ajouter</button>
      </form>
    </div>
  )
}

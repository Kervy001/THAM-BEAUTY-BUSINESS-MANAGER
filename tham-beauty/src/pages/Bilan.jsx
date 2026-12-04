import { useMemo, useState } from 'react'
import { useApp } from '../lib/store.jsx'
import { convert, round2 } from '../lib/calc.js'
import { courierStats, courierStatusOf, deliveryState } from '../lib/delivery.js'
import { fdt, money, today } from '../lib/util.js'
import CourierStats from '../components/CourierStats.jsx'
import { Badge, Empty, PageHeader } from '../components/ui.jsx'

const shift = (n) => { const d = new Date(today() + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

// « Mon bilan » : le livreur voit ses livraisons et l'argent qu'il a encaissé
export default function Bilan() {
  const app = useApp()
  const [from, setFrom] = useState(today())
  const [to, setTo] = useState(today())
  const mondayOff = (() => { const d = new Date(today() + 'T12:00:00').getDay(); return d === 0 ? 6 : d - 1 })()
  const quick = (a, b) => { setFrom(a); setTo(b) }
  const mine = useMemo(() => app.D.sales.filter((s) => s.status !== 'annule' && !s.deletedAt && s.deliveryFee?.courierId && s.deliveryFee.courierId === app.profile?.courierId), [app.D.sales, app.profile?.courierId])
  const st = useMemo(() => courierStats(mine, from, to, courierStatusOf(app.settings, app.profile?.courierId)), [mine, from, to, app.settings])
  const rows = useMemo(() => mine.filter((s) => { if (deliveryState(s) === 'attente') return false; const d = (s.deliveryResult?.at || '').slice(0, 10) || s.date; return d >= from && d <= to }).sort((a, b) => (b.deliveryResult?.at || '').localeCompare(a.deliveryResult?.at || '')), [mine, from, to])
  const TONE = { livre: 'green', echoue: 'red', verifier: 'amber' }
  const LABEL = { livre: 'Livré', echoue: 'Échec', verifier: 'À vérifier' }
  return (
    <>
      <PageHeader title="Mon bilan" subtitle={`${app.profile?.name || ''} · ${st.contract ? 'Contractuel' : 'Employé'}`} />
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <label className="text-sm">Du<input type="date" className="input !w-auto" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-sm">Au<input type="date" className="input !w-auto" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button className="btn-ghost btn-sm" onClick={() => quick(today(), today())}>Aujourd’hui</button>
        <button className="btn-ghost btn-sm" onClick={() => quick(shift(-1), shift(-1))}>Hier</button>
        <button className="btn-ghost btn-sm" onClick={() => quick(shift(-mondayOff), today())}>Cette semaine</button>
        <button className="btn-ghost btn-sm" onClick={() => quick(today().slice(0, 8) + '01', today())}>Ce mois</button>
      </div>
      <CourierStats st={st} mine />
      <h3 className="mb-2 mt-5 text-sm font-semibold">Détail ({rows.length})</h3>
      {!rows.length ? <Empty>Aucune livraison terminée sur cette période.</Empty> : (
        <div className="space-y-2">{rows.map((s) => {
          const x = deliveryState(s); const f = s.deliveryFee; const fh = f?.amount > 0 && (x !== 'echoue' || s.deliveryResult?.feeKept) ? round2(convert(Number(f.amount), f.currency || s.currency, 'HTG', Number(s.rate) || 1)) : 0
          return (
            <div key={s.id} className="card flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0"><b>{s.number}</b> · {s.customerName}<span className="block text-[11px] text-neutral-400">{fdt(s.deliveryResult?.at)}</span></span>
              <span className="shrink-0 text-right"><Badge tone={TONE[x]}>{LABEL[x]}</Badge><span className="mt-1 block text-xs">{fh > 0 ? money(fh, 'HTG') : '—'}</span></span>
            </div>
          )
        })}</div>
      )}
    </>
  )
}

import { money } from '../lib/util.js'

export const fmtMulti = (o) => { const k = Object.keys(o || {}).filter((c) => o[c]); return k.length ? k.map((c) => money(o[c], c)).join(' + ') : '—' }

// Résumé d'un livreur : livraisons par statut + argent encaissé + frais de livraison
export default function CourierStats({ st }) {
  const Box = ({ label, value, tone = '' }) => <div className="rounded-xl bg-paper p-2.5 text-center ring-1 ring-line"><div className={'text-lg font-semibold ' + tone}>{value}</div><div className="text-[11px] text-neutral-500">{label}</div></div>
  return (
    <div className="space-y-2 text-sm">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Box label="Livraisons" value={st.total} />
        <Box label="Livrées" value={st.livre} tone="text-green-700" />
        <Box label="Échecs" value={st.echoue} tone="text-red-700" />
        <Box label="À vérifier" value={st.verifier} tone="text-amber-700" />
        <Box label="À livrer" value={st.attente} />
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-xl bg-paper p-3 ring-1 ring-line"><div className="text-xs text-neutral-500">Argent encaissé</div><b className="text-base">{fmtMulti(st.collected)}</b></div>
        <div className="rounded-xl bg-paper p-3 ring-1 ring-line"><div className="text-xs text-neutral-500">Frais de livraison gagnés</div><b className="text-base">{fmtMulti(st.fees)}</b></div>
        <div className="rounded-xl bg-paper p-3 ring-1 ring-line"><div className="text-xs text-neutral-500">Frais pas encore payés</div><b className="text-base">{fmtMulti(st.feesDue)}</b></div>
      </div>
    </div>
  )
}

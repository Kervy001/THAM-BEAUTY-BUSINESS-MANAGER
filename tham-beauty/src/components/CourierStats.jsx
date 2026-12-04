import { money } from '../lib/util.js'

export const fmtMulti = (o) => { const k = Object.keys(o || {}).filter((c) => o[c]); return k.length ? k.map((c) => money(o[c], c)).join(' + ') : '—' }

const neg = (o) => { const pos = {}; const owed = {}; Object.keys(o || {}).forEach((c) => { if (o[c] >= 0) pos[c] = o[c]; else owed[c] = -o[c] }); return { pos, owed: fmtMulti(owed) } }

// Résumé d'un livreur : livraisons par statut + argent encaissé + frais de livraison
export default function CourierStats({ st, mine = false }) {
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
      {mine ? (
        <div className={'grid gap-2 ' + (st.contract ? '' : 'sm:grid-cols-2')}>
          <div className="rounded-xl bg-gold-100/60 p-3 ring-1 ring-gold-300"><div className="text-xs text-neutral-600">Mes frais de livraison (HTG)</div><b className="text-lg">{fmtMulti(st.fees)}</b></div>
          {!st.contract && <div className="rounded-xl bg-paper p-3 ring-1 ring-line"><div className="text-xs text-neutral-500">Pas encore payés</div><b className="text-lg">{fmtMulti(st.feesDue)}</b></div>}
        </div>
      ) : (
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-xl bg-paper p-3 ring-1 ring-line"><div className="text-xs text-neutral-500">Argent encaissé</div><b className="text-base">{fmtMulti(st.collected)}</b></div>
        <div className="rounded-xl bg-paper p-3 ring-1 ring-line"><div className="text-xs text-neutral-500">{st.contract ? 'Frais de livraison gardés (HTG)' : 'Frais de livraison gagnés (HTG)'}</div><b className="text-base">{fmtMulti(st.fees)}</b></div>
        {st.contract ? (
          <div className="rounded-xl bg-gold-100/60 p-3 ring-1 ring-gold-300"><div className="text-xs text-neutral-600">À remettre à la boutique (frais déduits)</div><b className="text-base">{fmtMulti(neg(st.remit).pos)}</b>{neg(st.remit).owed !== '—' && <div className="text-xs text-amber-800">La boutique doit au livreur : {neg(st.remit).owed}</div>}</div>
        ) : (
          <div className="rounded-xl bg-gold-100/60 p-3 ring-1 ring-gold-300"><div className="text-xs text-neutral-600">À remettre à la boutique (tout)</div><b className="text-base">{fmtMulti(st.remit)}</b><div className="text-xs text-neutral-600">Frais à payer au livreur : <b>{fmtMulti(st.feesDue)}</b></div></div>
        )}
      </div>
      )}
    </div>
  )
}

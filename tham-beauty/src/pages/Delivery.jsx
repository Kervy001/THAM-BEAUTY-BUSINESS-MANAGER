import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { arrayUnion } from 'firebase/firestore'
import { useApp } from '../lib/store.jsx'
import { round2 } from '../lib/calc.js'
import { FAIL_REASONS, amountsToCollect, deliveryState, telLink, waLink } from '../lib/delivery.js'
import { findSaleByCode, findSaleByShort } from '../lib/codes.js'
import { fdt, money, nowIso, today, uid } from '../lib/util.js'
import { Badge, Empty, Modal, Notice, NumberInput, PageHeader, Select, Textarea } from '../components/ui.jsx'
import CashChange, { changeFields, emptyChange } from '../components/CashChange.jsx'
import Scanner from '../components/Scanner.jsx'
import Icon from '../components/Icon.jsx'
import { useWedgeScanner, wedgeNotify } from '../lib/wedge.js'
import { pushDelivery } from '../lib/push.js'

const TONE = { attente: 'amber', livre: 'green', echoue: 'red', verifier: 'amber' }
const LABEL = { attente: 'À livrer', livre: 'Livré', echoue: 'Échec', verifier: 'À vérifier' }
export const DeliveryBadge = ({ s }) => { const st = deliveryState(s); return <Badge tone={TONE[st]}>{LABEL[st]}</Badge> }

export default function Delivery() {
  const app = useApp()
  const isCourier = app.profile?.role === 'livreur'
  const [scan, setScan] = useState(false)
  const [code, setCode] = useState('')
  const [open, setOpen] = useState(null) // id de la vente
  const mine = useMemo(() => app.D.sales.filter((s) => s.status !== 'annule' && !s.deletedAt && s.delivery !== 'retire' && s.deliveryFee?.courierId && (!isCourier || s.deliveryFee.courierId === app.profile.courierId)), [app.D.sales, isCourier, app.profile?.courierId])
  const todo = mine.filter((s) => deliveryState(s) === 'attente').sort((a, b) => (a.date || '').localeCompare(b.date || ''))
  const done = mine.filter((s) => deliveryState(s) !== 'attente').sort((a, b) => (b.deliveryResult?.at || b.date || '').localeCompare(a.deliveryResult?.at || a.date || '')).slice(0, 40)
  const find = (c) => findSaleByCode(c, mine) || findSaleByShort(c, mine)
  const onCode = (c) => {
    const sale = find(String(c).trim())
    if (!sale) return { ok: false, text: `Aucune livraison avec le code ${c} (elle n’est peut-être pas à vous).` }
    setOpen(sale.id); setScan(false)
    return { ok: true, text: `✓ ${sale.number}` }
  }
  useWedgeScanner(wedgeNotify(app, onCode), !open)
  const sale = open ? app.D.sales.find((s) => s.id === open) : null
  return (
    <>
      <PageHeader title="Mes livraisons" subtitle={isCourier ? app.profile.name : 'Livraisons attribuées aux livreurs'}>
        <button type="button" className="btn-gold" onClick={() => setScan(true)}><Icon name="scan" size={18} />Scanner le reçu</button>
      </PageHeader>
      <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); const r = onCode(code); if (!r.ok) app.notify(r.text, 'error'); else setCode('') }}>
        <input className="input" inputMode="numeric" placeholder="Ou tapez la fin du numéro du reçu (ex. 142)" value={code} onChange={(e) => setCode(e.target.value)} />
        <button className="btn-ghost">Ouvrir</button>
      </form>
      <h3 className="mb-2 text-sm font-semibold">À livrer ({todo.length})</h3>
      {!todo.length ? <Empty>Aucune livraison en attente. 👍</Empty> : <div className="mb-6 space-y-2">{todo.map((s) => <Row key={s.id} s={s} onOpen={() => setOpen(s.id)} />)}</div>}
      <h3 className="mb-2 text-sm font-semibold">Terminées / à vérifier</h3>
      {!done.length ? <p className="text-sm text-neutral-500">Rien pour le moment.</p> : <div className="space-y-2">{done.map((s) => <Row key={s.id} s={s} onOpen={() => setOpen(s.id)} />)}</div>}
      {scan && <Scanner title="Scanner le reçu du client" onDetect={onCode} onClose={() => setScan(false)} />}
      {sale && <Confirm sale={sale} onClose={() => setOpen(null)} />}
    </>
  )
}

function Row({ s, onOpen }) {
  const c = amountsToCollect(s, s.currency)
  return (
    <button type="button" onClick={onOpen} className="card flex w-full items-center justify-between gap-3 text-left">
      <span className="min-w-0">
        <span className="block font-medium">{s.number} · {s.customerName}</span>
        <span className="block truncate text-xs text-neutral-500">{s.customerAddress || 'Adresse non notée'}{s.customerPhone ? ` · ${s.customerPhone}` : ''}</span>
        {s.deliveryResult?.at && <span className="block text-[11px] text-neutral-400">{fdt(s.deliveryResult.at)}</span>}
      </span>
      <span className="shrink-0 text-right">
        <DeliveryBadge s={s} />
        <span className="mt-1 block text-xs">{c.total > 0.004 ? `À collecter ${money(c.total, s.currency)}` : 'Déjà payé'}</span>
      </span>
    </button>
  )
}

function Confirm({ sale: s, onClose }) {
  const app = useApp()
  const st = deliveryState(s)
  const [cur, setCur] = useState(s.currency)
  const [chg, setChg] = useState(emptyChange())
  const [mode, setMode] = useState('') // '' | 'fail'
  const [reason, setReason] = useState('absent')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const c = amountsToCollect(s, cur)
  const tendered = Number(chg.tendered) || 0
  const lines = s.lines || []
  const items = Math.round(lines.reduce((t, l) => t + (Number(l.qty) || 0), 0))
  const final = st !== 'attente'

  async function submit(kind) {
    setErr('')
    if (!navigator.onLine && !window.confirm('Vous êtes hors ligne : la confirmation sera envoyée dès le retour d’Internet. Continuer ?')) return
    setBusy(true)
    try {
      const by = { byId: app.authUser?.uid || '', byName: app.profile?.name || '', courierId: s.deliveryFee?.courierId || '', at: nowIso() }
      let result, payment, alertStatus, extra = {}
      if (kind === 'fail') {
        result = { status: 'echoue', reason, reasonLabel: FAIL_REASONS[reason], note: note.trim(), feeKept: c.feePaid, ...by }
        alertStatus = 'echoue'; extra = { reason, reasonLabel: FAIL_REASONS[reason] }
      } else if (c.total <= 0.004) {
        result = { status: 'livre', collected: null, ...by }
        alertStatus = 'livre'
      } else if (tendered + 0.004 >= c.total) {
        const applied = round2(Math.max(0, Math.min(tendered - c.fee, c.sale)))
        payment = { id: uid(), type: 'payment', date: today(), amount: applied, currency: cur, rate: Number(s.rate) || 1, method: 'Espèces', ...changeFields(chg, applied + c.fee, cur, Number(s.rate) || 1, 'Espèces'), ...(c.fee > 0 ? { feeIncluded: true } : {}), status: 'valide', by: app.profile?.name || '', at: nowIso(), byCourier: true, courierId: by.courierId }
        result = { status: 'livre', collected: { amount: tendered, currency: cur, method: 'Espèces' }, ...by }
        alertStatus = 'livre'
      } else {
        result = { status: 'verifier', collected: { amount: tendered, currency: cur, method: 'Espèces' }, expected: { amount: c.total, currency: cur }, note: note.trim(), ...by }
        alertStatus = 'verifier'
        extra = { reasonLabel: `Remis ${money(tendered, cur)} sur ${money(c.total, cur)}` }
      }
      await app.save('sales', s.id, { deliveryResult: result, ...(result.status === 'livre' ? { delivery: 'livre' } : {}), ...(payment ? { payments: arrayUnion(payment) } : {}) }, 'livraison ' + alertStatus)
      app.pushDeliveryAlert(s, s.id, alertStatus, extra).catch(() => {})
      pushDelivery(app.authUser, s.id) // réveille les téléphones fermés (admin + magasin)
      app.notify(alertStatus === 'livre' ? '✓ Livraison confirmée' : alertStatus === 'echoue' ? 'Échec enregistré' : 'Envoyé pour vérification')
      onClose()
    } catch (ex) { setErr(ex.message || 'Erreur') } finally { setBusy(false) }
  }

  return (
    <Modal title={`Livraison ${s.number}`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div className="relative rounded-xl bg-paper p-3 pr-24 ring-1 ring-line">
          {(waLink(s.customerPhone) || telLink(s.customerPhone)) && (
            <div className="absolute right-2 top-2 flex gap-2">
              {waLink(s.customerPhone) && <a href={waLink(s.customerPhone)} target="_blank" rel="noreferrer" aria-label="WhatsApp" className="grid h-10 w-10 place-items-center rounded-full bg-[#25D366] text-white shadow"><Icon name="whatsapp" size={22} /></a>}
              {telLink(s.customerPhone) && <a href={telLink(s.customerPhone)} aria-label="Appeler" className="grid h-10 w-10 place-items-center rounded-full bg-blush-500 text-white shadow"><Icon name="phone" size={20} /></a>}
            </div>
          )}
          <div className="font-medium">{s.customerName}</div>
          {s.customerPhone ? <div>{s.customerPhone}</div> : null}
          <div className="text-neutral-600">{s.customerAddress || 'Adresse non notée'}</div>
          {s.notes ? <div className="mt-1 text-xs text-neutral-500">Note : {s.notes}</div> : null}
        </div>
        <ul className="list-disc pl-5">{lines.map((l) => <li key={l.id}>{l.qty} × {l.label}</li>)}</ul>
        <div className="flex items-center justify-between"><span>Statut</span><DeliveryBadge s={s} /></div>
        {final ? (
          <Notice tone={st === 'livre' ? 'green' : 'amber'}>
            {st === 'livre' && 'Livraison confirmée.'}
            {st === 'echoue' && `Échec : ${s.deliveryResult?.reasonLabel || ''}${s.deliveryResult?.note ? ' — ' + s.deliveryResult.note : ''}. Le responsable va décider de la suite.`}
            {st === 'verifier' && `Montant remis ${money(s.deliveryResult?.collected?.amount || 0, s.deliveryResult?.collected?.currency || s.currency)} (attendu ${money(s.deliveryResult?.expected?.amount || 0, s.deliveryResult?.expected?.currency || s.currency)}). En attente de vérification par le responsable.`}
          </Notice>
        ) : mode === 'fail' ? (
          <div className="space-y-2">
            <Select label="Raison de l’échec" value={reason} onChange={setReason} options={Object.entries(FAIL_REASONS).map(([value, label]) => ({ value, label }))} />
            <Textarea label="Note (facultatif)" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex gap-2"><button className="btn-ghost flex-1" onClick={() => setMode('')}>Retour</button><button className="btn-primary flex-1" disabled={busy} onClick={() => submit('fail')}>{busy ? '…' : 'Confirmer l’échec'}</button></div>
          </div>
        ) : (
          <div className="space-y-3">
            {c.total > 0.004 ? (
              <>
                <div className="space-y-1 rounded-xl bg-paper p-3 ring-1 ring-line">
                  {c.sale > 0.004 && <div className="flex justify-between"><span>{items} article{items > 1 ? 's' : ''}</span><span>{money(c.sale, cur)}</span></div>}
                  {c.fee > 0.004 && <div className="flex justify-between"><span>Frais livraison</span><span>{money(c.fee, cur)}</span></div>}
                  <div className="flex items-center justify-between border-t border-line pt-1 text-base"><b>Total à collecter</b><b>{money(c.total, cur)}</b></div>
                </div>
                <Select label="Devise remise par le client" value={cur} onChange={(v) => { setCur(v); setChg(emptyChange()) }} options={['USD', 'HTG']} />
                <NumberInput label={`Le client donne (${cur})`} value={chg.tendered} onChange={(v) => setChg({ ...chg, tendered: v, changeAmt: null })} />
                <button type="button" className="btn-ghost btn-sm" onClick={() => setChg({ ...chg, tendered: String(c.total), changeAmt: null })}>Montant exact</button>
                <CashChange noTendered value={chg} onChange={setChg} amount={c.total} currency={cur} rate={Number(s.rate) || 1} />
                {tendered > 0 && tendered + 0.004 < c.total && <Notice>Montant inférieur au total : rien ne sera enregistré comme paiement. La livraison ira « à vérifier » chez le responsable.</Notice>}
              </>
            ) : <Notice tone="green">Déjà payé : rien à collecter. Remettez simplement le colis.</Notice>}
            {err && <Notice tone="red">{err}</Notice>}
            <button className="btn-gold w-full" disabled={busy || (c.total > 0.004 && !(tendered > 0))} onClick={() => submit('ok')}>{busy ? '…' : c.total > 0.004 ? 'Livré — argent reçu' : 'Livré'}</button>
            <button className="btn-ghost w-full" onClick={() => setMode('fail')}>Livraison échouée</button>
          </div>
        )}
        {err && mode === 'fail' && <Notice tone="red">{err}</Notice>}
        {app.profile?.role !== 'livreur' && <Link className="block text-center text-xs underline" to={`/ventes/${s.id}`} onClick={onClose}>Voir la vente complète</Link>}
      </div>
    </Modal>
  )
}

import { convert, round2, saleSummary } from './calc.js'

export const FAIL_REASONS = {
  absent: 'Client absent / ne répond pas',
  adresse: 'Adresse introuvable',
  refuse: 'Client a refusé le colis',
  sans_argent: 'Client n’a pas l’argent',
  abime: 'Colis abîmé / problème d’article',
  autre: 'Autre raison'
}

// Ce que le client doit encore remettre au livreur à la porte (articles non payés + livraison non encore payée), dans la devise `cur`
export function amountsToCollect(s, cur) {
  const r = saleSummary(s)
  const rate = Number(s.rate) || 1
  const f = s.deliveryFee
  const feePaid = !!(f?.amount > 0) && (s.payments || []).some((p) => p.status !== 'annule' && p.type !== 'refund' && p.feeIncluded)
  const saleDue = s.status === 'annule' ? 0 : Math.max(0, r.balance)
  const feeDue = f?.amount > 0 && !feePaid && s.status !== 'annule' ? Number(f.amount) : 0
  const sale = round2(convert(saleDue, s.currency, cur, rate))
  const fee = round2(convert(feeDue, f?.currency || s.currency, cur, rate))
  return { sale, fee, total: round2(sale + fee), feePaid, rate }
}

export const deliveryState = (s) => s.deliveryResult?.status || (s.delivery === 'livre' ? 'livre' : 'attente')

// Numéro pour WhatsApp / appel : chiffres seulement ; un numéro haïtien à 8 chiffres reçoit l'indicatif 509
export function phoneDigits(p) {
  let d = String(p || '').replace(/[^\d+]/g, '')
  const plus = d.startsWith('+')
  d = d.replace(/\D/g, '')
  if (!d) return ''
  if (!plus && d.startsWith('00')) d = d.slice(2)
  else if (!plus && d.length === 8) d = '509' + d
  return d
}
export const waLink = (p) => { const d = phoneDigits(p); return d ? `https://wa.me/${d}` : '' }
export const telLink = (p) => { const d = phoneDigits(p); return d ? `tel:+${d}` : '' }

const addTo = (o, cur, v) => { o[cur] = round2((o[cur] || 0) + v) }
export const COURIER_STATUS = { contractuel: 'Contractuel', employe: 'Employé' }
export const courierStatusOf = (settings, courierId) => ((settings?.couriers || []).find((c) => c.id === courierId)?.status === 'employe' ? 'employe' : 'contractuel')

// Bilan d'un livreur sur une période : livraisons par statut, argent collecté, frais de livraison (toujours payés en HTG) et argent à remettre.
// Contractuel : garde ses frais (déduits de ce qu'il remet, frais réglés d'office). Employé : remet tout ; ses frais sont payés plus tard (mois / quinzaine).
export function courierStats(sales, from = '0000-00-00', to = '9999-12-31', status = 'contractuel') {
  const contract = status !== 'employe'
  const r = { total: 0, livre: 0, echoue: 0, verifier: 0, attente: 0, collected: {}, fees: {}, feesDue: {}, remit: {}, contract }
  ;(sales || []).forEach((s) => {
    if (!s || s.status === 'annule' || s.deletedAt || !s.deliveryFee) return
    const st = deliveryState(s)
    const d = (s.deliveryResult?.at || '').slice(0, 10) || s.date || ''
    if (st === 'attente') { r.attente++; r.total++; return }
    if (d < from || d > to) return
    r.total++; r[st]++
    const rate = Number(s.rate) || 1
    const c = s.deliveryResult?.collected
    const got = (st === 'livre' || st === 'verifier') && c?.amount > 0
    const f = s.deliveryFee
    const earns = f.amount > 0 && (st !== 'echoue' || s.deliveryResult?.feeKept)
    const feeHtg = earns ? round2(convert(Number(f.amount), f.currency || s.currency, 'HTG', rate)) : 0
    if (got) addTo(r.collected, c.currency || s.currency, Number(c.amount))
    if (feeHtg) { addTo(r.fees, 'HTG', feeHtg); if (!contract && !f.remittedAt) addTo(r.feesDue, 'HTG', feeHtg) }
    // argent à remettre à la boutique, par devise
    const cur = got ? (c.currency || s.currency) : 'HTG'
    const keep = contract && feeHtg ? round2(convert(feeHtg, 'HTG', cur, rate)) : 0
    if (got || keep) addTo(r.remit, cur, round2((got ? Number(c.amount) : 0) - keep))
  })
  return r
}

// Livreurs « perdus » : identifiants présents dans les ventes (deliveryFee.courierId) mais absents de la liste des livreurs.
// Permet de les remettre avec le même identifiant, donc de retrouver tout l'historique et le bilan.
export function orphanCouriers(sales, couriers) {
  const known = new Set((couriers || []).map((c) => c.id))
  const map = {}
  ;(sales || []).forEach((s) => {
    const f = s.deliveryFee
    const id = f && f.courierId
    if (!id || known.has(id)) return
    const o = map[id] || (map[id] = { id, names: {}, count: 0, last: '' })
    o.count += 1
    const n = String(f.courierName || '').trim()
    if (n) o.names[n] = (o.names[n] || 0) + 1
    const d = String(s.date || s.createdAtIso || '')
    if (d > o.last) o.last = d
  })
  return Object.values(map).map((o) => ({
    id: o.id,
    name: Object.keys(o.names).sort((a, b) => o.names[b] - o.names[a])[0] || 'Livreur sans nom',
    count: o.count,
    last: o.last
  })).sort((a, b) => b.count - a.count)
}

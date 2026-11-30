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

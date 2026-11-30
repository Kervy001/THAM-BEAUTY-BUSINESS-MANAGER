import test from 'node:test'
import assert from 'node:assert/strict'
import { amountsToCollect, deliveryState } from '../src/lib/delivery.js'

const sale = (o = {}) => ({ currency: 'USD', rate: 135, status: 'valide', lines: [{ id: 'a', qty: 1, unitPrice: 20, discount: { type: 'fixed', value: 0 }, qtyReturned: 0 }], globalDiscount: { type: 'fixed', value: 0 }, payments: [], ...o })

test('à collecter : articles + livraison (convertie)', () => {
  const s = sale({ deliveryFee: { amount: 675, currency: 'HTG', courierId: 'c1' } })
  const c = amountsToCollect(s, 'USD')
  assert.equal(c.sale, 20); assert.equal(c.fee, 5); assert.equal(c.total, 25)
  assert.equal(amountsToCollect(s, 'HTG').total, 20 * 135 + 675)
})
test('déjà payé avec la livraison : rien à collecter', () => {
  const s = sale({ deliveryFee: { amount: 675, currency: 'HTG' }, payments: [{ type: 'payment', amount: 20, currency: 'USD', rate: 135, method: 'Espèces', status: 'valide', feeIncluded: true }] })
  assert.equal(amountsToCollect(s, 'USD').total, 0)
})
test('articles payés mais livraison non payée : on collecte la livraison seulement', () => {
  const s = sale({ deliveryFee: { amount: 675, currency: 'HTG' }, payments: [{ type: 'payment', amount: 20, currency: 'USD', rate: 135, method: 'MonCash', status: 'valide' }] })
  const c = amountsToCollect(s, 'USD'); assert.equal(c.sale, 0); assert.equal(c.total, 5)
})
test('état de livraison', () => {
  assert.equal(deliveryState({}), 'attente')
  assert.equal(deliveryState({ delivery: 'livre' }), 'livre')
  assert.equal(deliveryState({ deliveryResult: { status: 'echoue' } }), 'echoue')
})

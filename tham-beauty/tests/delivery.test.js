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

import { phoneDigits, waLink, telLink, courierStats } from '../src/lib/delivery.js'
test('téléphone : indicatif 509 ajouté pour 8 chiffres', () => {
  assert.equal(phoneDigits('3712-3456'), '50937123456')
  assert.equal(phoneDigits('+509 3712 3456'), '50937123456')
  assert.equal(phoneDigits('509 3712 3456'), '50937123456')
  assert.equal(phoneDigits('0050937123456'), '50937123456')
  assert.equal(phoneDigits('+1 305 555 1212'), '13055551212')
  assert.equal(phoneDigits(''), '')
  assert.equal(waLink('37123456'), 'https://wa.me/50937123456'); assert.equal(telLink('37123456'), 'tel:+50937123456'); assert.equal(waLink(''), '')
})
test('bilan livreur contractuel / employé', () => {
  const fee = { amount: 300, currency: 'HTG', courierId: 'c1' }
  const rows = [
    sale({ date: '2026-12-01', deliveryFee: fee, deliveryResult: { status: 'livre', at: '2026-12-02T10:00:00Z', collected: { amount: 2800, currency: 'HTG' } } }),
    sale({ date: '2026-12-01', deliveryFee: fee, deliveryResult: { status: 'echoue', at: '2026-12-02T11:00:00Z', feeKept: false } }),
    sale({ date: '2026-12-03', deliveryFee: { ...fee, remittedAt: '2026-12-04' }, deliveryResult: { status: 'verifier', at: '2026-12-03T09:00:00Z', collected: { amount: 100, currency: 'HTG' } } }),
    sale({ date: '2026-12-04', deliveryFee: fee })
  ]
  const e = courierStats(rows, undefined, undefined, 'employe')
  assert.equal(e.total, 4); assert.equal(e.livre, 1); assert.equal(e.echoue, 1); assert.equal(e.verifier, 1); assert.equal(e.attente, 1)
  assert.equal(e.collected.HTG, 2900); assert.equal(e.fees.HTG, 600); assert.equal(e.feesDue.HTG, 300); assert.equal(e.remit.HTG, 2900)
  const c = courierStats(rows)
  assert.equal(c.fees.HTG, 600); assert.equal(c.feesDue.HTG, undefined); assert.equal(c.remit.HTG, 2900 - 600)
  const p = courierStats(rows, '2026-12-02', '2026-12-02'); assert.equal(p.livre, 1); assert.equal(p.verifier, 0); assert.equal(p.attente, 1)
})
test('frais en USD payés en gourdes ; contractuel : frais déjà payés par le client = la boutique lui doit', () => {
  const s = sale({ rate: 135, deliveryFee: { amount: 5, currency: 'USD', courierId: 'c1' }, deliveryResult: { status: 'livre', at: '2026-12-02T10:00:00Z', collected: { amount: 20, currency: 'USD' } } })
  const r = courierStats([s]); assert.equal(r.fees.HTG, 675); assert.equal(r.remit.USD, 15)
  const paid = sale({ rate: 135, deliveryFee: { amount: 300, currency: 'HTG', courierId: 'c1' }, deliveryResult: { status: 'livre', at: '2026-12-02T10:00:00Z' } })
  assert.equal(courierStats([paid]).remit.HTG, -300)
})

import { orphanCouriers } from '../src/lib/delivery.js'
test('orphanCouriers : retrouve les livreurs absents de la liste', () => {
  const sales = [
    { id: '1', date: '2026-12-01', deliveryFee: { courierId: 'old1', courierName: 'Jean' } },
    { id: '2', date: '2026-12-03', deliveryFee: { courierId: 'old1', courierName: 'Jean' } },
    { id: '3', date: '2026-12-04', deliveryFee: { courierId: 'new1', courierName: 'Jean' } },
    { id: '4', date: '2026-12-05' },
    { id: '5', date: '2026-12-06', deliveryFee: { amount: 5, courierId: '' } }
  ]
  const r = orphanCouriers(sales, [{ id: 'new1', name: 'Jean' }])
  assert.equal(r.length, 1)
  assert.deepEqual([r[0].id, r[0].name, r[0].count, r[0].last], ['old1', 'Jean', 2, '2026-12-03'])
})

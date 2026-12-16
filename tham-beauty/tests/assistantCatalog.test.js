import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCatalog, catalogKey } from '../src/lib/assistantCatalog.js'

const D = () => ({
  products: [
    { id: 'p1', name: 'Perruque 20"', category: 'Perruque', active: true, variants: [{ id: 'v1', label: 'Noir', price: 50, priceCurrency: 'USD', active: true, color: 'Noir' }, { id: 'v2', label: 'Brun', price: 0 }] },
    { id: 'p2', name: 'Parfum', variants: [{ id: 'v3', label: '50ml', price: 2700, priceCurrency: 'HTG' }] },
    { id: 'p3', name: 'Ancien', active: false, variants: [{ id: 'v4', label: 'x', price: 5 }] }
  ],
  projects: [{ id: 'j1', items: [
    { id: 'i1', label: 'Perruque 20"', productId: 'p1', variantId: 'v1', qtyReceived: 10, qtyOrdered: 10, unitCost: 12 },
    { id: 'i2', label: 'Parfum', productId: 'p2', variantId: 'v3', qtyReceived: 3, qtyOrdered: 3, unitCost: 5 }
  ] }],
  sales: [{ id: 's1', status: 'valide', lines: [{ itemId: 'i1', qty: 4, qtyReturned: 1 }, { itemId: 'i2', qty: 5 }] }],
  stockSales: null
})

test('catalogue : stock réel, prix en HTG, sans prix/inactif exclus', () => {
  const d = D()
  const c = buildCatalog(d, 135)
  assert.equal(c.items.length, 2)
  const per = c.items.find((i) => i.id === 'p1_v1')
  assert.equal(per.stock, 7) // 10 - 4 + 1
  assert.equal(per.priceHTG, 6750)
  assert.equal(per.detail, 'Noir')
  const par = c.items.find((i) => i.id === 'p2_v3')
  assert.equal(par.stock, 0) // jamais négatif
  assert.equal(par.priceHTG, 2700)
})
test('catalogue : aucune donnée sensible', () => {
  const s = JSON.stringify(buildCatalog(D(), 135))
  assert.ok(!/unitCost|supplier|cost|profit/i.test(s))
})
test('empreinte stable', () => {
  assert.equal(catalogKey(buildCatalog(D(), 135)), catalogKey(buildCatalog(D(), 135)))
  const d = D(); d.sales[0].lines[0].qty = 5
  assert.notEqual(catalogKey(buildCatalog(D(), 135)), catalogKey(buildCatalog(d, 135)))
})

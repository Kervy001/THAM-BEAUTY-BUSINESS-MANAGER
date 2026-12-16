import { stockRows } from './stockRows.js'

// Catalogue « public » pour l'assistant WhatsApp : seulement nom, prix et stock disponible.
// Jamais de coût d'achat, de fournisseur, de client ni de bénéfice.
const n = (x) => Number(x) || 0
const MAX_ITEMS = 2500

export function buildCatalog(D, rate) {
  const r = n(rate) || 1
  const stock = {}
  stockRows(D, null).forEach((row) => {
    if (!row.productId) return
    const k = `${row.productId}|${row.variantId || ''}`
    stock[k] = (stock[k] || 0) + n(row.expected)
  })
  const items = []
  ;(D.products || []).forEach((p) => {
    if (p.deletedAt || p.active === false) return
    ;(p.variants || []).forEach((v) => {
      if (v.active === false) return
      const price = n(v.price)
      if (!(price > 0)) return // sans prix : l'assistant ne doit rien inventer
      const cur = v.priceCurrency === 'HTG' ? 'HTG' : 'USD'
      const q = Math.max(0, Math.floor(stock[`${p.id}|${v.id}`] || 0))
      const detail = [v.color, v.size, v.texture, v.density, v.material, v.closure, v.detail].filter(Boolean).join(', ')
      items.push({
        id: `${p.id}_${v.id}`,
        name: String(p.name || '').slice(0, 80),
        variant: String(v.label || '').slice(0, 80),
        detail: detail.slice(0, 120),
        category: String(p.category || '').slice(0, 40),
        price,
        currency: cur,
        priceHTG: cur === 'HTG' ? Math.round(price) : Math.round(price * r),
        stock: q
      })
    })
  })
  items.sort((a, b) => a.name.localeCompare(b.name) || a.variant.localeCompare(b.variant))
  return { items: items.slice(0, MAX_ITEMS), rate: r, count: Math.min(items.length, MAX_ITEMS) }
}

// Empreinte simple : évite de réécrire le document si rien n'a changé
export const catalogKey = (c) => JSON.stringify([c.rate, c.items.map((i) => [i.id, i.name, i.variant, i.detail, i.price, i.currency, i.stock])])

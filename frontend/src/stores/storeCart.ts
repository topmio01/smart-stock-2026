import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
export interface StoreCartItem { slug: string; variantId?: number | string; name: string; price: number; priceLabel: string; tone: string; quantity: number; color?: string; size?: string; imageUrl?: string | null }
const STORAGE_KEY = 'jeffb-store-cart'
export const SHIPPING_FEE = 40
export const MAX_LINE_QUANTITY = 99
// One key per product + variant. Used by add/update/remove so they always target the same line.
export function cartKey(item: Pick<StoreCartItem, 'slug' | 'variantId'>) { return `${item.slug}:${item.variantId ?? 'default'}` }
function readItems(): StoreCartItem[] { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as StoreCartItem[] } catch { return [] } }
const clampQuantity = (quantity: number) => Math.min(MAX_LINE_QUANTITY, Math.max(0, Math.floor(quantity)))
export const useStoreCart = defineStore('store-cart', () => {
  const items = ref<StoreCartItem[]>(typeof window === 'undefined' ? [] : readItems())
  const itemCount = computed(() => items.value.reduce((sum, item) => sum + item.quantity, 0)); const subtotal = computed(() => items.value.reduce((sum, item) => sum + item.price * item.quantity, 0)); const shipping = computed(() => items.value.length ? SHIPPING_FEE : 0); const total = computed(() => subtotal.value + shipping.value)
  function persist() { if (typeof window !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(items.value)) }
  function find(key: string) { return items.value.find((entry) => cartKey(entry) === key) }
  function add(item: Omit<StoreCartItem, 'quantity'>, quantity = 1) { const found = find(cartKey(item)); if (found) { found.quantity = clampQuantity(found.quantity + quantity); if (item.imageUrl) found.imageUrl = item.imageUrl } else items.value.push({ ...item, quantity: clampQuantity(quantity) || 1 }); persist() }
  function update(key: string, quantity: number) { const item = find(key); if (!item) return; const next = clampQuantity(quantity); if (next <= 0) remove(key); else { item.quantity = next; persist() } }
  function remove(key: string) { items.value = items.value.filter((item) => cartKey(item) !== key); persist() }; function clear() { items.value = []; persist() }
  return { items, itemCount, subtotal, shipping, total, add, update, remove, clear, cartKey }
})

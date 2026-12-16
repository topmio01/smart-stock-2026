import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
export interface StoreCartItem { slug: string; variantId?: number | string; name: string; price: number; priceLabel: string; tone: string; quantity: number; color?: string; size?: string }
const STORAGE_KEY = 'jeffb-store-cart'
function readItems(): StoreCartItem[] { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as StoreCartItem[] } catch { return [] } }
export const useStoreCart = defineStore('store-cart', () => {
  const items = ref<StoreCartItem[]>(typeof window === 'undefined' ? [] : readItems())
  const itemCount = computed(() => items.value.reduce((sum, item) => sum + item.quantity, 0)); const subtotal = computed(() => items.value.reduce((sum, item) => sum + item.price * item.quantity, 0)); const shipping = computed(() => items.value.length ? 40 : 0); const total = computed(() => subtotal.value + shipping.value)
  function persist() { if (typeof window !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(items.value)) }
  function add(item: Omit<StoreCartItem, 'quantity'>, quantity = 1) { const found = items.value.find((entry) => entry.variantId === item.variantId && entry.slug === item.slug); if (found) found.quantity += quantity; else items.value.push({ ...item, quantity }); persist() }
  function update(slug: string, quantity: number, color?: string, size?: string) { const item = items.value.find((entry) => entry.slug === slug && entry.color === color && entry.size === size); if (!item) return; if (quantity <= 0) remove(slug, color, size); else { item.quantity = quantity; persist() } }
  function remove(slug: string, color?: string, size?: string) { items.value = items.value.filter((item) => !(item.slug === slug && item.color === color && item.size === size)); persist() }; function clear() { items.value = []; persist() }
  return { items, itemCount, subtotal, shipping, total, add, update, remove, clear }
})

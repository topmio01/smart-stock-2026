import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { api } from '../services/api'
import type { ApiEnvelope } from '../types/api'
import { customerCsrfHeaders } from '../services/session'
import { useCustomerAuthStore } from './customerAuth'

// Wishlist shared by every storefront page. Guests keep it in localStorage; after login
// the local list is merged into the account once and the server becomes the source of truth.
const LOCAL_KEY = 'jeffb-liked'
const readLocal = (): number[] => { try { return (JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]') as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0) } catch { return [] } }
const writeLocal = (ids: number[]) => localStorage.setItem(LOCAL_KEY, JSON.stringify(ids))

export const useFavoritesStore = defineStore('favorites', () => {
  const ids = ref<Set<number>>(new Set(typeof window === 'undefined' ? [] : readLocal()))
  const syncedFor = ref<string | null>(null)
  const count = computed(() => ids.value.size)
  const has = (id: number) => ids.value.has(id)

  async function sync() {
    const auth = useCustomerAuthStore()
    if (!auth.initialized) await auth.initialize()
    const customerId = auth.customer?.id ?? null
    if (!customerId) { ids.value = new Set(readLocal()); syncedFor.value = null; return }
    if (syncedFor.value === customerId) return
    try {
      const local = readLocal()
      if (local.length) {
        await api.post('/customer/favorites', { productIds: local }, { headers: customerCsrfHeaders() })
        writeLocal([])
      }
      const remote = (await api.get<ApiEnvelope<number[]>>('/customer/favorites/ids')).data.data
      ids.value = new Set(remote)
      syncedFor.value = customerId
    } catch { /* keep whatever we have; hearts still work locally */ }
  }

  async function toggle(id: number) {
    const auth = useCustomerAuthStore()
    const next = new Set(ids.value)
    const adding = !next.has(id)
    if (adding) next.add(id); else next.delete(id)
    ids.value = next // optimistic
    if (!auth.isAuthenticated) { writeLocal([...next]); return adding }
    try {
      if (adding) await api.post('/customer/favorites', { productId: id }, { headers: customerCsrfHeaders() })
      else await api.delete(`/customer/favorites/${id}`, { headers: customerCsrfHeaders() })
    } catch {
      const rollback = new Set(ids.value)
      if (adding) rollback.delete(id); else rollback.add(id)
      ids.value = rollback
    }
    return adding
  }

  function resetForLogout() { syncedFor.value = null; ids.value = new Set(readLocal()) }
  return { ids, count, has, sync, toggle, resetForLogout }
})

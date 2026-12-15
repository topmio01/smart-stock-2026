import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { apiMessage } from '../services/api'
import { authApi } from '../services/auth'
import { setAccessToken } from '../services/session'
import { warehousesApi } from '../services/inventory'
import type { AuthSnapshot, User, WarehouseAccess } from '../types/api'

export const useAuthStore = defineStore('auth', () => {
  const accessToken = ref<string | null>(null)
  const user = ref<User | null>(null)
  const permissions = ref<string[]>([])
  const warehouses = ref<WarehouseAccess[]>([])
  const initialized = ref(false)
  const isLoading = ref(false)
  const isAuthenticated = computed(() => Boolean(accessToken.value && user.value))

  async function applySnapshot(snapshot: AuthSnapshot) {
    user.value = { id: snapshot.id, email: snapshot.email, fullName: snapshot.displayName, status: snapshot.status, roles: snapshot.roles ?? [] }
    permissions.value = snapshot.permissions ?? []
    await hydrateWarehouses(snapshot.warehouseIds ?? [])
  }

  async function hydrateWarehouses(warehouseIds: string[]) {
    try {
      const available = await warehousesApi.list()
      const allowed = new Set(warehouseIds)
      warehouses.value = available.filter((warehouse) => allowed.has(warehouse.id))
    } catch {
      warehouses.value = []
    }
  }

  function clearSession() {
    accessToken.value = null
    user.value = null
    permissions.value = []
    warehouses.value = []
    setAccessToken(null)
  }

  async function initialize() {
    if (initialized.value || isLoading.value) return
    isLoading.value = true
    try {
      const renewed = await authApi.refresh()
      accessToken.value = renewed.accessToken
      setAccessToken(renewed.accessToken)
      await applySnapshot(await authApi.me())
    } catch {
      clearSession()
    } finally {
      initialized.value = true
      isLoading.value = false
    }
  }

  async function login(email: string, password: string) {
    isLoading.value = true
    try {
      const result = await authApi.login(email, password)
      accessToken.value = result.accessToken
      setAccessToken(result.accessToken)
      await applySnapshot(await authApi.me())
      initialized.value = true
    } catch (error) {
      clearSession()
      throw new Error(apiMessage(error, 'Login failed'), { cause: error })
    } finally {
      isLoading.value = false
    }
  }

  async function logout() {
    await authApi.logout()
    clearSession()
    initialized.value = true
  }

  function hasPermission(permission?: string) {
    if (!permission) return true
    return permissions.value.includes(permission)
  }

  return { accessToken, user, permissions, warehouses, initialized, isLoading, isAuthenticated, initialize, login, logout, clearSession, hasPermission }
})

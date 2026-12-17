import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { api, apiMessage } from '../services/api'
import { customerCsrfHeaders, setCustomerSessionToken } from '../services/session'
import type { ApiEnvelope } from '../types/api'

export interface CustomerIdentity { id: string; phoneMasked: string; displayName: string | null; forcePinChange: boolean }
interface CustomerAuthResponse { customer: CustomerIdentity; expiresAt: string; sessionToken?: string }

// Order snapshots in this tab must not outlive the session (shared computers).
function clearOrderCache() {
  if (typeof sessionStorage === 'undefined') return
  for (const key of Object.keys(sessionStorage)) if (key.startsWith('jeffb-order:') || key.startsWith('jeffb-payment:')) sessionStorage.removeItem(key)
}

export const useCustomerAuthStore = defineStore('customerAuth', () => {
  const customer = ref<CustomerIdentity | null>(null)
  const initialized = ref(false)
  const loading = ref(false)
  const isAuthenticated = computed(() => Boolean(customer.value))

  async function initialize() {
    if (loading.value) return
    loading.value = true
    try { customer.value = (await api.get<ApiEnvelope<CustomerIdentity>>('/customer/auth/me')).data.data } catch { customer.value = null }
    finally { initialized.value = true; loading.value = false }
  }

  async function refresh() {
    try { customer.value = (await api.get<ApiEnvelope<CustomerIdentity>>('/customer/auth/me')).data.data; initialized.value = true; return true }
    catch { customer.value = null; initialized.value = true; return false }
  }

  async function login(phone: string, pin: string) {
    loading.value = true
    try { const result = (await api.post<ApiEnvelope<CustomerAuthResponse>>('/customer/auth/login', { phone, pin })).data.data; setCustomerSessionToken(result.sessionToken ?? null); customer.value = result.customer; initialized.value = true }
    catch (error) { throw new Error(apiMessage(error, 'เข้าสู่ระบบไม่สำเร็จ'), { cause: error }) }
    finally { loading.value = false }
  }

  async function register(phone: string, pin: string, confirmPin: string, displayName?: string) {
    loading.value = true
    try { const result = (await api.post<ApiEnvelope<CustomerAuthResponse>>('/customer/auth/register', { phone, pin, confirmPin, privacyConsent: true, displayName })).data.data; setCustomerSessionToken(result.sessionToken ?? null); customer.value = result.customer; initialized.value = true }
    catch (error) { throw new Error(apiMessage(error, 'สมัครสมาชิกไม่สำเร็จ'), { cause: error }) }
    finally { loading.value = false }
  }

  async function logout() { try { await api.post('/customer/auth/logout', {}, { headers: customerCsrfHeaders() }) } finally { setCustomerSessionToken(null); customer.value = null; initialized.value = true; clearOrderCache() } }
  return { customer, initialized, loading, isAuthenticated, initialize, refresh, login, register, logout }
})

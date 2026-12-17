let accessToken: string | null = null

export function getAccessToken() {
  return accessToken
}

export function setAccessToken(value: string | null) {
  accessToken = value
}

export function getCsrfToken() {
  if (typeof document === 'undefined') return null
  const cookie = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith('csrfToken=') || part.startsWith('customerCsrf='))
  if (!cookie) return null
  try { return decodeURIComponent(cookie.slice(cookie.startsWith('customerCsrf=') ? 'customerCsrf='.length : 'csrfToken='.length)) } catch { return null }
}

export function csrfHeaders() {
  const token = getCsrfToken()
  return token ? { 'X-CSRF-Token': token } : {}
}

export function customerCsrfHeaders() {
  if (typeof document === 'undefined') return {}
  const cookie = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith('customerCsrf='))
  if (!cookie) return {}
  try { return { 'X-CSRF-Token': decodeURIComponent(cookie.slice('customerCsrf='.length)) } } catch { return {} }
}

const CUSTOMER_SESSION_STORAGE_KEY = 'jeffb-customer-session'
export function getCustomerSessionToken() {
  if (typeof sessionStorage === 'undefined') return null
  return sessionStorage.getItem(CUSTOMER_SESSION_STORAGE_KEY)
}
export function setCustomerSessionToken(value: string | null) {
  if (typeof sessionStorage === 'undefined') return
  if (value) sessionStorage.setItem(CUSTOMER_SESSION_STORAGE_KEY, value)
  else sessionStorage.removeItem(CUSTOMER_SESSION_STORAGE_KEY)
}

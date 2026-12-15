let accessToken: string | null = null

export function getAccessToken() {
  return accessToken
}

export function setAccessToken(value: string | null) {
  accessToken = value
}

export function getCsrfToken() {
  if (typeof document === 'undefined') return null
  const cookie = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith('csrfToken='))
  if (!cookie) return null
  try { return decodeURIComponent(cookie.slice('csrfToken='.length)) } catch { return null }
}

export function csrfHeaders() {
  const token = getCsrfToken()
  return token ? { 'X-CSRF-Token': token } : {}
}

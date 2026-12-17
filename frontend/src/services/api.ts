import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'
import type { ApiEnvelope, ApiErrorEnvelope, RefreshResponse } from '../types/api'
import { csrfHeaders, getAccessToken, getCustomerSessionToken, setAccessToken } from './session'

const baseURL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '')

export const api = axios.create({
  baseURL,
  withCredentials: true,
  headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
})

let refreshInFlight: Promise<string | null> | null = null

async function refreshAccessToken() {
  if (!refreshInFlight) {
    refreshInFlight = axios.post<ApiEnvelope<RefreshResponse>>(`${baseURL}/auth/refresh`, {}, { withCredentials: true, headers: csrfHeaders() })
      .then((response) => {
        const token = response.data.data.accessToken
        setAccessToken(token)
        return token
      })
      .catch(() => {
        setAccessToken(null)
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('auth:expired'))
        return null
      })
      .finally(() => { refreshInFlight = null })
  }
  return refreshInFlight
}

api.interceptors.request.use((config) => {
  const token = getAccessToken()
  if (token) config.headers.set('Authorization', `Bearer ${token}`)
  const customerSession = getCustomerSessionToken()
  if (customerSession && config.url?.includes('/customer/')) config.headers.set('X-Customer-Session', customerSession)
  return config
})

api.interceptors.response.use(
  (response) => response,
  async (unknownError: AxiosError<ApiErrorEnvelope>) => {
    const config = unknownError.config as (InternalAxiosRequestConfig & { _refreshAttempted?: boolean }) | undefined
    const requestUrl = config?.url ?? ''
    const isAuthRequest = ['/auth/login', '/auth/refresh', '/auth/logout', '/customer/auth/'].some((path) => requestUrl.includes(path))
    if (unknownError.response?.status !== 401 || !config || isAuthRequest || config._refreshAttempted) {
      return Promise.reject(unknownError)
    }
    config._refreshAttempted = true
    const token = await refreshAccessToken()
    if (!token) return Promise.reject(unknownError)
    config.headers.set('Authorization', `Bearer ${token}`)
    return api.request(config)
  },
)

export function apiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError<ApiErrorEnvelope>(error)) {
    return error.response?.data?.error?.message || fallback
  }
  return error instanceof Error ? error.message : fallback
}

export function apiStatus(error: unknown) {
  return axios.isAxiosError(error) ? error.response?.status : undefined
}

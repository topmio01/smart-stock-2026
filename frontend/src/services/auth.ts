import { api } from './api'
import type { ApiEnvelope, AuthSnapshot, LoginResponse, RefreshResponse } from '../types/api'
import { csrfHeaders } from './session'

export const authApi = {
  async login(email: string, password: string) {
    const response = await api.post<ApiEnvelope<LoginResponse>>('/auth/login', { email, password })
    return response.data.data
  },
  async refresh() {
    const response = await api.post<ApiEnvelope<RefreshResponse>>('/auth/refresh', {}, { withCredentials: true, headers: csrfHeaders() })
    return response.data.data
  },
  async logout() {
    await api.post('/auth/logout', {}, { withCredentials: true, headers: csrfHeaders() })
  },
  async me() {
    const response = await api.get<ApiEnvelope<AuthSnapshot>>('/auth/me')
    return response.data.data
  },
}

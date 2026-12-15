import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { api, apiMessage, apiStatus } from '../services/api'
import { inventoryApi } from '../services/inventory'
import type { NotificationItem } from '../types/api'

export const useNotificationsStore = defineStore('notifications', () => {
  const items = ref<NotificationItem[]>([])
  const loading = ref(false)
  const error = ref('')
  const unavailable = ref(false)
  const readFilter = ref<'all' | 'read' | 'unread'>('all')
  const severityFilter = ref<NotificationItem['level'] | undefined>()
  const unreadCount = computed(() => items.value.filter((item) => !item.readAt).length)

  async function load() {
    loading.value = true
    error.value = ''
    unavailable.value = false
    try {
      items.value = await inventoryApi.notifications({
        read: readFilter.value === 'all' ? undefined : readFilter.value === 'read',
        severity: severityFilter.value,
        page: 1,
      })
    } catch (cause) {
      unavailable.value = apiStatus(cause) === 404
      error.value = unavailable.value ? 'featureNotAvailableDescription' : apiMessage(cause, 'Could not load notifications')
    } finally { loading.value = false }
  }

  async function markRead(id: string) {
    try {
      await api.post(`/notifications/${id}/read`)
      const item = items.value.find((notification) => notification.id === id)
      if (item) item.readAt = new Date().toISOString()
    } catch (cause) {
      error.value = apiMessage(cause, 'Could not update notification')
    }
  }

  async function markAllRead() {
    error.value = ''
    try {
      await api.post('/notifications/read-all')
      const readAt = new Date().toISOString()
      for (const item of items.value) item.readAt ??= readAt
    } catch (cause) { error.value = apiMessage(cause, 'Could not update notifications') }
  }

  return { items, loading, error, unavailable, unreadCount, readFilter, severityFilter, load, markRead, markAllRead }
})

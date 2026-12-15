import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { AppLocale, AppTheme } from '../types/api'

function readPreference<T extends string>(key: string, fallback: T): T {
  try { return (localStorage.getItem(key) as T | null) ?? fallback } catch { return fallback }
}

export const useUiStore = defineStore('ui', () => {
  const locale = ref<AppLocale>(readPreference('smart-stock.locale', 'th'))
  const theme = ref<AppTheme>(readPreference('smart-stock.theme', 'light'))
  const sidebarCollapsed = ref(false)
  const mobileNavOpen = ref(false)
  const isDark = computed(() => theme.value === 'dark')

  watch(locale, (value) => localStorage.setItem('smart-stock.locale', value), { immediate: true })
  watch(theme, (value) => {
    localStorage.setItem('smart-stock.theme', value)
    document.documentElement.classList.toggle('dark', value === 'dark')
  }, { immediate: true })

  function toggleTheme() { theme.value = isDark.value ? 'light' : 'dark' }
  function toggleLocale() { locale.value = locale.value === 'th' ? 'en' : 'th' }

  return { locale, theme, sidebarCollapsed, mobileNavOpen, isDark, toggleTheme, toggleLocale }
})

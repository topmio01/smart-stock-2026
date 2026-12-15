<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'
import { ConfigProvider, theme as antTheme } from 'ant-design-vue'
import { RouterView, useRouter } from 'vue-router'
import { useAuthStore } from './stores/auth'
import { useUiStore } from './stores/ui'

const auth = useAuthStore()
const ui = useUiStore()
const router = useRouter()
const themeConfig = () => ({ algorithm: ui.isDark ? antTheme.darkAlgorithm : antTheme.defaultAlgorithm })
const onExpired = () => {
  const redirect = router.currentRoute.value.fullPath
  auth.clearSession()
  void router.replace({ name: 'login', query: { redirect } })
}

watch(() => ui.locale, (locale) => { document.documentElement.lang = locale }, { immediate: true })

onMounted(() => window.addEventListener('auth:expired', onExpired))
onBeforeUnmount(() => window.removeEventListener('auth:expired', onExpired))
</script>

<template>
  <ConfigProvider :theme="themeConfig()">
    <RouterView />
  </ConfigProvider>
</template>


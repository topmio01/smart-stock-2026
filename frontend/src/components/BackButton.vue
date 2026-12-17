<script setup lang="ts">
import { useRouter } from 'vue-router'
import { ArrowLeft } from '@lucide/vue'

// "Back" that returns to the previous page in this tab, or a sensible fallback
// (e.g. when the page was opened directly from a link or a new tab).
const props = withDefaults(defineProps<{ fallback?: string; label?: string }>(), { fallback: '/', label: 'ย้อนกลับ' })
const router = useRouter()
function goBack() {
  const state = window.history.state as { back?: string | null } | null
  if (state?.back) router.back()
  else void router.push(props.fallback)
}
</script>

<template>
  <button type="button" class="back-button" @click="goBack"><ArrowLeft :size="16" /> {{ label }}</button>
</template>

<style scoped>
.back-button { display: inline-flex; align-items: center; gap: 6px; height: 38px; padding: 0 14px 0 10px; border: 1px solid #efe6cc; border-radius: 999px; background: #fff; color: #332600; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; transition: background .15s, border-color .15s; }
.back-button:hover { background: #fff8dc; border-color: #f5c842; }
.back-button:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(245, 180, 0, .45); }
.back-button :deep(svg) { color: #b17d00; transition: transform .15s; }
.back-button:hover :deep(svg) { transform: translateX(-2px); }
</style>

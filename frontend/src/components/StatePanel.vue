<script setup lang="ts">
import { AlertCircle, Inbox, LoaderCircle, RotateCcw } from '@lucide/vue'
import { useI18n } from '../utils/i18n'

withDefaults(defineProps<{ state: 'loading' | 'empty' | 'error'; title?: string; description?: string; compact?: boolean }>(), { compact: false })
const emit = defineEmits<{ retry: [] }>()
const { t } = useI18n()
</script>

<template>
  <div v-if="state === 'loading'" class="state-panel" :class="{ compact }" aria-live="polite">
    <span class="state-icon state-loading"><LoaderCircle :size="20" /></span>
    <div class="state-copy"><strong>{{ title || t('loading') }}</strong><span class="skeleton-bar"></span></div>
  </div>
  <div v-else class="state-panel" :class="[{ compact }, `state-${state}`]" role="status">
    <span class="state-icon"><AlertCircle v-if="state === 'error'" :size="20" /><Inbox v-else :size="20" /></span>
    <div class="state-copy"><strong>{{ title || (state === 'error' ? t('errorTitle') : t('empty')) }}</strong><span>{{ description || (state === 'error' ? t('noDataConnection') : t('emptyDescription')) }}</span></div>
    <a-button v-if="state === 'error'" size="small" @click="emit('retry')"><RotateCcw :size="14" /> {{ t('retry') }}</a-button>
  </div>
</template>

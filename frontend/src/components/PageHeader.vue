<script setup lang="ts">
import type { TranslationKey } from '../utils/i18n'
import { useI18n } from '../utils/i18n'

// Shared admin page title. Same look as the Orders page: small brand eyebrow,
// large title, muted subtitle, and actions aligned to the right.
withDefaults(defineProps<{ titleKey: TranslationKey; subtitleKey?: TranslationKey; eyebrow?: string }>(), { eyebrow: 'JEFFB STORE' })
const { t } = useI18n()
</script>

<template>
  <div class="page-header">
    <div><p class="page-eyebrow">{{ eyebrow }}</p><h1>{{ t(titleKey) }}</h1><p v-if="subtitleKey" class="page-subtitle">{{ t(subtitleKey) }}</p></div>
    <slot />
  </div>
</template>

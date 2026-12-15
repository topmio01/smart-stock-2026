<script setup lang="ts">
import type { TranslationKey } from '../utils/i18n'
import { useI18n } from '../utils/i18n'

defineProps<{ titleKey: TranslationKey; subtitleKey?: TranslationKey }>()
const { t } = useI18n()
</script>

<template>
  <div class="page-header">
    <div><h1>{{ t(titleKey) }}</h1><p v-if="subtitleKey">{{ t(subtitleKey) }}</p></div>
    <slot />
  </div>
</template>

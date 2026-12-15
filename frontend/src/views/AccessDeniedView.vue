<script setup lang="ts">
import { LockKeyhole } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import { useI18n } from '../utils/i18n'

const { t } = useI18n()
</script>

<template><main class="standalone-state"><span class="standalone-icon"><LockKeyhole :size="24" /></span><h1>403</h1><p>{{ t('forbidden') }}</p><RouterLink to="/dashboard" class="text-link">{{ t('goDashboard') }}</RouterLink></main></template>

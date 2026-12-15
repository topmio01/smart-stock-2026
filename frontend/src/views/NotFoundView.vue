<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { useI18n } from '../utils/i18n'

const { t } = useI18n()
</script>

<template><main class="standalone-state"><h1>404</h1><p>{{ t('pageNotFound') }}</p><RouterLink to="/dashboard" class="text-link">{{ t('goDashboard') }}</RouterLink></main></template>

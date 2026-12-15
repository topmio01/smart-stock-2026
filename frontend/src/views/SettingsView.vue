<script setup lang="ts">
import { Moon, Sun, Languages, Warehouse } from '@lucide/vue'
import { useAuthStore } from '../stores/auth'
import { useUiStore } from '../stores/ui'
import { useI18n } from '../utils/i18n'
import PageHeader from '../components/PageHeader.vue'

const auth = useAuthStore()
const ui = useUiStore()
const { t } = useI18n()
</script>

<template>
  <div class="view-stack"><PageHeader title-key="settings" subtitle-key="overview" /><section class="surface-card settings-card"><h2>{{ ui.locale === 'th' ? 'การแสดงผล' : 'Appearance' }}</h2><div class="settings-row"><span class="settings-icon"><component :is="ui.isDark ? Moon : Sun" :size="18" /></span><div class="settings-copy"><strong>{{ t('theme') }}</strong><small>{{ ui.isDark ? t('dark') : t('light') }}</small></div><a-switch :checked="ui.isDark" @change="ui.toggleTheme" /></div><div class="settings-row"><span class="settings-icon"><Languages :size="18" /></span><div class="settings-copy"><strong>{{ t('language') }}</strong><small>{{ ui.locale === 'th' ? 'ภาษาไทย' : 'English' }}</small></div><a-button @click="ui.toggleLocale">{{ ui.locale === 'th' ? 'English' : 'ภาษาไทย' }}</a-button></div><h2 class="settings-subheading">{{ t('warehouses') }}</h2><div v-if="!auth.warehouses.length" class="settings-muted">{{ t('noPermission') }}</div><div v-for="warehouse in auth.warehouses" :key="warehouse.id" class="settings-row"><span class="settings-icon"><Warehouse :size="18" /></span><div class="settings-copy"><strong>{{ warehouse.name }}</strong><small>{{ warehouse.code }}</small></div><a-tag color="blue">{{ t('active') }}</a-tag></div><div class="timezone-note">{{ ui.locale === 'th' ? 'เวลาในระบบ' : 'System timezone' }}: Asia/Bangkok · THB</div></section></div>
</template>

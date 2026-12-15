<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, apiMessage } from '../services/api'
import type { ApiEnvelope, PageResultMeta } from '../types/api'
import { useI18n } from '../utils/i18n'
import PageHeader from '../components/PageHeader.vue'
import StatePanel from '../components/StatePanel.vue'

interface UserAccount { id: string; email: string; fullName: string; roles: string[]; status: 'ACTIVE' | 'INACTIVE'; createdAt: string }
const { t } = useI18n()
const users = ref<UserAccount[]>([])
const loading = ref(true)
const error = ref('')
const meta = ref<PageResultMeta>({ page: 1, limit: 20, total: 0, totalPages: 0 })

async function load() {
  loading.value = true
  error.value = ''
  try {
    const response = await api.get<ApiEnvelope<UserAccount[]>>('/users', { params: { page: meta.value.page, limit: meta.value.limit } })
    users.value = response.data.data
    meta.value = response.data.meta ? { page: response.data.meta.page, limit: response.data.meta.pageSize, total: response.data.meta.totalItems, totalPages: response.data.meta.totalPages } : meta.value
  } catch (cause) { error.value = apiMessage(cause, t('errorTitle')) }
  finally { loading.value = false }
}

onMounted(() => { void load() })
</script>

<template>
  <div class="view-stack"><PageHeader title-key="users" subtitle-key="overview" /><section class="surface-card product-list-card"><StatePanel v-if="error" state="error" :description="error" @retry="load" /><StatePanel v-else-if="loading && !users.length" state="loading" /><StatePanel v-else-if="!users.length" state="empty" :description="t('emptyDescription')" /><a-table v-else :data-source="users" :pagination="false" :row-key="'id'" :scroll="{ x: 700 }"><a-table-column key="fullName" :title="t('profile')" data-index="fullName" /><a-table-column key="email" :title="t('email')" data-index="email" /><a-table-column key="roles" :title="t('users')"><template #default="{ record }"><a-tag v-for="role in record.roles" :key="role">{{ role }}</a-tag></template></a-table-column><a-table-column key="status" :title="t('status')"><template #default="{ record }"><a-tag :color="record.status === 'ACTIVE' ? 'green' : 'default'">{{ record.status === 'ACTIVE' ? t('active') : t('inactive') }}</a-tag></template></a-table-column></a-table><div class="table-pagination"><span>{{ t('records') }}: {{ meta.total }}</span><a-pagination v-model:current="meta.page" :page-size="meta.limit" :total="meta.total" @change="load" /></div></section></div>
</template>


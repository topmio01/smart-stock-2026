<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { message } from 'ant-design-vue'
import { Save, ShieldCheck } from '@lucide/vue'
import { api, apiMessage } from '../services/api'
import type { ApiEnvelope } from '../types/api'
import { useI18n } from '../utils/i18n'
import PageHeader from '../components/PageHeader.vue'
import StatePanel from '../components/StatePanel.vue'

interface Permission { id: string; code: string; module: string; action: string; description?: string }
interface Role { id: string; code: string; name: string; description?: string; isSystem?: boolean; permissions?: Permission[] }
interface Options { roles: Role[]; permissions: Permission[] }
const { t } = useI18n()
const roles = ref<Role[]>([]); const permissions = ref<Permission[]>([]); const selectedRoleId = ref(''); const selectedPermissionIds = ref<string[]>([])
const loading = ref(true); const saving = ref(false); const error = ref('')
const selectedRole = computed(() => roles.value.find((role) => String(role.id) === selectedRoleId.value))
const groupedPermissions = computed(() => { const groups = new Map<string, Permission[]>(); for (const permission of permissions.value) groups.set(permission.module, [...(groups.get(permission.module) ?? []), permission]); return [...groups.entries()].map(([module, items]) => ({ module, items })) })
async function loadOptions() { loading.value = true; error.value = ''; try { const response = await api.get<ApiEnvelope<Options>>('/users/options'); roles.value = response.data.data.roles; permissions.value = response.data.data.permissions; if (!selectedRoleId.value && roles.value.length) selectedRoleId.value = String(roles.value[0].id); await loadRolePermissions() } catch (cause) { error.value = apiMessage(cause, t('errorTitle')) } finally { loading.value = false } }
async function loadRolePermissions() { if (!selectedRoleId.value) return; try { const response = await api.get<ApiEnvelope<{ permissionIds: string[] }>>(`/users/roles/${selectedRoleId.value}/permissions`); selectedPermissionIds.value = response.data.data.permissionIds } catch (cause) { message.error(apiMessage(cause, t('errorTitle'))) } }
function groupSelected(items: Permission[]) { return items.filter((item) => selectedPermissionIds.value.includes(String(item.id))).length }
function isGroupSelected(items: Permission[]) { return items.length > 0 && groupSelected(items) === items.length }
function toggleGroup(items: Permission[], checked: boolean) { const ids = new Set(selectedPermissionIds.value); items.forEach((item) => checked ? ids.add(String(item.id)) : ids.delete(String(item.id))); selectedPermissionIds.value = [...ids] }
async function save() { if (!selectedRole.value || (selectedRole.value.isSystem && selectedRole.value.code === 'SUPER_ADMIN')) return; saving.value = true; try { await api.put(`/users/roles/${selectedRoleId.value}/permissions`, { permissionIds: selectedPermissionIds.value }); message.success('Permissions saved successfully') } catch (cause) { message.error(apiMessage(cause, t('failedSave'))) } finally { saving.value = false } }
onMounted(() => { void loadOptions() })
</script>
<template>
  <div class="view-stack">
    <PageHeader title-key="rolePermissions" subtitle-key="overview"><a-button type="primary" :loading="saving" :disabled="!selectedRole || selectedRole.isSystem && selectedRole.code === 'SUPER_ADMIN'" @click="save"><Save :size="15" /> {{ t('save') }}</a-button></PageHeader>
    <StatePanel v-if="error" state="error" :description="error" @retry="loadOptions" />
    <template v-else-if="!loading">
      <section class="surface-card role-permission-toolbar"><div class="role-permission-intro"><span class="role-permission-icon"><ShieldCheck :size="20" /></span><div><strong>กำหนดสิทธิ์ตาม Role</strong><small>เลือกชุดสิทธิ์ที่ผู้ใช้ใน Role นี้สามารถใช้งานได้</small></div></div><a-select v-model:value="selectedRoleId" class="role-selector" @change="loadRolePermissions"><a-select-option v-for="role in roles" :key="role.id" :value="String(role.id)">{{ role.code }} · {{ role.name }}</a-select-option></a-select></section>
      <section v-if="selectedRole" class="surface-card role-permission-card"><div class="surface-heading"><div><h2>{{ selectedRole.name }}</h2><p>{{ selectedRole.description || 'กำหนดสิทธิ์แบบละเอียดตามโมดูล' }}</p></div><a-tag v-if="selectedRole.isSystem" color="gold">System role</a-tag><span class="permission-count">{{ selectedPermissionIds.length }} / {{ permissions.length }} permissions</span></div><a-alert v-if="selectedRole.isSystem && selectedRole.code === 'SUPER_ADMIN'" type="warning" show-icon message="SUPER_ADMIN มีสิทธิ์ทั้งหมดและไม่สามารถแก้ไขได้" /><div class="permission-groups"><div v-for="group in groupedPermissions" :key="group.module" class="permission-group"><div class="permission-group-heading"><strong>{{ group.module }}</strong><span>{{ groupSelected(group.items) }} / {{ group.items.length }}</span><a-checkbox :checked="isGroupSelected(group.items)" :disabled="selectedRole.isSystem && selectedRole.code === 'SUPER_ADMIN'" @change="(event: any) => toggleGroup(group.items, event.target.checked)">ทั้งหมด</a-checkbox></div><div class="permission-list"><a-checkbox v-for="permission in group.items" :key="permission.id" :checked="selectedPermissionIds.includes(String(permission.id))" :disabled="selectedRole.isSystem && selectedRole.code === 'SUPER_ADMIN'" @change="(event: any) => toggleGroup([permission], event.target.checked)"><span class="permission-copy"><b>{{ permission.action }}</b><small>{{ permission.code }}<template v-if="permission.description"> · {{ permission.description }}</template></small></span></a-checkbox></div></div></div></section>
    </template>
    <StatePanel v-else state="loading" />
  </div>
</template>

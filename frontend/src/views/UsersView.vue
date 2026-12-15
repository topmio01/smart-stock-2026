<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { Edit3, Plus, ShieldCheck } from '@lucide/vue'
import { api, apiMessage } from '../services/api'
import type { ApiEnvelope, PageResultMeta } from '../types/api'
import { useI18n } from '../utils/i18n'
import { useAuthStore } from '../stores/auth'
import PageHeader from '../components/PageHeader.vue'
import StatePanel from '../components/StatePanel.vue'

interface UserAccount { id: string; email: string; fullName: string; roles: string[]; permissions: string[]; warehouses: { id: string; code: string; name: string }[]; status: 'ACTIVE' | 'INACTIVE'; createdAt: string }
interface RoleOption { id: string; code: string; name: string; description?: string; permissions: { code: string }[] }
interface PermissionOption { id: string; code: string; module: string; action: string; description?: string }
interface WarehouseOption { id: string; code: string; name: string }

const { t } = useI18n()
const auth = useAuthStore()
const users = ref<UserAccount[]>([])
const roles = ref<RoleOption[]>([])
const permissions = ref<PermissionOption[]>([])
const warehouses = ref<WarehouseOption[]>([])
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const formError = ref('')
const modalOpen = ref(false)
const editingId = ref<string | null>(null)
const meta = ref<PageResultMeta>({ page: 1, limit: 20, total: 0, totalPages: 0 })
const form = reactive({ email: '', displayName: '', password: '', roleIds: [] as string[], warehouseIds: [] as string[], status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE' })
const selectedRoleId = computed({ get: () => form.roleIds[0] || undefined, set: (value: string | undefined) => { form.roleIds = value ? [value] : [] } })

function resetForm() { editingId.value = null; Object.assign(form, { email: '', displayName: '', password: '', roleIds: [], warehouseIds: [], status: 'ACTIVE' }); formError.value = '' }
function openCreate() { resetForm(); modalOpen.value = true }
function openEdit(user: UserAccount) { editingId.value = user.id; Object.assign(form, { email: user.email, displayName: user.fullName, password: '', roleIds: roles.value.filter((role) => user.roles.includes(role.code)).map((role) => String(role.id)), warehouseIds: user.warehouses.map((warehouse) => String(warehouse.id)), status: user.status }); formError.value = ''; modalOpen.value = true }
function rolePermissions(roleIds: string[]) { return [...new Set(roles.value.filter((role) => roleIds.includes(String(role.id))).flatMap((role) => role.permissions.map((permission) => permission.code)))] }
function roleLabel(role: RoleOption) { return `${role.code} · ${role.name}` }

async function load() {
  loading.value = true; error.value = ''
  try {
    const response = await api.get<ApiEnvelope<UserAccount[]>>('/users', { params: { page: meta.value.page, limit: meta.value.limit } })
    users.value = response.data.data
    if (response.data.meta) meta.value = { page: response.data.meta.page, limit: response.data.meta.pageSize, total: response.data.meta.totalItems, totalPages: response.data.meta.totalPages }
  } catch (cause) { error.value = apiMessage(cause, t('errorTitle')) } finally { loading.value = false }
}

async function loadOptions() {
  try {
    const response = await api.get<ApiEnvelope<{ roles: RoleOption[]; permissions: PermissionOption[]; warehouses: WarehouseOption[] }>>('/users/options')
    roles.value = response.data.data.roles; permissions.value = response.data.data.permissions; warehouses.value = response.data.data.warehouses
  } catch (cause) { message.error(apiMessage(cause, t('errorTitle'))) }
}

async function saveUser() {
  formError.value = ''
  if (!form.email || !form.displayName || (!editingId.value && form.password.length < 12) || (editingId.value && form.password && form.password.length < 12) || !form.roleIds.length) { formError.value = t('validationRequired'); return }
  saving.value = true
  try {
    if (editingId.value) await api.put(`/users/${editingId.value}`, { displayName: form.displayName, password: form.password || undefined, roleIds: form.roleIds, warehouseIds: form.warehouseIds, status: form.status })
    else await api.post('/users', form)
    modalOpen.value = false; await load(); message.success(uiLocale() === 'th' ? 'สร้างผู้ใช้สำเร็จ' : 'User created successfully')
  } catch (cause) { formError.value = apiMessage(cause, t('errorTitle')) } finally { saving.value = false }
}

function uiLocale() { return document.documentElement.lang || 'en' }
onMounted(() => { void load(); void loadOptions(); })
</script>

<template>
  <div class="view-stack">
    <PageHeader title-key="users" subtitle-key="overview">
      <a-button v-if="auth.hasPermission('users.manage')" type="primary" @click="openCreate"><Plus :size="16" /> เพิ่มผู้ใช้</a-button>
    </PageHeader>

    <section class="surface-card product-list-card">
      <StatePanel v-if="error" state="error" :description="error" @retry="load" />
      <StatePanel v-else-if="loading && !users.length" state="loading" />
      <StatePanel v-else-if="!users.length" state="empty" :description="t('emptyDescription')" />
      <a-table v-else class="users-table" :data-source="users" :pagination="false" :row-key="'id'" :scroll="{ x: 900 }">
        <a-table-column key="fullName" :title="t('profile')" width="220"><template #default="{ record }"><div class="user-profile-cell"><a-avatar>{{ record.fullName.slice(0, 1).toUpperCase() }}</a-avatar><div><strong>{{ record.fullName }}</strong><small>{{ record.email }}</small></div></div></template></a-table-column>
        <a-table-column key="roles" title="Role" width="230"><template #default="{ record }"><a-tag v-for="role in record.roles" :key="role" color="blue">{{ role }}</a-tag></template></a-table-column>
        <a-table-column key="permissions" title="Permissions" width="260"><template #default="{ record }"><a-tooltip :title="record.permissions.join(', ')"><span class="permission-summary"><ShieldCheck :size="14" /> {{ record.permissions.length }} permissions</span></a-tooltip></template></a-table-column>
        <a-table-column key="warehouses" :title="t('warehouses')" width="190"><template #default="{ record }"><span>{{ record.warehouses.length ? record.warehouses.map((item: WarehouseOption) => item.code).join(', ') : t('allWarehouses') }}</span></template></a-table-column>
        <a-table-column key="status" :title="t('status')" width="110"><template #default="{ record }"><a-tag :color="record.status === 'ACTIVE' ? 'green' : 'default'">{{ record.status === 'ACTIVE' ? t('active') : t('inactive') }}</a-tag></template></a-table-column>
        <a-table-column key="actions" :title="t('actions')" width="90" fixed="right"><template #default="{ record }"><a-button v-if="auth.hasPermission('users.manage')" type="text" :aria-label="t('edit')" @click="openEdit(record)"><Edit3 :size="15" /></a-button></template></a-table-column>
      </a-table>
      <div class="table-pagination"><span>{{ t('records') }}: {{ meta.total }}</span><a-pagination v-model:current="meta.page" :page-size="meta.limit" :total="meta.total" @change="load" /></div>
    </section>

    <a-modal v-model:open="modalOpen" :title="editingId ? 'แก้ไขผู้ใช้งานและกำหนดสิทธิ์' : 'เพิ่มผู้ใช้และกำหนดสิทธิ์'" :footer="null" destroy-on-close>
      <a-alert v-if="formError" type="error" show-icon :message="formError" class="form-alert" />
      <a-form layout="vertical" :model="form" @finish="saveUser">
        <a-form-item label="ชื่อผู้ใช้" required><a-input v-model:value="form.displayName" placeholder="ชื่อ-นามสกุล" /></a-form-item>
        <a-form-item :label="t('email')" required><a-input v-model:value="form.email" type="email" disabled placeholder="name@company.com" /></a-form-item>
        <a-form-item label="รหัสผ่านชั่วคราว" :required="!editingId" :extra="editingId ? 'เว้นว่างถ้าไม่ต้องการเปลี่ยนรหัสผ่าน' : 'ต้องมีอย่างน้อย 12 ตัวอักษร'"><a-input-password v-model:value="form.password" /></a-form-item>
        <a-form-item label="Role / ชุดสิทธิ์" required><a-select v-model:value="selectedRoleId" allow-clear placeholder="เลือกได้ 1 Role"><a-select-option v-for="role in roles" :key="role.id" :value="role.id">{{ roleLabel(role) }}</a-select-option></a-select></a-form-item>
        <a-alert v-if="form.roleIds.length" type="info" show-icon class="permission-preview" :message="`สิทธิ์ที่จะได้รับ: ${rolePermissions(form.roleIds).join(', ') || 'ไม่มี'}`" />
        <a-form-item :label="t('warehouses')"><a-select v-model:value="form.warehouseIds" mode="multiple" allow-clear placeholder="เลือกคลังที่เข้าถึงได้"><a-select-option v-for="warehouse in warehouses" :key="warehouse.id" :value="warehouse.id">{{ warehouse.code }} · {{ warehouse.name }}</a-select-option></a-select></a-form-item>
        <a-form-item :label="t('status')"><a-switch v-model:checked="form.status" checked-value="ACTIVE" un-checked-value="INACTIVE" /><span class="settings-muted">{{ form.status === 'ACTIVE' ? t('active') : t('inactive') }}</span></a-form-item>
        <div class="form-submit"><a-button @click="modalOpen = false">{{ t('cancel') }}</a-button><a-button type="primary" html-type="submit" :loading="saving">{{ editingId ? 'บันทึกการแก้ไข' : 'สร้างผู้ใช้' }}</a-button></div>
      </a-form>
    </a-modal>
  </div>
</template>

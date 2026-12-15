<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Plus, Search, Pencil, MapPin, Archive, ToggleLeft, ToggleRight } from '@lucide/vue'
import { message } from 'ant-design-vue'
import { masterDataApi } from '../services/inventory'
import { apiMessage } from '../services/api'
import { useAuthStore } from '../stores/auth'
import { useUiStore } from '../stores/ui'
import { useI18n, type TranslationKey } from '../utils/i18n'
import type { MasterRecord, MasterResource, WarehouseLocation } from '../types/api'
import PageHeader from '../components/PageHeader.vue'
import StatePanel from '../components/StatePanel.vue'

const props = defineProps<{ resource: MasterResource }>()
const auth = useAuthStore()
const ui = useUiStore()
const { t } = useI18n()
const records = ref<MasterRecord[]>([])
const loading = ref(true)
const error = ref('')
const search = ref('')
const statusFilter = ref<'ACTIVE' | 'INACTIVE' | undefined>()
const page = ref(1)
const pageSize = ref(20)
const sortBy = ref('name')
const sortOrder = ref<'asc' | 'desc'>('asc')
const total = ref(0)
const modalOpen = ref(false)
const editingId = ref<string | null>(null)
const saving = ref(false)
const formError = ref('')
const form = reactive<Partial<MasterRecord>>({ code: '', name: '', companyName: '', description: '', status: 'ACTIVE', contactPerson: '', phone: '', email: '', address: '', taxId: '', creditTermDays: 0, remark: '', abbreviation: '', baseFactor: '1', decimalPlaces: 4, logoKey: '' })
const locationOpen = ref(false)
const selectedWarehouse = ref<string>()
const locations = ref<WarehouseLocation[]>([])
const locationSearch = ref('')
const locationStatus = ref<'ACTIVE' | 'INACTIVE' | undefined>()
const locationPage = ref(1)
const locationPageSize = ref(10)
const locationsLoading = ref(false)
const locationError = ref('')
const locationFormOpen = ref(false)
const locationEditing = ref<string | null>(null)
const locationSaving = ref(false)
const locationFormError = ref('')
const locationForm = reactive<Partial<WarehouseLocation>>({ code: '', zone: '', rack: '', shelf: '', bin: '', status: 'ACTIVE' })
let sequence = 0

const titleKey = computed<TranslationKey>(() => props.resource === 'units' ? 'unit' : props.resource)
const canManage = computed(() => auth.hasPermission(`${props.resource}.manage`))
const canReadWarehouses = computed(() => auth.hasPermission('warehouses.read'))
const canManageLocations = computed(() => auth.hasPermission('warehouses.manage'))
const visibleLocations = computed(() => {
  const q = locationSearch.value.trim().toLowerCase()
  return locations.value.filter((item) => (!locationStatus.value || item.status === locationStatus.value) && (!q || [item.code, item.zone, item.rack, item.shelf, item.bin].some((field) => String(field ?? '').toLowerCase().includes(q))))
})

function displayName(record: MasterRecord) {
  return props.resource === 'suppliers' ? record.companyName || record.name : record.name
}

async function load() {
  const current = ++sequence
  loading.value = true
  error.value = ''
  try {
    const result = await masterDataApi.page(props.resource, { q: search.value.trim() || undefined, status: statusFilter.value, page: page.value, pageSize: pageSize.value, sort: `${sortBy.value}:${sortOrder.value}` })
    if (current !== sequence) return
    records.value = result.items
    total.value = result.meta.total
  } catch (cause) {
    if (current === sequence) error.value = apiMessage(cause, t('errorTitle'))
  } finally { if (current === sequence) loading.value = false }
}

function resetForm() {
  Object.assign(form, { code: '', name: '', companyName: '', description: '', status: 'ACTIVE', contactPerson: '', phone: '', email: '', address: '', taxId: '', creditTermDays: 0, remark: '', abbreviation: '', baseFactor: '1', decimalPlaces: 4, logoKey: '' })
  formError.value = ''
}

function openCreate() { editingId.value = null; resetForm(); modalOpen.value = true }
function openEdit(record: MasterRecord) { editingId.value = record.id; resetForm(); Object.assign(form, record); modalOpen.value = true }

async function save() {
  const primaryName = props.resource === 'suppliers' ? form.companyName : form.name
  if (!String(form.code ?? '').trim() || !String(primaryName ?? '').trim()) { formError.value = t('validationRequired'); return }
  saving.value = true
  formError.value = ''
  const payload: Partial<MasterRecord> = { ...form, code: String(form.code).trim() }
  if (props.resource === 'suppliers') { payload.companyName = String(form.companyName).trim(); delete payload.name }
  else payload.name = String(form.name).trim()
  try {
    let checkPage = 1
    let hasDuplicate = false
    let checkPages = 1
    do {
      const matches = await masterDataApi.page(props.resource, { q: payload.code, page: checkPage, pageSize: 100 })
      hasDuplicate ||= matches.items.some((item) => item.code.toLowerCase() === String(payload.code).toLowerCase() && item.id !== editingId.value)
      checkPages = matches.meta.totalPages
      checkPage += 1
    } while (!hasDuplicate && checkPage <= checkPages)
    if (hasDuplicate) { formError.value = t('duplicateCode'); return }
    if (editingId.value) await masterDataApi.update(props.resource, editingId.value, payload)
    else await masterDataApi.create(props.resource, payload)
    modalOpen.value = false
    await load()
    message.success(ui.locale === 'th' ? 'บันทึกข้อมูลแล้ว' : 'Record saved')
  } catch (cause) { formError.value = apiMessage(cause, t('failedSave')) } finally { saving.value = false }
}

async function toggleStatus(record: MasterRecord) {
  try {
    await masterDataApi.update(props.resource, record.id, { status: record.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' })
    await load()
  } catch (cause) { message.error(apiMessage(cause, t('failedSave'))) }
}

function changeSort(_: unknown, __: unknown, sorter: { field?: string; order?: string } | Array<{ field?: string; order?: string }>) {
  const selection = Array.isArray(sorter) ? sorter[0] : sorter
  if (!selection?.field) { sortBy.value = 'name'; sortOrder.value = 'asc' }
  else { sortBy.value = String(selection.field); sortOrder.value = selection.order === 'descend' ? 'desc' : 'asc' }
}

async function archive(record: MasterRecord) {
  try { await masterDataApi.remove(props.resource, record.id); message.success(ui.locale === 'th' ? 'เก็บถาวรแล้ว' : 'Record archived'); await load() }
  catch (cause) { message.error(apiMessage(cause, ui.locale === 'th' ? 'ไม่สามารถเก็บถาวรได้ เนื่องจากข้อมูลยังถูกใช้งาน' : 'This record cannot be archived while it is in use.')) }
}

async function openLocations(warehouse: MasterRecord) {
  selectedWarehouse.value = warehouse.id
  locationSearch.value = ''
  locationStatus.value = undefined
  locationPage.value = 1
  locationOpen.value = true
  await loadLocations()
}

async function loadLocations() {
  if (!selectedWarehouse.value) return
  locationsLoading.value = true
  locationError.value = ''
  try { locations.value = await masterDataApi.listLocations(selectedWarehouse.value) }
  catch (cause) { locationError.value = apiMessage(cause, t('errorTitle')) }
  finally { locationsLoading.value = false }
}

function resetLocationForm() { Object.assign(locationForm, { code: '', zone: '', rack: '', shelf: '', bin: '', status: 'ACTIVE' }); locationFormError.value = '' }
function addLocation() { locationEditing.value = null; resetLocationForm(); locationFormOpen.value = true }
function editLocation(item: WarehouseLocation) { locationEditing.value = item.id; resetLocationForm(); Object.assign(locationForm, item); locationFormOpen.value = true }
async function saveLocation() {
  if (!String(locationForm.code ?? '').trim()) { locationFormError.value = t('validationRequired'); return }
  locationSaving.value = true
  try {
    const duplicate = locations.value.some((item) => item.code.toLowerCase() === String(locationForm.code).trim().toLowerCase() && item.id !== locationEditing.value)
    if (duplicate) { locationFormError.value = t('duplicateCode'); return }
    const payload = { code: String(locationForm.code).trim(), zone: locationForm.zone || null, rack: locationForm.rack || null, shelf: locationForm.shelf || null, bin: locationForm.bin || null, status: locationForm.status || 'ACTIVE' }
    if (locationEditing.value) await masterDataApi.updateLocation(locationEditing.value, payload)
    else if (selectedWarehouse.value) await masterDataApi.createLocation(selectedWarehouse.value, payload)
    locationFormOpen.value = false
    await loadLocations()
  } catch (cause) { locationFormError.value = apiMessage(cause, t('failedSave')) }
  finally { locationSaving.value = false }
}
async function archiveLocation(item: WarehouseLocation) {
  try { await masterDataApi.removeLocation(item.id); await loadLocations() }
  catch (cause) { message.error(apiMessage(cause, t('failedSave'))) }
}

watch(() => props.resource, () => { search.value = ''; statusFilter.value = undefined; page.value = 1; sortBy.value = 'name'; sortOrder.value = 'asc'; void load() })
watch([locationSearch, locationStatus], () => { locationPage.value = 1 })
watch([search, statusFilter], () => { page.value = 1; void load() })
watch([page, pageSize], () => { void load() })
watch([sortBy, sortOrder], () => { page.value = 1; void load() })
onMounted(() => { void load() })
</script>

<template>
  <div class="view-stack">
    <PageHeader :title-key="titleKey" subtitle-key="overview">
      <a-button v-if="canManage" type="primary" @click="openCreate"><Plus :size="16" /> {{ t('addProduct') }}</a-button>
    </PageHeader>
    <section class="surface-card product-list-card">
      <div class="filter-toolbar">
        <a-input v-model:value="search" allow-clear :placeholder="t('search')" class="product-search" @press-enter="load"><template #prefix><Search :size="16" /></template></a-input>
        <a-select v-model:value="statusFilter" allow-clear :placeholder="t('status')" class="filter-select"><a-select-option value="ACTIVE">{{ t('active') }}</a-select-option><a-select-option value="INACTIVE">{{ t('inactive') }}</a-select-option></a-select>
      </div>
      <StatePanel v-if="error" state="error" :description="error" @retry="load" />
      <StatePanel v-else-if="loading && !records.length" state="loading" />
      <StatePanel v-else-if="!records.length" state="empty" :description="search || statusFilter ? t('noSearchResultsHint') : t('emptyDescription')" />
      <a-table v-else :data-source="records" :pagination="false" :row-key="'id'" :loading="loading" :scroll="{ x: 760 }" @change="changeSort">
        <a-table-column key="code" :title="t('sku')" data-index="code" :sorter="true" />
        <a-table-column key="name" :title="t(titleKey)" :data-index="resource === 'suppliers' ? 'companyName' : 'name'" :sorter="true"><template #default="{ record }">{{ displayName(record) }}</template></a-table-column>
        <a-table-column v-if="resource === 'suppliers'" key="contactPerson" :title="t('profile')" data-index="contactPerson" />
        <a-table-column v-if="resource === 'suppliers'" key="email" :title="t('email')" data-index="email" />
        <a-table-column v-if="resource === 'units'" key="abbreviation" :title="t('unit')" data-index="abbreviation" />
        <a-table-column v-if="resource === 'brands'" key="logoKey" :title="t('image')" data-index="logoKey" />
        <a-table-column v-if="resource === 'warehouses'" key="address" :title="t('details')" data-index="address" />
        <a-table-column key="status" :title="t('status')"><template #default="{ record }"><a-tag :color="record.status === 'ACTIVE' ? 'green' : 'default'">{{ record.status === 'ACTIVE' ? t('active') : t('inactive') }}</a-tag></template></a-table-column>
        <a-table-column v-if="canManage || (resource === 'warehouses' && canManageLocations)" key="actions" :title="t('actions')" width="180"><template #default="{ record }"><div class="table-actions"><a-button v-if="resource === 'warehouses' && canReadWarehouses" type="text" :aria-label="t('locations')" @click="openLocations(record)"><MapPin :size="16" /></a-button><a-button v-if="canManage" type="text" :aria-label="t('edit')" @click="openEdit(record)"><Pencil :size="16" /></a-button><a-button v-if="canManage" type="text" :aria-label="t('status')" @click="toggleStatus(record)"><ToggleRight v-if="record.status === 'ACTIVE'" :size="16" /><ToggleLeft v-else :size="16" /></a-button><a-popconfirm v-if="canManage" :title="t('confirmArchive')" @confirm="archive(record)"><a-button type="text" danger :aria-label="t('archive')"><Archive :size="16" /></a-button></a-popconfirm></div></template></a-table-column>
      </a-table>
      <div v-if="total" class="table-pagination"><span>{{ t('records') }}: {{ total }}</span><a-pagination v-model:current="page" v-model:page-size="pageSize" :total="total" :page-size-options="['10','20','50','100']" show-size-changer /></div>
    </section>

    <a-modal v-model:open="modalOpen" :title="editingId ? t('edit') : t(titleKey)" :footer="null" destroy-on-close>
      <a-alert v-if="formError" type="error" show-icon :message="formError" class="form-alert" />
      <form class="product-form master-form" @submit.prevent="save">
        <label><span>{{ t('sku') }} *</span><a-input v-model:value="form.code" required maxlength="80" /></label>
        <label v-if="resource !== 'suppliers'"><span>{{ t(titleKey) }} *</span><a-input v-model:value="form.name" required maxlength="200" /></label>
        <label v-else><span>{{ t('companyName') }} *</span><a-input v-model:value="form.companyName" required maxlength="200" /></label>
        <template v-if="resource === 'categories'"><label class="wide"><span>{{ t('details') }}</span><a-textarea v-model:value="form.description" :rows="2" /></label><label><span>{{ t('parentCategory') }}</span><a-select v-model:value="form.parentId" allow-clear><a-select-option v-for="item in records.filter((entry) => entry.id !== editingId)" :key="item.id" :value="item.id">{{ item.code }} · {{ item.name }}</a-select-option></a-select></label></template>
        <template v-else-if="resource === 'brands'"><label class="wide"><span>{{ t('logoKey') }}</span><a-input v-model:value="form.logoKey" :placeholder="t('imageUploadUnavailable')" /></label></template>
        <template v-else-if="resource === 'suppliers'"><label><span>{{ t('profile') }}</span><a-input v-model:value="form.contactPerson" /></label><label><span>{{ t('phone') }}</span><a-input v-model:value="form.phone" /></label><label><span>{{ t('email') }}</span><a-input v-model:value="form.email" type="email" /></label><label><span>{{ t('taxId') }}</span><a-input v-model:value="form.taxId" /></label><label><span>{{ t('creditTermDays') }}</span><a-input-number v-model:value="form.creditTermDays" :min="0" class="full-width" /></label><label class="wide"><span>{{ t('address') }}</span><a-textarea v-model:value="form.address" :rows="2" /></label><label class="wide"><span>{{ t('remark') }}</span><a-textarea v-model:value="form.remark" :rows="2" /></label></template>
        <template v-else-if="resource === 'units'"><label><span>{{ t('abbreviation') }} *</span><a-input v-model:value="form.abbreviation" required maxlength="24" /></label><label><span>{{ t('baseFactor') }}</span><a-input v-model:value="form.baseFactor" type="number" min="0.00000001" step="0.00000001" /></label><label><span>{{ t('decimalPlaces') }}</span><a-input-number v-model:value="form.decimalPlaces" :min="0" :max="8" class="full-width" /></label></template>
        <template v-else-if="resource === 'warehouses'"><label><span>{{ t('profile') }}</span><a-input v-model:value="form.contactPerson" /></label><label><span>{{ t('phone') }}</span><a-input v-model:value="form.phone" /></label><label class="wide"><span>{{ t('address') }}</span><a-textarea v-model:value="form.address" :rows="2" /></label></template>
        <label><span>{{ t('status') }}</span><a-select v-model:value="form.status"><a-select-option value="ACTIVE">{{ t('active') }}</a-select-option><a-select-option value="INACTIVE">{{ t('inactive') }}</a-select-option></a-select></label>
        <div class="form-submit"><a-button @click="modalOpen = false">{{ t('cancel') }}</a-button><a-button type="primary" html-type="submit" :loading="saving">{{ t('save') }}</a-button></div>
      </form>
    </a-modal>

    <a-drawer v-model:open="locationOpen" :title="t('locations')" width="720" @close="locations = []">
      <div class="filter-toolbar"><a-select v-model:value="selectedWarehouse" class="filter-select" @change="loadLocations"><a-select-option v-for="warehouse in records" :key="warehouse.id" :value="warehouse.id">{{ warehouse.code }} · {{ warehouse.name }}</a-select-option></a-select><a-input v-model:value="locationSearch" allow-clear :placeholder="t('search')" class="product-search" /><a-select v-model:value="locationStatus" allow-clear :placeholder="t('status')" class="filter-select"><a-select-option value="ACTIVE">{{ t('active') }}</a-select-option><a-select-option value="INACTIVE">{{ t('inactive') }}</a-select-option></a-select><a-button v-if="canManageLocations" type="primary" :disabled="!selectedWarehouse" @click="addLocation"><Plus :size="16" /> {{ t('addLocation') }}</a-button></div>
      <StatePanel v-if="locationError" state="error" :description="locationError" @retry="loadLocations" />
      <a-table v-else-if="locationsLoading" :data-source="[]" :loading="true" :pagination="false" :row-key="'id'" />
      <StatePanel v-else-if="!visibleLocations.length" state="empty" :description="locationSearch || locationStatus ? t('noSearchResultsHint') : t('emptyDescription')" />
      <a-table v-else :data-source="visibleLocations" :loading="locationsLoading" :pagination="{ current: locationPage, pageSize: locationPageSize, total: visibleLocations.length, showSizeChanger: true, pageSizeOptions: ['10','20','50'] }" :row-key="'id'" :scroll="{ x: 520 }" @change="(pagination: { current?: number; pageSize?: number }) => { locationPage = pagination.current || 1; locationPageSize = pagination.pageSize || 10 }"><a-table-column key="code" :title="t('sku')" data-index="code" :sorter="true" /><a-table-column key="zone" :title="t('zone')" data-index="zone" :sorter="true" /><a-table-column key="rack" :title="t('rack')" data-index="rack" :sorter="true" /><a-table-column key="shelf" :title="t('shelf')" data-index="shelf" :sorter="true" /><a-table-column key="bin" :title="t('bin')" data-index="bin" :sorter="true" /><a-table-column key="status" :title="t('status')"><template #default="{ record }">{{ record.status === 'ACTIVE' ? t('active') : t('inactive') }}</template></a-table-column><a-table-column v-if="canManageLocations" key="actions" :title="t('actions')"><template #default="{ record }"><div class="table-actions"><a-button type="text" @click="editLocation(record)"><Pencil :size="16" /></a-button><a-popconfirm :title="t('confirmArchive')" @confirm="archiveLocation(record)"><a-button type="text" danger><Archive :size="16" /></a-button></a-popconfirm></div></template></a-table-column></a-table>
    </a-drawer>
    <a-modal v-model:open="locationFormOpen" :title="locationEditing ? t('edit') : t('addLocation')" :footer="null" destroy-on-close><a-alert v-if="locationFormError" type="error" show-icon :message="locationFormError" class="form-alert" /><form class="product-form" @submit.prevent="saveLocation"><label><span>{{ t('sku') }} *</span><a-input v-model:value="locationForm.code" required /></label><label><span>{{ t('zone') }}</span><a-input v-model:value="locationForm.zone" /></label><label><span>{{ t('rack') }}</span><a-input v-model:value="locationForm.rack" /></label><label><span>{{ t('shelf') }}</span><a-input v-model:value="locationForm.shelf" /></label><label><span>{{ t('bin') }}</span><a-input v-model:value="locationForm.bin" /></label><label><span>{{ t('status') }}</span><a-select v-model:value="locationForm.status"><a-select-option value="ACTIVE">{{ t('active') }}</a-select-option><a-select-option value="INACTIVE">{{ t('inactive') }}</a-select-option></a-select></label><div class="form-submit"><a-button @click="locationFormOpen = false">{{ t('cancel') }}</a-button><a-button type="primary" html-type="submit" :loading="locationSaving">{{ t('save') }}</a-button></div></form></a-modal>
  </div>
</template>

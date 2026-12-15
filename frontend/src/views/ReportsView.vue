<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Download, Printer } from '@lucide/vue'
import { message } from 'ant-design-vue'
import { apiMessage, apiStatus } from '../services/api'
import { masterDataApi, productsApi, reportsApi, type ReportType } from '../services/inventory'
import { useAuthStore } from '../stores/auth'
import { useUiStore } from '../stores/ui'
import type { MasterRecord, Product } from '../types/api'
import { formatBangkokDate, formatCurrency, formatNumber } from '../utils/format'
import { useI18n, type TranslationKey } from '../utils/i18n'
import PageHeader from '../components/PageHeader.vue'
import StatePanel from '../components/StatePanel.vue'

const reportChoices: Array<{ type: ReportType; label: TranslationKey }> = [
  { type: 'stock-balance', label: 'stockBalance' }, { type: 'stock-movement', label: 'stockMovement' },
  { type: 'stock-in', label: 'stockInReport' }, { type: 'stock-out', label: 'stockOutReport' },
  { type: 'stock-transfer', label: 'stockTransferReport' }, { type: 'stock-adjustment', label: 'stockAdjustmentReport' },
  { type: 'low-stock', label: 'lowStock' }, { type: 'out-of-stock', label: 'outOfStockReport' },
  { type: 'inventory-valuation', label: 'inventoryValuation' }, { type: 'inventory-aging', label: 'inventoryAging' },
  { type: 'expired-products', label: 'expiredProducts' }, { type: 'serials', label: 'serialReport' }, { type: 'suppliers', label: 'supplierReport' },
]

const { t } = useI18n()
const auth = useAuthStore()
const ui = useUiStore()
const canExport = computed(() => auth.hasPermission('reports.export'))
const kind = ref<ReportType>('stock-balance')
const filters = reactive({ from: undefined as string | undefined, to: undefined as string | undefined, warehouseId: undefined as string | undefined, categoryId: undefined as number | undefined, productId: undefined as number | undefined, supplierId: undefined as number | undefined, page: 1, pageSize: 20 })
const rows = ref<Array<Record<string, unknown>>>([])
const categories = ref<MasterRecord[]>([])
const suppliers = ref<MasterRecord[]>([])
const products = ref<Product[]>([])
const meta = ref({ page: 1, limit: 20, total: 0, totalPages: 0 })
const loading = ref(true)
const exporting = ref(false)
const error = ref('')
const unavailable = ref(false)
const columns = computed(() => rows.value.length ? Object.keys(rows.value[0]!) : [])
let sequence = 0

function labelFor(key: string) {
  const normalized = key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ')
  const labels: Record<string, TranslationKey> = {
    sku: 'sku', barcode: 'barcode', name: 'productName', productName: 'productName', categoryName: 'category', brandName: 'brand',
    supplierName: 'supplier', warehouseName: 'warehouse', quantity: 'quantity', onHand: 'stockOnHand', balanceAfter: 'stockOnHand',
    transactionDate: 'transactionDate', status: 'status', unit: 'unit', costPrice: 'costPrice', sellingPrice: 'sellingPrice',
  }
  return labels[key] ? t(labels[key]) : normalized
}

function cellValue(value: unknown, key: string) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  const stringValue = String(value)
  if (/date|time|At$/i.test(key) && !Number.isNaN(Date.parse(stringValue))) return formatBangkokDate(stringValue, ui.locale)
  if (/value|cost|price|amount|valuation/i.test(key) && /^\d+(\.\d+)?$/.test(stringValue)) return formatCurrency(stringValue, ui.locale)
  if (/quantity|balance|stock|onHand|reserved|available/i.test(key) && /^-?\d+(\.\d+)?$/.test(stringValue)) return formatNumber(stringValue, ui.locale)
  return stringValue
}

async function load() {
  const current = ++sequence
  loading.value = true
  error.value = ''
  unavailable.value = false
  try {
    const result = await reportsApi.list(kind.value, { ...filters, pageSize: filters.pageSize })
    if (current === sequence) {
      rows.value = result.items
      meta.value = result.meta
    }
  } catch (cause) {
    if (current === sequence) {
      unavailable.value = apiStatus(cause) === 404
      error.value = unavailable.value ? t('featureNotAvailableDescription') : apiMessage(cause, t('errorTitle'))
    }
  }
  finally { if (current === sequence) loading.value = false }
}

async function loadOptions() {
  const result = await Promise.allSettled([
    masterDataApi.list('categories', { status: 'ACTIVE' }),
    masterDataApi.list('suppliers', { status: 'ACTIVE' }),
    productsApi.list({ page: 1, limit: 100, status: 'ACTIVE' }),
  ])
  if (result[0].status === 'fulfilled') categories.value = result[0].value
  if (result[1].status === 'fulfilled') suppliers.value = result[1].value
  if (result[2].status === 'fulfilled') products.value = result[2].value.items
}

async function exportReport() {
  exporting.value = true
  try {
    const query = { from: filters.from, to: filters.to, warehouseId: filters.warehouseId, categoryId: filters.categoryId, productId: filters.productId, supplierId: filters.supplierId }
    const blob = await reportsApi.exportFile(kind.value, query, 'csv')
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `smart-stock-${kind.value}-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  } catch (cause) { message.error(apiMessage(cause, t('errorTitle'))) }
  finally { exporting.value = false }
}

function printReport() { window.print() }

watch(() => [kind.value, filters.from, filters.to, filters.warehouseId, filters.categoryId, filters.productId, filters.supplierId, filters.page, filters.pageSize], () => { void load() })
watch(() => [filters.from, filters.to, filters.warehouseId, filters.categoryId, filters.productId, filters.supplierId], () => { filters.page = 1 })
onMounted(() => { void load(); void loadOptions() })
</script>

<template>
  <div class="view-stack">
      <PageHeader title-key="reports" subtitle-key="overview">
      <div class="header-actions"><a-button v-if="canExport" type="primary" :loading="exporting" :disabled="unavailable" @click="exportReport"><Download :size="16" /> {{ t('exportCsv') }}</a-button><a-button :disabled="unavailable" @click="printReport"><Printer :size="16" /> {{ t('print') }}</a-button></div>
    </PageHeader>
    <section class="surface-card report-card">
      <div class="report-filters"><a-select v-model:value="kind" class="filter-select"><a-select-option v-for="choice in reportChoices" :key="choice.type" :value="choice.type">{{ t(choice.label) }}</a-select-option></a-select><label class="date-filter"><span>{{ t('from') }}</span><a-input v-model:value="filters.from" type="date" /></label><label class="date-filter"><span>{{ t('to') }}</span><a-input v-model:value="filters.to" type="date" /></label><a-select v-model:value="filters.warehouseId" allow-clear :placeholder="t('allWarehouses')" class="filter-select"><a-select-option v-for="warehouse in auth.warehouses" :key="warehouse.id" :value="warehouse.id">{{ warehouse.name }}</a-select-option></a-select><a-select v-model:value="filters.categoryId" allow-clear :placeholder="t('category')" class="filter-select"><a-select-option v-for="item in categories" :key="item.id" :value="Number(item.id)">{{ item.name }}</a-select-option></a-select><a-select v-model:value="filters.productId" allow-clear show-search option-filter-prop="label" :placeholder="t('productName')" class="filter-select"><a-select-option v-for="item in products" :key="item.id" :value="item.id" :label="`${item.sku} ${item.name}`">{{ item.sku }} · {{ item.name }}</a-select-option></a-select><a-select v-model:value="filters.supplierId" allow-clear show-search option-filter-prop="label" :placeholder="t('supplier')" class="filter-select"><a-select-option v-for="item in suppliers" :key="item.id" :value="Number(item.id)" :label="item.companyName || item.name">{{ item.companyName || item.name }}</a-select-option></a-select></div>
      <StatePanel v-if="error" state="error" :title="unavailable ? t('featureNotAvailableTitle') : t('errorTitle')" :description="error" @retry="load" /><StatePanel v-else-if="loading && !rows.length" state="loading" /><StatePanel v-else-if="!rows.length" state="empty" :description="t('emptyDescription')" />
      <template v-else-if="!columns.length"><StatePanel state="empty" :description="t('noColumns')" /></template>
      <a-table v-else :data-source="rows" :pagination="false" :loading="loading" :row-key="(record: Record<string, unknown>, index: number) => String(record.id ?? `${filters.page}-${index}`)" :scroll="{ x: 950 }"><a-table-column v-for="key in columns" :key="key" :title="labelFor(key)" :data-index="key"><template #default="{ record }">{{ cellValue(record[key], key) }}</template></a-table-column></a-table>
      <div class="table-pagination"><span>{{ t('records') }}: {{ meta.total }}</span><a-pagination v-model:current="filters.page" v-model:page-size="filters.pageSize" :total="meta.total" :page-size-options="['10','20','50','100']" show-size-changer /></div>
    </section>
  </div>
</template>

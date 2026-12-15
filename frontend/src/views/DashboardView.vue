<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import * as echarts from 'echarts'
import { Activity, ArrowDownLeft, ArrowUpRight, CircleDollarSign, TriangleAlert, Warehouse } from '@lucide/vue'
import { useAuthStore } from '../stores/auth'
import { useUiStore } from '../stores/ui'
import { dashboardApi, masterDataApi } from '../services/inventory'
import { apiMessage, apiStatus } from '../services/api'
import { formatBangkokDay, formatCurrency, formatNumber } from '../utils/format'
import { useI18n } from '../utils/i18n'
import StatePanel from '../components/StatePanel.vue'
import PageHeader from '../components/PageHeader.vue'
import type { DashboardSeriesItem, DashboardSummary, MasterRecord } from '../types/api'

const auth = useAuthStore()
const ui = useUiStore()
const { t } = useI18n()
const summary = ref<DashboardSummary | null>(null)
const series = ref<DashboardSeriesItem[]>([])
const categories = ref<MasterRecord[]>([])
const loading = ref(true)
const error = ref('')
const unavailable = ref(false)
const dailyChartElement = ref<HTMLDivElement | null>(null)
const filters = reactive({ from: bangkokTodayOffset(-6), to: bangkokTodayOffset(0), warehouseId: undefined as string | undefined, categoryId: undefined as number | undefined })
let chart: echarts.ECharts | null = null
let chartObserver: ResizeObserver | null = null
let requestSequence = 0

function bangkokTodayOffset(offset: number) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  const date = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + offset))
  return date.toISOString().slice(0, 10)
}

const cards = computed(() => {
  const data = summary.value
  if (!data) return []
  return [
    { key: 'stockOnHand', value: formatNumber(data.totals.onHand, ui.locale), icon: Activity, tone: 'cyan' },
    { key: 'inventoryValue', value: formatCurrency(data.totals.inventoryValue, ui.locale), icon: CircleDollarSign, tone: 'violet' },
    { key: 'receivedInRange', value: formatNumber(data.movementSummary.stockIn, ui.locale), icon: ArrowDownLeft, tone: 'green' },
    { key: 'issuedInRange', value: formatNumber(data.movementSummary.stockOut, ui.locale), icon: ArrowUpRight, tone: 'orange' },
    { key: 'lowStock', value: formatNumber(data.totals.lowStockProducts, ui.locale), icon: TriangleAlert, tone: 'amber' },
    { key: 'outOfStock', value: formatNumber(data.totals.outOfStockProducts, ui.locale), icon: TriangleAlert, tone: 'rose' },
  ]
})

async function loadSummary() {
  const sequence = ++requestSequence
  loading.value = true
  error.value = ''
  unavailable.value = false
  try {
    const [nextSummary, nextSeries] = await Promise.all([
      dashboardApi.summary(filters),
      dashboardApi.series({ ...filters, groupBy: 'day' }),
    ])
    if (sequence === requestSequence) {
      summary.value = nextSummary
      series.value = nextSeries
      await nextTick(drawChart)
    }
  } catch (cause) {
    if (sequence === requestSequence) {
      unavailable.value = apiStatus(cause) === 404
      error.value = unavailable.value ? t('featureNotAvailableDescription') : apiMessage(cause, t('errorTitle'))
    }
  } finally {
    if (sequence === requestSequence) loading.value = false
  }
}

async function loadCategories() {
  try { categories.value = await masterDataApi.list('categories', { status: 'ACTIVE' }) }
  catch { categories.value = [] }
}

function drawChart() {
  const rows = series.value
  if (!dailyChartElement.value || !rows.length) return
  chart ??= echarts.init(dailyChartElement.value)
  chart.setOption({
    color: ['#5273e8', '#2eb18a'],
    tooltip: { trigger: 'axis' },
    legend: { bottom: 0, textStyle: { color: ui.isDark ? '#a0aec0' : '#687386' } },
    grid: { left: 12, right: 16, top: 22, bottom: 42, containLabel: true },
    xAxis: { type: 'category', data: rows.map((item) => formatBangkokDay(item.period, ui.locale)), axisLine: { lineStyle: { color: ui.isDark ? '#344054' : '#e6eaf0' } }, axisLabel: { color: ui.isDark ? '#98a2b3' : '#7c8798' } },
    yAxis: { type: 'value', axisLabel: { color: ui.isDark ? '#98a2b3' : '#7c8798' }, splitLine: { lineStyle: { color: ui.isDark ? '#273244' : '#eef1f5' } } },
    series: [
      { name: t('received'), type: 'line', smooth: true, symbolSize: 6, data: rows.map((item) => Number(item.stockIn)), areaStyle: { opacity: 0.08 } },
      { name: t('issued'), type: 'line', smooth: true, symbolSize: 6, data: rows.map((item) => Number(item.stockOut)), areaStyle: { opacity: 0.05 } },
    ],
  })
}

watch(() => [filters.from, filters.to, filters.warehouseId, filters.categoryId], () => { void loadSummary() })
watch(() => [ui.locale, ui.isDark], () => { void nextTick(drawChart) })
onMounted(() => {
  if (dailyChartElement.value) {
    chartObserver = new ResizeObserver(() => chart?.resize())
    chartObserver.observe(dailyChartElement.value)
  }
  void loadSummary()
  void loadCategories()
})
onBeforeUnmount(() => { chartObserver?.disconnect(); chart?.dispose(); chart = null })
</script>

<template>
  <div class="view-stack">
    <PageHeader title-key="overview" subtitle-key="dateRange">
      <div class="dashboard-filters">
        <a-select v-if="auth.warehouses.length > 1" v-model:value="filters.warehouseId" allow-clear :placeholder="t('allWarehouses')" class="warehouse-filter"><a-select-option v-for="item in auth.warehouses" :key="item.id" :value="item.id">{{ item.name }}</a-select-option></a-select>
        <a-select v-model:value="filters.categoryId" allow-clear :placeholder="t('category')" class="filter-select"><a-select-option v-for="item in categories" :key="item.id" :value="Number(item.id)">{{ item.name }}</a-select-option></a-select>
        <label class="date-filter"><span>{{ t('from') }}</span><a-input v-model:value="filters.from" type="date" /></label>
        <label class="date-filter"><span>{{ t('to') }}</span><a-input v-model:value="filters.to" type="date" /></label>
      </div>
    </PageHeader>
    <StatePanel v-if="error" state="error" :title="unavailable ? t('featureNotAvailableTitle') : t('errorTitle')" :description="error" @retry="loadSummary" />
    <template v-else>
      <section class="metric-grid" aria-live="polite">
        <template v-if="loading"><div v-for="item in 6" :key="item" class="metric-card skeleton-card"><span class="skeleton-square"></span><span class="skeleton-bar"></span><span class="skeleton-bar short"></span></div></template>
        <template v-else><article v-for="card in cards" :key="card.key" class="metric-card"><div class="metric-top"><span class="metric-icon" :class="`tone-${card.tone}`"><component :is="card.icon" :size="18" /></span><span class="metric-period">{{ t('summary') }}</span></div><strong>{{ card.value }}</strong><span class="metric-label">{{ t(card.key as never) }}</span></article></template>
      </section>
      <section class="dashboard-grid">
        <article class="surface-card chart-card"><div class="surface-heading"><div><h2>{{ t('stockFlow') }}</h2><p>{{ filters.from }} – {{ filters.to }}</p></div><span class="live-indicator">{{ t('overview') }}</span></div><StatePanel v-if="!loading && !series.length" state="empty" compact :description="t('noDataConnection')" /><div v-else ref="dailyChartElement" class="stock-chart" :aria-label="t('stockFlow')"></div></article>
        <article class="surface-card"><div class="surface-heading"><div><h2>{{ t('warehouseSummary') }}</h2><p>{{ t('warehouseCount') }}: {{ formatNumber(summary?.warehouses.length ?? 0, ui.locale) }}</p></div><Warehouse :size="18" /></div><StatePanel v-if="loading" state="loading" compact /><StatePanel v-else-if="!summary?.warehouses.length" state="empty" compact :description="t('emptyDescription')" /><div v-else class="compact-list"><div v-for="item in summary.warehouses" :key="item.warehouseId" class="compact-row"><span class="product-mark"><Warehouse :size="16" /></span><div class="compact-row-copy"><strong>{{ item.name }}</strong><small>{{ item.code }}</small></div><span class="stock-warning">{{ formatNumber(item.onHand, ui.locale) }} · {{ formatCurrency(item.inventoryValue, ui.locale) }}</span></div></div></article>
      </section>
    </template>
  </div>
</template>

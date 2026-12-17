<script setup lang="ts">
import { moneyFixed } from '../utils/money'
import { formatPhone, telHref } from '../utils/phone'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { message } from 'ant-design-vue'
import { AlertTriangle, Ban, Download, Printer, ExternalLink, Minus, Plus, CheckCircle2, ChevronRight, ClipboardCheck, Clock, Copy, Eye, Inbox, MapPin, Package, PackageCheck, Phone, ReceiptText, RefreshCw, Search, Truck, Wallet, XCircle } from '@lucide/vue'
import { api, apiMessage } from '../services/api'
import type { ApiEnvelope, Order, OrderStatus, PaginationMeta } from '../types/api'
import { useAuthStore } from '../stores/auth'
import StoreThumb from '../components/StoreThumb.vue'

type PaymentStatus = 'PENDING' | 'VERIFYING' | 'PAID' | 'REJECTED'
type OrderDetail = Order & { allowedTransitions?: OrderStatus[]; paymentReviewedAt?: string | null; paymentRejectReason?: string | null }

const auth = useAuthStore()
const canManage = computed(() => auth.hasPermission('orders.manage'))
const orders = ref<Order[]>([]); const loading = ref(false); const selected = ref<OrderDetail | null>(null); const detailOpen = ref(false)
const filters = reactive({ q: '', status: '', paymentStatus: '', queue: 'all' }); const meta = ref<PaginationMeta>({ page: 1, pageSize: 20, totalItems: 0, totalPages: 0 })
const saving = ref(false); const reviewing = ref(false)
// Form for the status change, kept apart from the loaded order so the current status stays visible.
const statusForm = reactive<{ status: OrderStatus | undefined; trackingNo: string; remark: string; cancelledReason: string }>({ status: undefined, trackingNo: '', remark: '', cancelledReason: '' })
const rejectOpen = ref(false); const rejectReason = ref('')

const statuses: Array<{ value: OrderStatus; label: string }> = [{ value: 'PENDING', label: 'รอดำเนินการ' }, { value: 'CONFIRMED', label: 'ยืนยันแล้ว' }, { value: 'PACKING', label: 'กำลังแพ็ก' }, { value: 'SHIPPED', label: 'จัดส่งแล้ว' }, { value: 'DELIVERED', label: 'ส่งสำเร็จ' }, { value: 'CANCELLED', label: 'ยกเลิก' }]
const paymentStatuses: Array<{ value: PaymentStatus; label: string; color: string }> = [{ value: 'PENDING', label: 'รอชำระเงิน', color: 'default' }, { value: 'VERIFYING', label: 'รอตรวจสลิป', color: 'orange' }, { value: 'PAID', label: 'ชำระแล้ว', color: 'green' }, { value: 'REJECTED', label: 'สลิปไม่ผ่าน', color: 'red' }]
const statusLabel = (value: string) => statuses.find((item) => item.value === value)?.label || value
const statusColor = (value: string) => value === 'CANCELLED' ? 'red' : value === 'DELIVERED' ? 'green' : value === 'SHIPPED' ? 'blue' : 'gold'
const paymentInfo = (value?: string | null) => paymentStatuses.find((item) => item.value === (value || 'PENDING')) ?? paymentStatuses[0]
const money = moneyFixed
const date = (value: string) => new Date(value).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' })

const nextStatuses = computed(() => (selected.value?.allowedTransitions ?? []).map((value) => ({ value, label: statusLabel(value) })))
const needsPayment = computed(() => !!statusForm.status && statusForm.status !== 'CANCELLED' && selected.value?.paymentStatus !== 'PAID')
const needsTracking = computed(() => statusForm.status === 'SHIPPED' && !statusForm.trackingNo.trim())
const amountMismatch = computed(() => !!selected.value?.paymentAmount && Math.round(Number(selected.value.paymentAmount) * 100) !== Math.round(Number(selected.value.total) * 100))
const canSaveStatus = computed(() => canManage.value && !!statusForm.status && !needsPayment.value && !needsTracking.value)

async function load(page = 1) {
  loading.value = true
  try {
    const response = await api.get<ApiEnvelope<Order[]>>('/orders', { params: { page, pageSize: 20, q: filters.q || undefined, ...queueParams.value } })
    orders.value = response.data.data; meta.value = response.data.meta!
    void loadSummary()
  } catch (error) { message.error(apiMessage(error, 'โหลดรายการออเดอร์ไม่สำเร็จ')) } finally { loading.value = false }
}

async function refreshDetail(id: string | number) {
  const response = await api.get<ApiEnvelope<OrderDetail>>(`/orders/${id}`)
  selected.value = response.data.data
  Object.assign(statusForm, { status: undefined, trackingNo: selected.value.trackingNo || '', remark: selected.value.remark || '', cancelledReason: '' })
}

async function openDetail(order: Order) {
  try { await refreshDetail(order.id); detailOpen.value = true } catch (error) { message.error(apiMessage(error, 'โหลดรายละเอียดไม่สำเร็จ')) }
}

async function reviewPayment(decision: 'APPROVE' | 'REJECT') {
  if (!selected.value) return
  if (decision === 'REJECT' && !rejectReason.value.trim()) { message.warning('กรุณาระบุเหตุผลที่ปฏิเสธสลิป'); return }
  reviewing.value = true
  try {
    await api.patch(`/orders/${selected.value.id}/payment`, { decision, reason: decision === 'REJECT' ? rejectReason.value.trim() : undefined })
    message.success(decision === 'APPROVE' ? 'อนุมัติการชำระเงินแล้ว' : 'ปฏิเสธสลิปแล้ว ลูกค้าส่งสลิปใหม่ได้')
    rejectOpen.value = false; rejectReason.value = ''
    await refreshDetail(selected.value.id); await load(meta.value.page)
  } catch (error) { message.error(apiMessage(error, 'บันทึกผลการตรวจสลิปไม่สำเร็จ')) } finally { reviewing.value = false }
}

async function saveStatus() {
  if (!selected.value || !statusForm.status) return
  saving.value = true
  try {
    await api.patch(`/orders/${selected.value.id}/status`, {
      status: statusForm.status,
      trackingNo: statusForm.trackingNo,
      remark: statusForm.remark,
      cancelledReason: statusForm.status === 'CANCELLED' ? statusForm.cancelledReason : undefined,
    })
    message.success(statusForm.status === 'CANCELLED' ? 'ยกเลิกออเดอร์และคืนสต็อกที่จองไว้แล้ว' : statusForm.status === 'SHIPPED' ? 'จัดส่งแล้ว และตัดสต็อกออกจากคลังเรียบร้อย' : 'บันทึกสถานะออเดอร์แล้ว')
    await refreshDetail(selected.value.id); await load(meta.value.page)
  } catch (error) { message.error(apiMessage(error, 'บันทึกสถานะไม่สำเร็จ')) } finally { saving.value = false }
}

// Work queues shown as tabs. Each maps to the API's status/paymentStatus/queue filters.
type Summary = { all: number; verifying: number; toConfirm: number; awaitingPayment: number; confirmed: number; packing: number; shipped: number; delivered: number; cancelled: number; paidToday: string }
const summary = ref<Summary | null>(null)
const queues = computed(() => [
  { key: 'all', label: 'ทั้งหมด', count: summary.value?.all, icon: Inbox },
  { key: 'verifying', label: 'รอตรวจสลิป', count: summary.value?.verifying, icon: ReceiptText, urgent: true },
  { key: 'toConfirm', label: 'รอยืนยัน', count: summary.value?.toConfirm, icon: ClipboardCheck, urgent: true },
  { key: 'CONFIRMED', label: 'รอแพ็ก', count: summary.value?.confirmed, icon: Package },
  { key: 'PACKING', label: 'กำลังแพ็ก', count: summary.value?.packing, icon: PackageCheck },
  { key: 'SHIPPED', label: 'จัดส่งแล้ว', count: summary.value?.shipped, icon: Truck },
  { key: 'awaitingPayment', label: 'รอชำระเงิน', count: summary.value?.awaitingPayment, icon: Clock },
  { key: 'DELIVERED', label: 'สำเร็จ', count: summary.value?.delivered, icon: CheckCircle2 },
  { key: 'CANCELLED', label: 'ยกเลิก', count: summary.value?.cancelled, icon: Ban },
])
const queueParams = computed(() => {
  const key = filters.queue
  if (key === 'all') return {}
  if (['verifying', 'toConfirm', 'awaitingPayment'].includes(key)) return { queue: key }
  return { status: key }
})
function selectQueue(key: string) { filters.queue = key; void load(1) }
async function loadSummary() {
  try { summary.value = (await api.get<ApiEnvelope<Summary>>('/orders/summary')).data.data } catch { /* tabs simply show no counts */ }
}
const kpis = computed(() => [
  { label: 'รอตรวจสลิป', value: summary.value?.verifying ?? '–', tone: 'warn', icon: ReceiptText, queue: 'verifying' },
  { label: 'รอยืนยันออเดอร์', value: summary.value?.toConfirm ?? '–', tone: 'info', icon: ClipboardCheck, queue: 'toConfirm' },
  { label: 'ต้องแพ็กและส่ง', value: summary.value ? summary.value.confirmed + summary.value.packing : '–', tone: 'ink', icon: Package, queue: 'CONFIRMED' },
  { label: 'ยอดชำระแล้ววันนี้', value: summary.value ? money(summary.value.paidToday) : '–', tone: 'ok', icon: Wallet, queue: null },
])

// Progress shown in the drawer: the order's place in the fulfilment flow.
const flow: OrderStatus[] = ['PENDING', 'CONFIRMED', 'PACKING', 'SHIPPED', 'DELIVERED']
const flowIndex = computed(() => selected.value ? flow.indexOf(selected.value.status as OrderStatus) : -1)
const nextAction = computed(() => {
  const o = selected.value
  if (!o || o.status === 'CANCELLED' || o.status === 'DELIVERED') return null
  if (o.paymentStatus === 'VERIFYING') return 'ตรวจสลิปและอนุมัติการชำระเงิน'
  if (o.paymentStatus !== 'PAID') return 'รอลูกค้าโอนเงินและแนบสลิป'
  if (o.status === 'PENDING') return 'ยืนยันออเดอร์'
  if (o.status === 'CONFIRMED') return 'เริ่มแพ็กสินค้า'
  if (o.status === 'PACKING') return 'กรอกเลขพัสดุและเปลี่ยนเป็นจัดส่งแล้ว'
  if (o.status === 'SHIPPED') return 'ยืนยันเมื่อลูกค้าได้รับสินค้า'
  return null
})
function quickStatus(status: OrderStatus) { statusForm.status = status }
// Opens the A6 label view in a new tab and prints it.
function printLabels(ids: Array<string | number>) {
  if (!ids.length) return
  const url = ids.length === 1 ? `/orders/${ids[0]}/label?autoprint=1` : `/orders/label?ids=${ids.join(',')}&autoprint=1`
  window.open(url, '_blank', 'noopener')
}
const printableOrders = computed(() => orders.value.filter((order) => ['CONFIRMED', 'PACKING'].includes(order.status)))

// Slip viewer. Browsers block opening data: URLs in a new tab, so the slip is shown
// in a modal, and "open in new tab" / "download" go through a temporary blob URL.
const slipViewerOpen = ref(false)
const slipZoom = ref(1)
watch(slipViewerOpen, (open) => { if (open) slipZoom.value = 1 })
function slipBlobUrl(): string | null {
  const data = selected.value?.paymentSlipData
  const match = data?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/)
  if (!match) return null
  const bytes = Uint8Array.from(atob(match[2]!), (char) => char.charCodeAt(0))
  return URL.createObjectURL(new Blob([bytes], { type: match[1] }))
}
function openSlipInNewTab() {
  const url = slipBlobUrl()
  if (!url) { message.error('เปิดสลิปไม่ได้'); return }
  window.open(url, '_blank', 'noopener')
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
function downloadSlip() {
  const url = slipBlobUrl()
  if (!url || !selected.value) { message.error('ดาวน์โหลดสลิปไม่ได้'); return }
  const ext = selected.value.paymentSlipData?.startsWith('data:image/png') ? 'png' : selected.value.paymentSlipData?.startsWith('data:image/webp') ? 'webp' : 'jpg'
  const link = document.createElement('a')
  link.href = url; link.download = `slip-${selected.value.orderNo}.${ext}`
  document.body.appendChild(link); link.click(); link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
async function copyText(text?: string | null) {
  if (!text) return
  try { await navigator.clipboard.writeText(text); message.success('คัดลอกแล้ว') } catch { message.error('คัดลอกไม่สำเร็จ') }
}
function relative(value: string) {
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000)
  if (minutes < 1) return 'เมื่อสักครู่'
  if (minutes < 60) return `${minutes} นาทีที่แล้ว`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} ชม.ที่แล้ว`
  return date(value)
}

onMounted(() => { void load() })
</script>

<template>
  <div class="page-shell orders-page ov">
    <header class="ov-head">
      <div>
        <p class="ov-eyebrow">JEFFB STORE</p>
        <h1>คำสั่งซื้อ</h1>
        <p class="ov-sub">ตรวจสลิป ยืนยันออเดอร์ และติดตามการจัดส่งในที่เดียว</p>
      </div>
      <a-button class="ov-refresh" :loading="loading" @click="load(meta.page)"><RefreshCw :size="15" /> รีเฟรช</a-button>
    </header>

    <section class="ov-kpis" aria-label="สรุปงานที่ต้องทำ">
      <button v-for="kpi in kpis" :key="kpi.label" type="button" class="ov-kpi" :class="[`tone-${kpi.tone}`, { clickable: kpi.queue, active: kpi.queue && filters.queue === kpi.queue }]" :disabled="!kpi.queue" @click="kpi.queue && selectQueue(kpi.queue)">
        <span class="ov-kpi-icon"><component :is="kpi.icon" :size="18" /></span>
        <span class="ov-kpi-text"><small>{{ kpi.label }}</small><strong>{{ kpi.value }}</strong></span>
        <ChevronRight v-if="kpi.queue" class="ov-kpi-arrow" :size="16" />
      </button>
    </section>

    <a-card class="ov-card" :bordered="false">
      <nav class="ov-tabs" aria-label="คิวงาน">
        <button v-for="queue in queues" :key="queue.key" type="button" class="ov-tab" :class="{ active: filters.queue === queue.key, urgent: queue.urgent && (queue.count ?? 0) > 0 }" @click="selectQueue(queue.key)">
          <component :is="queue.icon" :size="15" /> {{ queue.label }}<span v-if="queue.count !== undefined" class="ov-tab-count">{{ queue.count }}</span>
        </button>
      </nav>

      <div class="ov-toolbar">
        <a-input v-model:value="filters.q" class="ov-search" placeholder="ค้นหาเลขออเดอร์ ชื่อลูกค้า หรือเบอร์โทร" allow-clear @press-enter="load(1)" @change="!filters.q && load(1)">
          <template #prefix><Search :size="16" /></template>
        </a-input>
        <span class="ov-count">{{ meta.totalItems.toLocaleString('th-TH') }} รายการ</span>
        <a-button v-if="printableOrders.length" @click="printLabels(printableOrders.map((order) => order.id))"><Printer :size="15" /> พิมพ์ใบปะหน้า {{ printableOrders.length }} ใบ</a-button>
      </div>

      <a-table class="ov-table" :data-source="orders" :loading="loading" :pagination="{ current: meta.page, pageSize: meta.pageSize, total: meta.totalItems, showSizeChanger: false, showTotal: (total: number) => `ทั้งหมด ${total} รายการ` }" row-key="id" :custom-row="(record: Order) => ({ onClick: () => openDetail(record), class: 'ov-row' })" @change="(pagination: any) => load(pagination.current)">
        <template #emptyText><div class="ov-empty"><Inbox :size="36" /><strong>ไม่มีออเดอร์ในคิวนี้</strong><span>ลองเลือกแท็บอื่น หรือเปลี่ยนคำค้นหา</span></div></template>
        <a-table-column key="orderNo" title="ออเดอร์">
          <template #default="{ record }"><div class="order-cell"><span v-if="record.previewItems?.length" class="order-thumbs" aria-hidden="true"><StoreThumb v-for="(preview, index) in record.previewItems" :key="index" class="order-thumb" :src="preview.imageUrl" :alt="preview.productName" :size="44" /><span v-if="(record.lineCount ?? 0) > record.previewItems.length" class="order-more">+{{ record.lineCount - record.previewItems.length }}</span></span><span class="order-cell-text"><strong class="ov-orderno">{{ record.orderNo }}</strong><small class="table-subtext" :title="date(record.createdAt)">{{ relative(record.createdAt) }}<template v-if="record.itemCount"> · {{ record.itemCount }} ชิ้น</template></small><small v-if="record.previewItems?.length" class="table-subtext order-names" :title="record.previewItems.map((item: { productName: string }) => item.productName).join(', ')">{{ record.previewItems.map((item: { productName: string }) => item.productName).join(', ') }}</small></span></div></template>
        </a-table-column>
        <a-table-column key="customer" title="ลูกค้า"><template #default="{ record }"><span class="ov-customer">{{ record.customerName }}</span><small class="table-subtext">{{ formatPhone(record.customerPhone) }}</small></template></a-table-column>
        <a-table-column key="status" title="สถานะ"><template #default="{ record }"><div class="ov-badges"><span class="ov-badge" :class="`st-${record.status}`">{{ statusLabel(record.status) }}</span><span class="ov-badge" :class="`pay-${record.paymentStatus || 'PENDING'}`">{{ paymentInfo(record.paymentStatus).label }}</span></div></template></a-table-column>
        <a-table-column key="total" title="ยอดรวม" align="right"><template #default="{ record }"><strong class="ov-money">{{ money(record.total) }}</strong><small class="table-subtext">รวมค่าส่ง {{ money(record.shippingFee) }}</small></template></a-table-column>
        <a-table-column key="action" align="right" :width="56"><template #default><ChevronRight class="ov-row-arrow" :size="18" /></template></a-table-column>
      </a-table>
    </a-card>

    <a-drawer v-model:open="detailOpen" width="600" class="ov-drawer" :title="null" :closable="true">
      <template v-if="selected">
        <div class="ovd-head">
          <div><p class="ov-eyebrow">ORDER</p><h2>{{ selected.orderNo }} <button type="button" class="ovd-copy" aria-label="คัดลอกเลขออเดอร์" @click="copyText(selected.orderNo)"><Copy :size="14" /></button></h2><small>{{ date(selected.createdAt) }}</small></div>
          <div class="ovd-head-side"><div class="ov-badges"><span class="ov-badge" :class="`st-${selected.status}`">{{ statusLabel(selected.status) }}</span><span class="ov-badge" :class="`pay-${selected.paymentStatus || 'PENDING'}`">{{ paymentInfo(selected.paymentStatus).label }}</span></div><a-button v-if="selected.status !== 'CANCELLED'" :type="['CONFIRMED', 'PACKING'].includes(selected.status) ? 'primary' : 'default'" @click="printLabels([selected.id])"><Printer :size="15" /> พิมพ์ใบปะหน้า</a-button></div>
        </div>

        <ol v-if="selected.status !== 'CANCELLED'" class="ovd-flow" aria-label="ความคืบหน้า">
          <li v-for="(step, index) in flow" :key="step" :class="{ done: index < flowIndex, current: index === flowIndex }"><span>{{ index < flowIndex ? '✓' : index + 1 }}</span><small>{{ statusLabel(step) }}</small></li>
        </ol>
        <a-alert v-else type="error" show-icon :message="`ยกเลิกแล้ว${selected.cancelledReason ? ': ' + selected.cancelledReason : ''}`" class="ovd-block" />
        <div v-if="nextAction" class="ovd-next"><AlertTriangle :size="16" /> ขั้นถัดไป: <strong>{{ nextAction }}</strong></div>

        <section class="ovd-card">
          <h3><Wallet :size="16" /> การชำระเงิน</h3>
          <template v-if="selected.paymentSlipData">
            <div class="ovd-pay">
              <button type="button" class="ovd-slip" aria-label="ดูสลิปขนาดเต็ม" @click="slipViewerOpen = true"><img :src="selected.paymentSlipData" alt="สลิปการโอนเงิน" /><span>ดูขนาดเต็ม</span></button>
              <dl class="ovd-dl">
                <div><dt>ยอดโอน</dt><dd :class="{ bad: amountMismatch }">{{ money(selected.paymentAmount || 0) }}</dd></div>
                <div><dt>ยอดออเดอร์</dt><dd>{{ money(selected.total) }}</dd></div>
                <div v-if="selected.paymentTransferredAt"><dt>เวลาโอน</dt><dd>{{ date(selected.paymentTransferredAt) }}</dd></div>
                <div v-if="selected.paymentReviewedAt"><dt>ตรวจเมื่อ</dt><dd>{{ date(selected.paymentReviewedAt) }}</dd></div>
              </dl>
            </div>
            <a-alert v-if="amountMismatch" type="error" show-icon message="ยอดโอนไม่ตรงกับยอดคำสั่งซื้อ" class="ovd-block" />
            <a-alert v-if="selected.paymentStatus === 'REJECTED' && selected.paymentRejectReason" type="warning" show-icon :message="`ปฏิเสธแล้ว: ${selected.paymentRejectReason}`" class="ovd-block" />
            <div v-if="canManage && selected.paymentStatus === 'VERIFYING' && selected.status !== 'CANCELLED'" class="ovd-actions">
              <a-popconfirm title="ยืนยันว่าได้รับเงินแล้ว?" ok-text="อนุมัติ" cancel-text="ยกเลิก" @confirm="reviewPayment('APPROVE')"><a-button type="primary" size="large" :loading="reviewing" class="ovd-approve"><CheckCircle2 :size="16" /> อนุมัติสลิป</a-button></a-popconfirm>
              <a-button danger size="large" :loading="reviewing" @click="rejectOpen = true"><XCircle :size="16" /> ปฏิเสธ</a-button>
            </div>
          </template>
          <p v-else class="ovd-muted">ลูกค้ายังไม่ได้แนบสลิป</p>
        </section>

        <section class="ovd-card">
          <h3><MapPin :size="16" /> จัดส่งถึง</h3>
          <p class="ovd-name">{{ selected.customerName }}</p>
          <p class="ovd-line"><Phone :size="14" /> <a :href="telHref(selected.customerPhone)">{{ formatPhone(selected.customerPhone) }}</a></p>
          <p class="ovd-addr">{{ selected.shippingAddress }} {{ selected.postalCode }} <button type="button" class="ovd-copy" aria-label="คัดลอกที่อยู่" @click="copyText(`${selected.customerName} ${formatPhone(selected.customerPhone)}\n${selected.shippingAddress} ${selected.postalCode}`)"><Copy :size="14" /></button></p>
          <p v-if="selected.trackingNo" class="ovd-line"><Truck :size="14" /> เลขพัสดุ <strong>{{ selected.trackingNo }}</strong> <button type="button" class="ovd-copy" aria-label="คัดลอกเลขพัสดุ" @click="copyText(selected.trackingNo)"><Copy :size="14" /></button></p>
        </section>

        <section class="ovd-card">
          <h3><Package :size="16" /> สินค้า {{ selected.items?.length || 0 }} รายการ</h3>
          <div v-for="item in selected.items" :key="`${item.variantId ?? item.sku}-${item.color ?? ''}-${item.size ?? ''}`" class="ovd-item"><StoreThumb :src="item.imageUrl" :alt="item.productName" :size="52" /><span class="ovd-item-text"><strong>{{ item.productName }}</strong><small><template v-if="item.color || item.size">{{ [item.color, item.size].filter(Boolean).join(' / ') }} · </template>SKU {{ item.sku }}</small></span><span class="ovd-item-qty">× {{ Number(item.quantity) }}</span><strong class="ovd-item-total">{{ money(item.lineTotal) }}</strong></div>
          <div class="ovd-sum"><span>ค่าสินค้า</span><span>{{ money(selected.subtotal) }}</span></div>
          <div class="ovd-sum"><span>ค่าจัดส่ง EMS</span><span>{{ money(selected.shippingFee) }}</span></div>
          <div class="ovd-sum ovd-grand"><span>ยอดรวม</span><strong>{{ money(selected.total) }}</strong></div>
        </section>

        <section v-if="canManage && nextStatuses.length" class="ovd-card">
          <h3><ClipboardCheck :size="16" /> อัปเดตสถานะ</h3>
          <div class="ovd-chips"><button v-for="item in nextStatuses" :key="item.value" type="button" class="ovd-chip" :class="{ active: statusForm.status === item.value, danger: item.value === 'CANCELLED' }" @click="quickStatus(item.value)">{{ item.label }}</button></div>
          <a-alert v-if="needsPayment" type="info" show-icon message="ต้องอนุมัติสลิปก่อน จึงจะเปลี่ยนเป็นสถานะนี้ได้" class="ovd-block" />
          <a-form layout="vertical" class="ovd-form">
            <a-form-item v-if="statusForm.status === 'SHIPPED' || selected.status === 'SHIPPED'" label="เลขพัสดุ" :validate-status="needsTracking ? 'error' : undefined" :help="needsTracking ? 'ต้องกรอกเลขพัสดุก่อนเปลี่ยนเป็นจัดส่งแล้ว' : undefined"><a-input v-model:value="statusForm.trackingNo" size="large" placeholder="เช่น EM123456789TH" /></a-form-item>
            <a-form-item v-if="statusForm.status === 'CANCELLED'" label="เหตุผลที่ยกเลิก"><a-textarea v-model:value="statusForm.cancelledReason" :rows="2" placeholder="สต็อกที่จองไว้จะถูกคืนอัตโนมัติ" /></a-form-item>
            <a-form-item label="หมายเหตุภายใน"><a-textarea v-model:value="statusForm.remark" :rows="2" placeholder="ลูกค้าไม่เห็นข้อความนี้" /></a-form-item>
          </a-form>
        </section>
        <p v-else-if="!nextStatuses.length" class="ovd-muted ovd-final">คำสั่งซื้อนี้อยู่ในสถานะสุดท้ายแล้ว</p>
      </template>
      <template #footer>
        <div class="ovd-footer">
          <a-button size="large" @click="detailOpen = false">ปิด</a-button>
          <a-popconfirm v-if="canManage && nextStatuses.length" :title="statusForm.status === 'CANCELLED' ? 'ยืนยันยกเลิกออเดอร์? สต็อกที่จองไว้จะถูกคืน' : statusForm.status === 'SHIPPED' ? 'ยืนยันจัดส่ง? ระบบจะตัดสต็อกออกจากคลังทันที' : `ยืนยันเปลี่ยนเป็น ${statusLabel(statusForm.status || '')}?`" ok-text="ยืนยัน" cancel-text="ยกเลิก" :disabled="!canSaveStatus" @confirm="saveStatus">
            <a-button type="primary" size="large" class="ovd-save" :loading="saving" :disabled="!canSaveStatus" :danger="statusForm.status === 'CANCELLED'"><PackageCheck :size="16" /> {{ statusForm.status ? `บันทึก: ${statusLabel(statusForm.status)}` : 'เลือกสถานะก่อน' }}</a-button>
          </a-popconfirm>
        </div>
      </template>
    </a-drawer>


    <a-modal v-model:open="slipViewerOpen" :title="selected ? `สลิป · ${selected.orderNo}` : 'สลิป'" :footer="null" width="min(720px, 96vw)" centered class="ov-slip-modal">
      <div class="ovs-toolbar">
        <span v-if="selected">ยอดโอน <strong :class="{ bad: amountMismatch }">{{ money(selected.paymentAmount || 0) }}</strong> / ยอดออเดอร์ <strong>{{ money(selected.total) }}</strong></span>
        <span class="ovs-tools">
          <a-button size="small" aria-label="ย่อ" :disabled="slipZoom <= 1" @click="slipZoom = Math.max(1, slipZoom - 0.5)"><Minus :size="14" /></a-button>
          <span class="ovs-zoom">{{ Math.round(slipZoom * 100) }}%</span>
          <a-button size="small" aria-label="ขยาย" :disabled="slipZoom >= 3" @click="slipZoom = Math.min(3, slipZoom + 0.5)"><Plus :size="14" /></a-button>
          <a-button size="small" @click="openSlipInNewTab"><ExternalLink :size="14" /> แท็บใหม่</a-button>
          <a-button size="small" @click="downloadSlip"><Download :size="14" /> ดาวน์โหลด</a-button>
        </span>
      </div>
      <div class="ovs-stage" :class="{ zoomed: slipZoom > 1 }" @click="slipZoom = slipZoom > 1 ? 1 : 2">
        <img v-if="selected?.paymentSlipData" :src="selected.paymentSlipData" alt="สลิปการโอนเงิน" :style="{ width: `${slipZoom * 100}%` }" />
      </div>
      <div v-if="canManage && selected?.paymentStatus === 'VERIFYING' && selected.status !== 'CANCELLED'" class="ovd-actions">
        <a-popconfirm title="ยืนยันว่าได้รับเงินแล้ว?" ok-text="อนุมัติ" cancel-text="ยกเลิก" @confirm="slipViewerOpen = false; reviewPayment('APPROVE')"><a-button type="primary" size="large" :loading="reviewing" class="ovd-approve"><CheckCircle2 :size="16" /> อนุมัติสลิป</a-button></a-popconfirm>
        <a-button danger size="large" :loading="reviewing" @click="slipViewerOpen = false; rejectOpen = true"><XCircle :size="16" /> ปฏิเสธ</a-button>
      </div>
    </a-modal>
    <a-modal v-model:open="rejectOpen" title="ปฏิเสธสลิป" ok-text="ปฏิเสธสลิป" cancel-text="ยกเลิก" :ok-button-props="{ danger: true, loading: reviewing }" @ok="reviewPayment('REJECT')">
      <p>ลูกค้าจะเห็นเหตุผลนี้ และส่งสลิปใหม่ได้</p>
      <div class="ovd-chips" style="margin-bottom: 10px"><button v-for="reason in ['ยอดโอนไม่ตรง', 'สลิปไม่ชัด', 'ไม่พบยอดเข้าบัญชี', 'สลิปซ้ำ']" :key="reason" type="button" class="ovd-chip" :class="{ active: rejectReason === reason }" @click="rejectReason = reason">{{ reason }}</button></div>
      <a-textarea v-model:value="rejectReason" :rows="3" :maxlength="500" placeholder="หรือพิมพ์เหตุผลเอง" />
    </a-modal>
  </div>
</template>

<style scoped>
.ov { --ink: #332600; --accent: #f5b400; --soft: #fff8dc; --line: #efe6cc; --muted: #8a7642; display: grid; gap: 18px; }
.ov-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; }
.ov-eyebrow { margin: 0; font-size: 11px; font-weight: 800; letter-spacing: .16em; color: #b17d00; }
.ov-head h1 { margin: 4px 0 2px; font-size: 28px; font-weight: 800; color: var(--ink); }
.ov-sub { margin: 0; color: var(--muted); }
.ov-refresh { border-radius: 10px; }

.ov-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.ov-kpi { display: flex; align-items: center; gap: 12px; padding: 16px; border: 1px solid var(--line); border-radius: 16px; background: #fff; text-align: left; font: inherit; color: var(--ink); cursor: default; transition: transform .15s, box-shadow .15s, border-color .15s; }
.ov-kpi.clickable { cursor: pointer; } .ov-kpi.clickable:hover { transform: translateY(-2px); box-shadow: 0 10px 24px rgba(51, 38, 0, .08); }
.ov-kpi.active { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(245, 180, 0, .25); }
.ov-kpi:disabled { opacity: 1; }
.ov-kpi-icon { display: grid; place-items: center; flex: 0 0 auto; width: 40px; height: 40px; border-radius: 12px; }
.tone-warn .ov-kpi-icon { background: #fff1d6; color: #b45309; } .tone-info .ov-kpi-icon { background: #e8f1ff; color: #1d4ed8; }
.tone-ink .ov-kpi-icon { background: var(--ink); color: var(--accent); } .tone-ok .ov-kpi-icon { background: #e7f7ee; color: #15803d; }
.ov-kpi-text { display: grid; min-width: 0; flex: 1; } .ov-kpi-text small { font-size: 12px; color: var(--muted); } .ov-kpi-text strong { font-size: 22px; font-weight: 800; line-height: 1.2; }
.ov-kpi-arrow { color: #c9b98a; }

.ov-card { border-radius: 18px; border: 1px solid var(--line); } .ov-card :deep(.ant-card-body) { padding: 0; }
.ov-tabs { display: flex; gap: 4px; padding: 10px 12px 0; overflow-x: auto; border-bottom: 1px solid var(--line); scrollbar-width: thin; }
.ov-tab { display: inline-flex; align-items: center; gap: 6px; flex: 0 0 auto; padding: 10px 12px 12px; border: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; background: none; font: inherit; font-size: 14px; font-weight: 600; color: var(--muted); cursor: pointer; white-space: nowrap; }
.ov-tab:hover { color: var(--ink); } .ov-tab.active { color: var(--ink); border-bottom-color: var(--accent); }
.ov-tab-count { min-width: 22px; padding: 1px 7px; border-radius: 999px; background: #f3eedf; color: var(--ink); font-size: 12px; font-weight: 700; text-align: center; }
.ov-tab.active .ov-tab-count { background: var(--ink); color: var(--accent); } .ov-tab.urgent .ov-tab-count { background: #fde68a; color: #7c4a00; }
.ov-toolbar { display: flex; align-items: center; gap: 12px; padding: 14px 16px; }
.ov-search { max-width: 420px; border-radius: 10px; } .ov-count { margin-left: auto; font-size: 13px; color: var(--muted); }
.ov-table :deep(.ant-table-thead > tr > th) { background: #fbf8ef; color: var(--muted); font-size: 12px; font-weight: 700; }
.ov-table :deep(.ov-row) { cursor: pointer; } .ov-table :deep(.ov-row:hover > td) { background: #fffbeb !important; }
.ov-row-arrow { color: #c9b98a; }
.ov-orderno { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .02em; color: var(--ink); }
.ov-customer { font-weight: 600; color: var(--ink); } .ov-money { font-size: 15px; color: var(--ink); }
.ov-badges { display: flex; flex-wrap: wrap; gap: 6px; }
.ov-badge { display: inline-flex; align-items: center; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; white-space: nowrap; }
.st-PENDING { background: #f3eedf; color: #6b5a2a; } .st-CONFIRMED { background: #e8f1ff; color: #1d4ed8; } .st-PACKING { background: #fff1d6; color: #b45309; }
.st-SHIPPED { background: #e0f2fe; color: #0369a1; } .st-DELIVERED { background: #e7f7ee; color: #15803d; } .st-CANCELLED { background: #fdecec; color: #b91c1c; }
.pay-PENDING { background: #f5f5f4; color: #57534e; } .pay-VERIFYING { background: #fde68a; color: #7c4a00; } .pay-PAID { background: #dcfce7; color: #166534; } .pay-REJECTED { background: #fee2e2; color: #991b1b; }
.ov-empty { display: grid; justify-items: center; gap: 6px; padding: 40px 0; color: var(--muted); } .ov-empty strong { color: var(--ink); }

.order-cell { display: flex; align-items: center; gap: 12px; min-width: 0; }
.order-cell-text { display: grid; min-width: 0; }
.order-thumbs { display: flex; align-items: center; flex: 0 0 auto; }
.order-thumbs :deep(.order-thumb) { border-radius: 10px; border: 2px solid #fff; box-shadow: 0 2px 6px rgba(0, 0, 0, .08); }
.order-thumbs :deep(.order-thumb + .order-thumb) { margin-left: -18px; }
.order-more { margin-left: -12px; z-index: 1; min-width: 26px; height: 26px; padding: 0 5px; border-radius: 999px; background: var(--ink); color: var(--accent); font-size: 11px; font-weight: 700; display: grid; place-items: center; border: 2px solid #fff; }
.order-names { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.ovd-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 18px; }
.ovd-head h2 { display: flex; align-items: center; gap: 6px; margin: 2px 0; font-size: 22px; font-weight: 800; color: var(--ink); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.ovd-head small { color: var(--muted); }
.ovd-head-side { display: grid; justify-items: end; gap: 8px; } .ovd-head-side :deep(.ant-btn) { border-radius: 10px; }
.ovd-copy { display: inline-grid; place-items: center; width: 26px; height: 26px; border: 0; border-radius: 8px; background: transparent; color: var(--muted); cursor: pointer; vertical-align: middle; } .ovd-copy:hover { background: var(--soft); color: var(--ink); }
.ovd-flow { display: grid; grid-template-columns: repeat(5, 1fr); margin: 0 0 14px; padding: 0; list-style: none; }
.ovd-flow li { position: relative; display: grid; justify-items: center; gap: 6px; text-align: center; }
.ovd-flow li::before { content: ''; position: absolute; top: 14px; left: -50%; width: 100%; height: 2px; background: var(--line); z-index: 0; } .ovd-flow li:first-child::before { display: none; }
.ovd-flow li.done::before, .ovd-flow li.current::before { background: var(--accent); }
.ovd-flow span { position: relative; z-index: 1; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; background: #fff; border: 2px solid var(--line); color: var(--muted); font-size: 12px; font-weight: 800; }
.ovd-flow li.done span { background: var(--accent); border-color: var(--accent); color: var(--ink); } .ovd-flow li.current span { background: var(--ink); border-color: var(--ink); color: var(--accent); box-shadow: 0 0 0 4px rgba(245, 180, 0, .25); }
.ovd-flow small { font-size: 11px; color: var(--muted); } .ovd-flow li.current small { color: var(--ink); font-weight: 700; }
.ovd-next { display: flex; align-items: center; gap: 8px; margin-bottom: 16px; padding: 10px 14px; border-radius: 12px; background: var(--soft); color: #7c5a00; font-size: 13px; } .ovd-next strong { color: var(--ink); }
.ovd-card { margin-bottom: 14px; padding: 16px; border: 1px solid var(--line); border-radius: 16px; background: #fff; }
.ovd-card h3 { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; font-size: 15px; font-weight: 800; color: var(--ink); } .ovd-card h3 :deep(svg) { color: #b17d00; }
.ovd-block { margin-top: 10px; border-radius: 10px; }
.ovd-pay { display: grid; grid-template-columns: 140px 1fr; gap: 16px; align-items: start; }
.ovd-slip { position: relative; display: block; border-radius: 12px; overflow: hidden; border: 1px solid var(--line); background: #fafaf9; }
.ovd-slip img { display: block; width: 100%; max-height: 220px; object-fit: contain; }
.ovd-slip span { position: absolute; left: 0; right: 0; bottom: 0; padding: 4px; background: rgba(51, 38, 0, .72); color: #fff; font-size: 11px; text-align: center; opacity: 0; transition: opacity .15s; } .ovd-slip:hover span { opacity: 1; }
.ovd-dl { margin: 0; display: grid; gap: 8px; } .ovd-dl div { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; }
.ovd-dl dt { color: var(--muted); } .ovd-dl dd { margin: 0; font-weight: 700; color: var(--ink); } .ovd-dl dd.bad { color: #b91c1c; }
.ovd-actions { display: flex; gap: 8px; margin-top: 14px; } .ovd-actions :deep(.ant-btn) { border-radius: 10px; } .ovd-approve { flex: 1; }
.ovd-muted { margin: 0; color: var(--muted); } .ovd-final { padding: 14px; text-align: center; background: #fafaf9; border-radius: 12px; }
.ovd-name { margin: 0 0 4px; font-weight: 800; font-size: 15px; color: var(--ink); }
.ovd-line { display: flex; align-items: center; gap: 6px; margin: 4px 0; color: #4b4128; } .ovd-line a { color: inherit; }
.ovd-addr { margin: 6px 0; line-height: 1.6; color: #4b4128; }
.ovd-item { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px dashed var(--line); }
.ovd-item-text { display: grid; min-width: 0; } .ovd-item-text strong { color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .ovd-item-text small { color: var(--muted); }
.ovd-item-qty { color: var(--muted); font-weight: 600; } .ovd-item-total { color: var(--ink); }
.ovd-sum { display: flex; justify-content: space-between; padding-top: 8px; color: #4b4128; } .ovd-grand { margin-top: 4px; padding-top: 10px; border-top: 1px solid var(--line); font-size: 16px; } .ovd-grand strong { font-size: 18px; color: var(--ink); }
.ovd-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.ovd-chip { padding: 8px 14px; border: 1.5px solid var(--line); border-radius: 999px; background: #fff; font: inherit; font-size: 13px; font-weight: 700; color: var(--ink); cursor: pointer; transition: background .15s, border-color .15s; }
.ovd-chip:hover { border-color: var(--ink); } .ovd-chip.active { background: var(--ink); border-color: var(--ink); color: var(--accent); }
.ovd-chip.danger { color: #b91c1c; } .ovd-chip.danger.active { background: #b91c1c; border-color: #b91c1c; color: #fff; }
.ovd-form { margin-top: 14px; } .ovd-form :deep(.ant-input), .ovd-form :deep(.ant-input-affix-wrapper) { border-radius: 10px; }
.ovd-footer { display: flex; justify-content: flex-end; gap: 8px; } .ovd-footer :deep(.ant-btn) { border-radius: 10px; } .ovd-save { min-width: 200px; }

@media (max-width: 1100px) { .ov-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 640px) { .ov-head { flex-direction: column; align-items: flex-start; } .ov-kpis { grid-template-columns: 1fr 1fr; } .ov-kpi { padding: 12px; } .ov-kpi-text strong { font-size: 18px; } .ovd-pay { grid-template-columns: 1fr; } .ovd-flow small { font-size: 10px; } .ov-count { display: none; } }
@media (prefers-reduced-motion: reduce) { .ov-kpi, .ov-kpi:hover { transition: none; transform: none; } }
.ovd-slip { padding: 0; width: 100%; cursor: zoom-in; font: inherit; }
.ovd-slip span { opacity: 1; }
.ovs-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; font-size: 13px; color: var(--muted); }
.ovs-toolbar strong { color: var(--ink); } .ovs-toolbar strong.bad { color: #b91c1c; }
.ovs-tools { display: inline-flex; align-items: center; gap: 6px; } .ovs-zoom { min-width: 44px; text-align: center; font-weight: 700; color: var(--ink); }
.ovs-stage { max-height: 70vh; overflow: auto; display: flex; justify-content: center; align-items: flex-start; padding: 8px; border-radius: 12px; background: #f5f3ee; cursor: zoom-in; }
.ovs-stage.zoomed { cursor: zoom-out; justify-content: flex-start; }
.ovs-stage img { display: block; max-width: none; height: auto; border-radius: 8px; box-shadow: 0 6px 20px rgba(0, 0, 0, .12); }
.ovs-stage:not(.zoomed) img { max-width: 100%; max-height: 66vh; width: auto !important; object-fit: contain; }
</style>

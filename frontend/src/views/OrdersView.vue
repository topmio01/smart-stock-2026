<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { CheckCircle2, Eye, PackageCheck, RefreshCw, XCircle } from '@lucide/vue'
import { api, apiMessage } from '../services/api'
import type { ApiEnvelope, Order, OrderStatus, PaginationMeta } from '../types/api'
import { useAuthStore } from '../stores/auth'
import StoreThumb from '../components/StoreThumb.vue'

type PaymentStatus = 'PENDING' | 'VERIFYING' | 'PAID' | 'REJECTED'
type OrderDetail = Order & { allowedTransitions?: OrderStatus[]; paymentReviewedAt?: string | null; paymentRejectReason?: string | null }

const auth = useAuthStore()
const canManage = computed(() => auth.hasPermission('orders.manage'))
const orders = ref<Order[]>([]); const loading = ref(false); const selected = ref<OrderDetail | null>(null); const detailOpen = ref(false)
const filters = reactive({ q: '', status: '', paymentStatus: '' }); const meta = ref<PaginationMeta>({ page: 1, pageSize: 20, totalItems: 0, totalPages: 0 })
const saving = ref(false); const reviewing = ref(false)
// Form for the status change, kept apart from the loaded order so the current status stays visible.
const statusForm = reactive<{ status: OrderStatus | undefined; trackingNo: string; remark: string; cancelledReason: string }>({ status: undefined, trackingNo: '', remark: '', cancelledReason: '' })
const rejectOpen = ref(false); const rejectReason = ref('')

const statuses: Array<{ value: OrderStatus; label: string }> = [{ value: 'PENDING', label: 'รอดำเนินการ' }, { value: 'CONFIRMED', label: 'ยืนยันแล้ว' }, { value: 'PACKING', label: 'กำลังแพ็ก' }, { value: 'SHIPPED', label: 'จัดส่งแล้ว' }, { value: 'DELIVERED', label: 'ส่งสำเร็จ' }, { value: 'CANCELLED', label: 'ยกเลิก' }]
const paymentStatuses: Array<{ value: PaymentStatus; label: string; color: string }> = [{ value: 'PENDING', label: 'รอชำระเงิน', color: 'default' }, { value: 'VERIFYING', label: 'รอตรวจสลิป', color: 'orange' }, { value: 'PAID', label: 'ชำระแล้ว', color: 'green' }, { value: 'REJECTED', label: 'สลิปไม่ผ่าน', color: 'red' }]
const statusLabel = (value: string) => statuses.find((item) => item.value === value)?.label || value
const statusColor = (value: string) => value === 'CANCELLED' ? 'red' : value === 'DELIVERED' ? 'green' : value === 'SHIPPED' ? 'blue' : 'gold'
const paymentInfo = (value?: string | null) => paymentStatuses.find((item) => item.value === (value || 'PENDING')) ?? paymentStatuses[0]
const money = (value: string | number) => `฿${Number(value).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const date = (value: string) => new Date(value).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' })

const nextStatuses = computed(() => (selected.value?.allowedTransitions ?? []).map((value) => ({ value, label: statusLabel(value) })))
const needsPayment = computed(() => !!statusForm.status && statusForm.status !== 'CANCELLED' && selected.value?.paymentStatus !== 'PAID')
const needsTracking = computed(() => statusForm.status === 'SHIPPED' && !statusForm.trackingNo.trim())
const amountMismatch = computed(() => !!selected.value?.paymentAmount && Math.round(Number(selected.value.paymentAmount) * 100) !== Math.round(Number(selected.value.total) * 100))
const canSaveStatus = computed(() => canManage.value && !!statusForm.status && !needsPayment.value && !needsTracking.value)

async function load(page = 1) {
  loading.value = true
  try {
    const response = await api.get<ApiEnvelope<Order[]>>('/orders', { params: { page, pageSize: 20, q: filters.q || undefined, status: filters.status || undefined, paymentStatus: filters.paymentStatus || undefined } })
    orders.value = response.data.data; meta.value = response.data.meta!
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

onMounted(() => { void load() })
</script>

<template>
  <div class="page-shell orders-page">
    <div class="page-heading"><div><p class="eyebrow">JEFFB STORE</p><h1>จัดการ Order</h1><p>ตรวจสอบคำสั่งซื้อ ตรวจสลิป และอัปเดตสถานะการจัดส่ง</p></div><a-button @click="load(meta.page)" :loading="loading"><RefreshCw :size="15" /> รีเฟรช</a-button></div>
    <a-card class="surface-card orders-card" :bordered="false">
      <div class="orders-toolbar">
        <a-input-search v-model:value="filters.q" placeholder="ค้นหาเลขออเดอร์ ชื่อลูกค้า หรือเบอร์โทร" allow-clear @search="load(1)" />
        <a-select v-model:value="filters.status" allow-clear placeholder="ทุกสถานะ" @change="load(1)"><a-select-option v-for="item in statuses" :key="item.value" :value="item.value">{{ item.label }}</a-select-option></a-select>
        <a-select v-model:value="filters.paymentStatus" allow-clear placeholder="ทุกสถานะการชำระ" @change="load(1)"><a-select-option v-for="item in paymentStatuses" :key="item.value" :value="item.value">{{ item.label }}</a-select-option></a-select>
      </div>
      <a-table :data-source="orders" :loading="loading" :pagination="{ current: meta.page, pageSize: meta.pageSize, total: meta.totalItems, showSizeChanger: false }" row-key="id" @change="(pagination: any) => load(pagination.current)">
        <a-table-column key="orderNo" title="Order" data-index="orderNo"><template #default="{ record }"><div class="order-cell"><span v-if="record.previewItems?.length" class="order-thumbs" aria-hidden="true"><StoreThumb v-for="(preview, index) in record.previewItems" :key="index" class="order-thumb" :src="preview.imageUrl" :alt="preview.productName" :size="40" /><span v-if="(record.lineCount ?? 0) > record.previewItems.length" class="order-more">+{{ record.lineCount - record.previewItems.length }}</span></span><span class="order-cell-text"><strong>{{ record.orderNo }}</strong><small class="table-subtext">{{ date(record.createdAt) }}<template v-if="record.itemCount"> · {{ record.itemCount }} ชิ้น</template></small><small v-if="record.previewItems?.length" class="table-subtext order-names" :title="record.previewItems.map((item: { productName: string }) => item.productName).join(', ')">{{ record.previewItems.map((item: { productName: string }) => item.productName).join(', ') }}</small></span></div></template></a-table-column>
        <a-table-column key="customer" title="ลูกค้า"><template #default="{ record }"><span>{{ record.customerName }}</span><small class="table-subtext">{{ record.customerPhone }}</small></template></a-table-column>
        <a-table-column key="status" title="สถานะ"><template #default="{ record }"><a-tag :color="statusColor(record.status)">{{ statusLabel(record.status) }}</a-tag></template></a-table-column>
        <a-table-column key="payment" title="การชำระเงิน"><template #default="{ record }"><a-tag :color="paymentInfo(record.paymentStatus).color">{{ paymentInfo(record.paymentStatus).label }}</a-tag></template></a-table-column>
        <a-table-column key="total" title="ยอดรวม" align="right"><template #default="{ record }"><strong>{{ money(record.total) }}</strong><small class="table-subtext">EMS {{ money(record.shippingFee) }}</small></template></a-table-column>
        <a-table-column key="action" title="จัดการ" align="right"><template #default="{ record }"><a-button type="link" @click="openDetail(record)"><Eye :size="15" /> ดูรายละเอียด</a-button></template></a-table-column>
      </a-table>
    </a-card>

    <a-drawer v-model:open="detailOpen" title="รายละเอียดคำสั่งซื้อ" width="560">
      <template v-if="selected">
        <div class="order-detail-head"><div><p class="eyebrow">ORDER</p><h2>{{ selected.orderNo }}</h2></div><div><a-tag :color="statusColor(selected.status)">{{ statusLabel(selected.status) }}</a-tag><a-tag :color="paymentInfo(selected.paymentStatus).color">{{ paymentInfo(selected.paymentStatus).label }}</a-tag></div></div>

        <section class="order-payment-slip">
          <h3>การชำระเงิน</h3>
          <template v-if="selected.paymentSlipData">
            <p>ยอดโอน <strong>{{ money(selected.paymentAmount || 0) }}</strong> / ยอดคำสั่งซื้อ <strong>{{ money(selected.total) }}</strong></p>
            <p v-if="selected.paymentTransferredAt">เวลาโอน {{ date(selected.paymentTransferredAt) }}</p>
            <a-alert v-if="amountMismatch" type="error" show-icon message="ยอดโอนไม่ตรงกับยอดคำสั่งซื้อ" style="margin-bottom: 8px" />
            <a-alert v-if="selected.paymentStatus === 'REJECTED' && selected.paymentRejectReason" type="warning" show-icon :message="`ปฏิเสธแล้ว: ${selected.paymentRejectReason}`" style="margin-bottom: 8px" />
            <a :href="selected.paymentSlipData" target="_blank" rel="noopener"><img :src="selected.paymentSlipData" alt="สลิปการโอนเงิน" /></a>
            <div v-if="canManage && selected.paymentStatus === 'VERIFYING' && selected.status !== 'CANCELLED'" class="order-payment-actions" style="display: flex; gap: 8px; margin-top: 12px">
              <a-popconfirm title="ยืนยันว่าได้รับเงินแล้ว?" ok-text="อนุมัติ" cancel-text="ยกเลิก" @confirm="reviewPayment('APPROVE')"><a-button type="primary" :loading="reviewing"><CheckCircle2 :size="15" /> อนุมัติสลิป</a-button></a-popconfirm>
              <a-button danger :loading="reviewing" @click="rejectOpen = true"><XCircle :size="15" /> ปฏิเสธสลิป</a-button>
            </div>
          </template>
          <p v-else class="table-subtext">ลูกค้ายังไม่ได้ส่งสลิป</p>
        </section>

        <a-descriptions :column="1" bordered size="small"><a-descriptions-item label="ลูกค้า">{{ selected.customerName }}</a-descriptions-item><a-descriptions-item label="โทรศัพท์">{{ selected.customerPhone }}</a-descriptions-item><a-descriptions-item label="ที่อยู่จัดส่ง">{{ selected.shippingAddress }}<br />รหัสไปรษณีย์ {{ selected.postalCode }}</a-descriptions-item><a-descriptions-item v-if="selected.trackingNo" label="เลขพัสดุ">{{ selected.trackingNo }}</a-descriptions-item><a-descriptions-item v-if="selected.cancelledReason" label="เหตุผลที่ยกเลิก">{{ selected.cancelledReason }}</a-descriptions-item></a-descriptions>
        <a-divider /><h3>รายการสินค้า</h3>
        <div v-for="item in selected.items" :key="`${item.variantId ?? item.sku}-${item.color ?? ''}-${item.size ?? ''}`" class="order-line"><span style="display:flex;align-items:center;gap:12px;min-width:0"><StoreThumb :src="item.imageUrl" :alt="item.productName" :size="52" /><span style="display:grid;min-width:0"><strong>{{ item.productName }} × {{ item.quantity }}</strong><small v-if="item.color || item.size">ตัวเลือก: {{ [item.color, item.size].filter(Boolean).join(' / ') }}</small><small>SKU: {{ item.sku }}</small></span></span><strong>{{ money(item.lineTotal) }}</strong></div>
        <div class="order-total"><span>ค่าจัดส่ง</span><span>{{ money(selected.shippingFee) }}</span></div>
        <div class="order-total"><span>ยอดรวม</span><strong>{{ money(selected.total) }}</strong></div>

        <a-form v-if="canManage && nextStatuses.length" layout="vertical" class="order-status-form">
          <a-form-item label="เปลี่ยนสถานะเป็น"><a-select v-model:value="statusForm.status" placeholder="เลือกสถานะถัดไป"><a-select-option v-for="item in nextStatuses" :key="item.value" :value="item.value">{{ item.label }}</a-select-option></a-select></a-form-item>
          <a-alert v-if="needsPayment" type="info" show-icon message="ต้องอนุมัติสลิปก่อน จึงจะเปลี่ยนเป็นสถานะนี้ได้" style="margin-bottom: 12px" />
          <a-form-item v-if="statusForm.status === 'SHIPPED' || selected.status === 'SHIPPED'" label="เลขพัสดุ" :validate-status="needsTracking ? 'error' : undefined" :help="needsTracking ? 'ต้องกรอกเลขพัสดุก่อนเปลี่ยนเป็นจัดส่งแล้ว' : undefined"><a-input v-model:value="statusForm.trackingNo" placeholder="เช่น EM123456789TH" /></a-form-item>
          <a-form-item v-if="statusForm.status === 'CANCELLED'" label="เหตุผลที่ยกเลิก"><a-textarea v-model:value="statusForm.cancelledReason" :rows="2" placeholder="สต็อกที่จองไว้จะถูกคืนอัตโนมัติ" /></a-form-item>
          <a-form-item label="หมายเหตุ"><a-textarea v-model:value="statusForm.remark" :rows="2" /></a-form-item>
        </a-form>
        <p v-else-if="!nextStatuses.length" class="table-subtext">คำสั่งซื้อนี้อยู่ในสถานะสุดท้ายแล้ว</p>
      </template>
      <template #footer>
        <a-button @click="detailOpen = false">ปิด</a-button>
        <a-popconfirm v-if="canManage && nextStatuses.length" :title="statusForm.status === 'CANCELLED' ? 'ยืนยันยกเลิกออเดอร์? สต็อกที่จองไว้จะถูกคืน' : statusForm.status === 'SHIPPED' ? 'ยืนยันจัดส่ง? ระบบจะตัดสต็อกออกจากคลังทันที' : `ยืนยันเปลี่ยนเป็น ${statusLabel(statusForm.status || '')}?`" ok-text="ยืนยัน" cancel-text="ยกเลิก" :disabled="!canSaveStatus" @confirm="saveStatus">
          <a-button type="primary" :loading="saving" :disabled="!canSaveStatus" :danger="statusForm.status === 'CANCELLED'"><PackageCheck :size="15" /> บันทึกสถานะ</a-button>
        </a-popconfirm>
      </template>
    </a-drawer>

    <a-modal v-model:open="rejectOpen" title="ปฏิเสธสลิป" ok-text="ปฏิเสธสลิป" cancel-text="ยกเลิก" :ok-button-props="{ danger: true, loading: reviewing }" @ok="reviewPayment('REJECT')">
      <p>ลูกค้าจะเห็นเหตุผลนี้ และส่งสลิปใหม่ได้</p>
      <a-textarea v-model:value="rejectReason" :rows="3" :maxlength="500" placeholder="เช่น ยอดโอนไม่ตรง หรือสลิปไม่ชัด" />
    </a-modal>
  </div>
</template>

<style scoped>
.order-cell { display: flex; align-items: center; gap: 12px; min-width: 0; }
.order-cell-text { display: grid; min-width: 0; }
.order-thumbs { display: flex; align-items: center; flex: 0 0 auto; }
.order-thumbs :deep(.order-thumb) { border-radius: 10px; border: 2px solid #fff; box-shadow: 0 2px 6px rgba(0, 0, 0, .08); }
.order-thumbs :deep(.order-thumb + .order-thumb) { margin-left: -16px; }
.order-more { margin-left: -12px; z-index: 1; min-width: 26px; height: 26px; padding: 0 5px; border-radius: 999px; background: #1d1b16; color: #fff; font-size: 11px; font-weight: 700; display: grid; place-items: center; border: 2px solid #fff; }
.order-names { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>

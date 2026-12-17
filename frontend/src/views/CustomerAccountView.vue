<script setup lang="ts">
import { money } from '../utils/money'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ChevronRight, ClipboardList, ImagePlus, PackageCheck, ShoppingBag, Upload, UserRound, X } from '@lucide/vue'
import { api, apiMessage } from '../services/api'
import type { ApiEnvelope, CustomerOrderDetail, CustomerOrderSummary } from '../types/api'
import { customerCsrfHeaders } from '../services/session'
import { compressSlip } from '../utils/slip'
import StoreHeader from '../components/StoreHeader.vue'
import PaymentAccountList from '../components/PaymentAccountList.vue'
import AddressManager from '../components/AddressManager.vue'
import StoreThumb from '../components/StoreThumb.vue'
import { useCustomerAuthStore } from '../stores/customerAuth'

const auth = useCustomerAuthStore(); const router = useRouter(); const orders = ref<CustomerOrderSummary[]>([]); const selected = ref<CustomerOrderDetail | null>(null); const error = ref(''); const loading = ref(true)

const statusText: Record<string, string> = { PENDING: 'รอชำระเงิน', CONFIRMED: 'ยืนยันแล้ว', PACKING: 'กำลังจัดเตรียม', SHIPPED: 'จัดส่งแล้ว', DELIVERED: 'ส่งสำเร็จ', CANCELLED: 'ยกเลิก' }
const paymentStatusText: Record<string, string> = { PENDING: 'รอชำระเงิน', VERIFYING: 'รอตรวจสอบการชำระเงิน', PAID: 'ชำระเงินแล้ว', REJECTED: 'หลักฐานไม่ผ่าน กรุณาส่งใหม่' }
const slipPreview = ref(''); const transferAmount = ref(''); const transferredAt = ref(new Date().toISOString().slice(0, 16)); const paymentError = ref(''); const paymentSending = ref(false)
const awaitingPaymentCount = computed(() => orders.value.filter((order) => order.paymentStatus === 'PENDING' || order.paymentStatus === 'REJECTED').length)
const completedOrderCount = computed(() => orders.value.filter((order) => order.status === 'DELIVERED').length)
const formatDate = (value: string) => new Date(value).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })
async function load() { try { const response = await api.get<ApiEnvelope<CustomerOrderSummary[]>>('/customer/orders'); orders.value = response.data.data } catch (e) { error.value = apiMessage(e, 'โหลดประวัติคำสั่งซื้อไม่สำเร็จ') } finally { loading.value = false } }
async function openOrder(orderNo: string) {
  try {
    selected.value = (await api.get<ApiEnvelope<CustomerOrderDetail>>(`/customer/orders/${encodeURIComponent(orderNo)}`)).data.data
    slipPreview.value = selected.value.paymentSlipData || ''
    transferAmount.value = String(selected.value.total || '')
    transferredAt.value = new Date().toISOString().slice(0, 16)
    paymentError.value = ''
  } catch (e) { error.value = apiMessage(e, 'โหลดรายละเอียดคำสั่งซื้อไม่สำเร็จ') }
}
async function selectSlip(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try { slipPreview.value = await compressSlip(file); paymentError.value = '' }
  catch (error) { slipPreview.value = ''; input.value = ''; paymentError.value = error instanceof Error ? error.message : 'อ่านไฟล์รูปไม่ได้' }
}
async function submitSlip() {
  if (!selected.value || !slipPreview.value || !transferAmount.value || paymentSending.value) return
  paymentError.value = ''; paymentSending.value = true
  try {
    await api.post(`/orders/${encodeURIComponent(selected.value.orderNo)}/payment`, { amount: Number(transferAmount.value), transferredAt: new Date(transferredAt.value).toISOString(), slipData: slipPreview.value }, { headers: customerCsrfHeaders() })
    selected.value.paymentStatus = 'VERIFYING'
    selected.value.paymentAmount = transferAmount.value
    selected.value.paymentTransferredAt = new Date(transferredAt.value).toISOString()
    selected.value.paymentSlipData = slipPreview.value
    const summary = orders.value.find((item) => item.orderNo === selected.value?.orderNo)
    if (summary) summary.paymentStatus = 'VERIFYING'
  } catch (e) { paymentError.value = apiMessage(e, 'ไม่สามารถส่งสลิปได้ กรุณาลองใหม่') } finally { paymentSending.value = false }
}
async function logout() { await auth.logout(); await router.replace('/') }
onMounted(() => { void load() })
</script>
<template>
  <main class="customer-account-page">
    <StoreHeader />
    <section class="customer-account-wrap">
      <section class="customer-account-hero"><div class="customer-avatar"><UserRound :size="25" /></div><div class="customer-hero-copy"><p class="customer-eyebrow">บัญชีของฉัน</p><h1>สวัสดี{{ auth.customer?.displayName ? ` ${auth.customer.displayName}` : '' }}</h1><p>เบอร์โทรศัพท์ {{ auth.customer?.phoneMasked }}</p></div><RouterLink to="/" class="customer-shop-button"><ShoppingBag :size="16" /> เลือกซื้อสินค้า</RouterLink></section>
      <div class="customer-account-stats"><div><span class="customer-stat-icon"><ClipboardList :size="17" /></span><small>คำสั่งซื้อทั้งหมด</small><strong>{{ orders.length }}</strong></div><div><span class="customer-stat-icon stat-waiting"><Upload :size="17" /></span><small>รอชำระเงิน</small><strong>{{ awaitingPaymentCount }}</strong></div><div><span class="customer-stat-icon stat-done"><PackageCheck :size="17" /></span><small>จัดส่งสำเร็จ</small><strong>{{ completedOrderCount }}</strong></div></div>
      <AddressManager id="addresses" class="customer-address-section" /><section class="customer-orders-card"><div class="customer-section-title"><div><p class="customer-eyebrow">ORDER HISTORY</p><h2>ประวัติการสั่งซื้อ</h2><p class="customer-section-description">ติดตามคำสั่งซื้อและจัดการการชำระเงินของคุณ</p></div><RouterLink to="/" class="customer-section-link">เลือกซื้อสินค้า <ChevronRight :size="14" /></RouterLink></div><p v-if="error" class="address-error">{{ error }}</p><div v-if="loading" class="customer-loading">กำลังโหลดข้อมูล...</div><div v-else-if="!orders.length" class="orders-empty">
          <div class="orders-empty-art" aria-hidden="true"><span class="orders-empty-ring"></span><span class="orders-empty-icon"><ClipboardList :size="40" /></span><span class="orders-empty-badge"><ShoppingBag :size="16" /></span></div>
          <h3>ยังไม่มีคำสั่งซื้อ</h3>
          <p>เมื่อคุณสั่งซื้อ คุณจะติดตามสถานะ แนบสลิป และดูเลขพัสดุได้ที่นี่</p>
          <RouterLink to="/#shop" class="customer-shop-button">เริ่มเลือกซื้อสินค้า <ChevronRight :size="16" /></RouterLink>
          <ol class="orders-empty-steps">
            <li><span>1</span><div><strong>เลือกสินค้า</strong><small>เพิ่มลงถุงแล้วกรอกที่อยู่</small></div></li>
            <li><span>2</span><div><strong>โอนและแนบสลิป</strong><small>ยอดต้องตรงกับคำสั่งซื้อ</small></div></li>
            <li><span>3</span><div><strong>รอรับสินค้า</strong><small>ส่ง EMS พร้อมเลขพัสดุ</small></div></li>
          </ol>
        </div><div v-else class="customer-order-list"><button v-for="order in orders" :key="order.orderNo" class="customer-order-row" @click="openOrder(order.orderNo)"><span v-if="order.previewItems?.length" class="customer-order-thumbs" aria-hidden="true"><StoreThumb v-for="(preview, index) in order.previewItems" :key="index" class="customer-order-thumb" :src="preview.imageUrl" :alt="preview.productName" :size="48" /><span v-if="(order.lineCount ?? 0) > order.previewItems.length" class="customer-order-more">+{{ (order.lineCount ?? 0) - order.previewItems.length }}</span></span><span v-else class="customer-order-mark"><PackageCheck :size="19" /></span><span class="customer-order-main"><strong>{{ order.orderNo }}</strong><small>{{ formatDate(order.createdAt) }}<template v-if="order.itemCount"> · {{ order.itemCount }} ชิ้น</template></small><small v-if="order.previewItems?.length" class="customer-order-names">{{ order.previewItems.map((item) => item.productName).join(', ') }}</small></span><span class="customer-order-meta"><b>{{ money(order.total) }}</b><small :class="`customer-payment-status payment-${order.paymentStatus || 'PENDING'}`">{{ paymentStatusText[order.paymentStatus] || 'รอชำระเงิน' }}</small></span><ChevronRight class="customer-order-arrow" :size="18" /></button></div></section>
    </section>
    <div v-if="selected" class="customer-detail-overlay" @click.self="selected = null"><section class="customer-order-modal"><header class="customer-modal-header"><div><p class="customer-eyebrow">ORDER DETAIL</p><h2>{{ selected.orderNo }}</h2><small>{{ formatDate(selected.createdAt) }}</small></div><button class="customer-close-button" aria-label="ปิด" @click="selected = null"><X :size="19" /></button></header><div class="customer-order-status-line"><span>สถานะคำสั่งซื้อ</span><strong>{{ statusText[selected.status] || selected.status }}</strong></div><section class="customer-payment-card"><div class="customer-payment-heading"><h3>การชำระเงิน</h3><span :class="`customer-payment-badge payment-${selected.paymentStatus || 'PENDING'}`">{{ paymentStatusText[selected.paymentStatus] || 'รอชำระเงิน' }}</span></div><p v-if="selected.paymentStatus === 'PENDING' || selected.paymentStatus === 'REJECTED'" class="customer-payment-hint">โอนเงินเข้าบัญชีร้าน แล้วแนบสลิปเพื่อให้ทีมงานตรวจสอบ</p><PaymentAccountList v-if="selected.paymentStatus === 'PENDING' || selected.paymentStatus === 'REJECTED'" style="margin:8px 0 12px" /><div v-if="selected.paymentStatus === 'REJECTED'" class="customer-payment-rejected" role="alert" style="margin:8px 0;padding:10px 12px;border-radius:8px;background:#fff1f0;border:1px solid #ffa39e;color:#a8071a"><strong>สลิปไม่ผ่านการตรวจสอบ</strong><p style="margin:4px 0 0">{{ selected.paymentRejectReason || 'กรุณาตรวจสอบยอดโอนและส่งสลิปใหม่อีกครั้ง' }}</p></div><p v-if="paymentError" class="address-error">{{ paymentError }}</p><div v-if="selected.paymentStatus === 'PENDING' || selected.paymentStatus === 'REJECTED'" class="customer-slip-form"><label class="customer-slip-drop"><input type="file" accept="image/*" @change="selectSlip" /><img v-if="slipPreview" :src="slipPreview" alt="ตัวอย่างสลิป" /><span v-else><ImagePlus :size="22" />เลือกสลิปการโอนเงิน</span></label><label>ยอดที่โอน (บาท)<input v-model="transferAmount" type="number" min="1" /></label><label>วันที่โอน<input v-model="transferredAt" type="datetime-local" /></label><button type="button" class="customer-payment-submit" :disabled="!slipPreview || !transferAmount || paymentSending" @click="submitSlip"><Upload :size="16" />{{ paymentSending ? 'กำลังส่งสลิป...' : 'ส่งสลิปเพื่อตรวจสอบ' }}</button></div><div v-else-if="selected.paymentSlipData" class="customer-slip-result"><p>{{ selected.paymentStatus === 'VERIFYING' ? 'ส่งสลิปแล้ว รอทีมงานตรวจสอบการชำระเงิน' : 'หลักฐานการชำระเงิน' }}</p><img :src="selected.paymentSlipData" alt="สลิปการโอนเงิน" /></div></section><section class="customer-items-card"><div class="customer-modal-section-title"><h3>รายการสินค้า</h3><span>{{ selected.items.length }} รายการ</span></div><div v-for="(item, index) in selected.items" :key="`${item.sku}-${index}`" class="customer-detail-item"><span style="display:flex;align-items:center;gap:12px;min-width:0"><StoreThumb :src="item.imageUrl" :alt="item.productName" :size="56" /><span style="display:grid;min-width:0"><strong>{{ item.productName }}</strong><small>{{ item.sku }}{{ item.color ? ` · ${item.color}` : '' }}{{ item.size ? ` · ${item.size}` : '' }} × {{ item.quantity }}</small></span></span><b>{{ money(item.lineTotal) }}</b></div><div class="customer-total-row"><span>ยอดรวม</span><strong>{{ money(selected.total) }}</strong></div></section></section></div>
  </main>
</template>

<style scoped>
.customer-order-thumbs { display: flex; align-items: center; flex: 0 0 auto; }
.customer-order-thumbs :deep(.customer-order-thumb) { border-radius: 12px; border: 2px solid #fff; box-shadow: 0 2px 8px rgba(0, 0, 0, .08); }
.customer-order-thumbs :deep(.customer-order-thumb + .customer-order-thumb) { margin-left: -18px; }
.customer-order-more { margin-left: -14px; z-index: 1; min-width: 30px; height: 30px; padding: 0 6px; border-radius: 999px; background: #1d1b16; color: #fff; font-size: 12px; font-weight: 700; display: grid; place-items: center; border: 2px solid #fff; }
.customer-order-names { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #6f6a5f; }
.customer-order-main { min-width: 0; }
.orders-empty { display: grid; justify-items: center; text-align: center; padding: 40px 20px 28px; border-radius: 22px; background: linear-gradient(180deg, #fff6d0 0%, #fffaf0 100%); border: 1px solid var(--store-line, #f1e3b3); }
.orders-empty-art { position: relative; width: 116px; height: 116px; display: grid; place-items: center; margin-bottom: 16px; }
.orders-empty-ring { position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle, #ffe28a 0%, #ffe28a 55%, transparent 56%); animation: orders-empty-pulse 2.8s ease-in-out infinite; }
.orders-empty-icon { position: relative; display: grid; place-items: center; width: 80px; height: 80px; border-radius: 24px; background: var(--store-ink, #332600); color: var(--store-accent, #f5b400); box-shadow: 0 12px 26px rgba(51, 38, 0, .22); transform: rotate(-6deg); }
.orders-empty-badge { position: absolute; right: 4px; bottom: 10px; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; background: #fff; color: var(--store-accent, #f5b400); box-shadow: 0 4px 12px rgba(0, 0, 0, .08); }
.orders-empty h3 { margin: 0; font-size: 22px; font-weight: 800; color: var(--store-ink, #332600); }
.orders-empty > p { margin: 8px 0 22px; max-width: 340px; font-size: 14px; color: var(--store-muted, #8a7642); }
.orders-empty-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; width: 100%; max-width: 560px; margin: 28px 0 0; padding: 0; list-style: none; text-align: left; }
.orders-empty-steps li { display: flex; gap: 10px; align-items: flex-start; padding: 12px; border-radius: 14px; background: #fff; border: 1px solid #f6eccc; }
.orders-empty-steps li > span { flex: 0 0 auto; display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--store-accent, #f5b400); color: var(--store-ink, #332600); font-size: 13px; font-weight: 800; }
.orders-empty-steps strong { display: block; font-size: 13px; color: var(--store-ink, #332600); }
.orders-empty-steps small { display: block; margin-top: 2px; font-size: 12px; color: var(--store-muted, #8a7642); }
@keyframes orders-empty-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.06); } }
@media (max-width: 620px) { .orders-empty-steps { grid-template-columns: 1fr; } }
@media (prefers-reduced-motion: reduce) { .orders-empty-ring { animation: none; } }
.customer-address-section { margin-bottom: 20px; }
</style>

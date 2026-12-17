<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowLeft, Check, Clipboard, ImagePlus, MapPin, Package, Truck, Upload } from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../services/api'
import { customerCsrfHeaders } from '../services/session'
import { compressSlip } from '../utils/slip'
import StoreThumb from '../components/StoreThumb.vue'

interface OrderItem { name: string; sku?: string; quantity: number; price: number; color?: string; size?: string; imageUrl?: string | null; tone?: string }
interface OrderSnapshot { orderNo: string; customer: { name: string; phone: string; address: string; postalCode: string }; items: OrderItem[]; subtotal: number; shipping: number; total: number }

const route = useRoute(); const router = useRouter()
const order = ref<OrderSnapshot | null>(null); const slipPreview = ref(''); const paymentSent = ref(false); const paymentError = ref(''); const copied = ref(false)
const transferAmount = ref(''); const transferredAt = ref(new Date().toISOString().slice(0, 16))
const money = (value: number) => `฿${value.toLocaleString('th-TH')}`
const orderNo = computed(() => String(route.params.orderNo ?? ''))

onMounted(() => {
  const raw = sessionStorage.getItem(`jeffb-order:${orderNo.value}`)
  if (!raw) return
  try { order.value = JSON.parse(raw) as OrderSnapshot; transferAmount.value = String(order.value.total) } catch { order.value = null }
})

function copyAccount() { void navigator.clipboard?.writeText('2337167882'); copied.value = true; window.setTimeout(() => { copied.value = false }, 1800) }
async function selectSlip(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try { slipPreview.value = await compressSlip(file); paymentError.value = '' }
  catch (error) { slipPreview.value = ''; input.value = ''; paymentError.value = error instanceof Error ? error.message : 'อ่านไฟล์รูปไม่ได้' }
}
async function submitSlip() {
  if (!order.value || !slipPreview.value || !transferAmount.value) return
  paymentError.value = ''
  try {
    await api.post(`/orders/${encodeURIComponent(orderNo.value)}/payment`, { amount: Number(transferAmount.value), transferredAt: new Date(transferredAt.value).toISOString(), slipData: slipPreview.value }, { headers: customerCsrfHeaders() })
    sessionStorage.removeItem(`jeffb-payment:${orderNo.value}`)
    sessionStorage.setItem(`jeffb-payment:${orderNo.value}`, JSON.stringify({ amount: transferAmount.value, transferredAt: transferredAt.value, status: 'VERIFYING' }))
    paymentSent.value = true
    window.setTimeout(() => { void router.push('/') }, 1200)
  } catch (error) {
    paymentSent.value = false
    paymentError.value = error instanceof Error ? error.message : 'ไม่สามารถส่งสลิปได้ กรุณาลองใหม่'
  }
}
</script>

<template>
  <main class="storefront order-confirmation-page">
    <header class="store-header confirmation-header"><RouterLink to="/" class="store-back-link"><ArrowLeft :size="15" /> กลับไปหน้าร้าน</RouterLink><strong>คำสั่งซื้อ {{ orderNo }}</strong></header>
    <div v-if="!order" class="store-loading"><h2>ไม่พบข้อมูลคำสั่งซื้อ</h2><RouterLink to="/" class="store-primary-button">กลับไปหน้าร้าน</RouterLink></div>
    <template v-else>
      <section class="confirmation-success"><div class="confirmation-check"><Check :size="34" /></div><p class="store-kicker">order confirmed</p><h1>สั่งซื้อเรียบร้อยแล้วค่ะ</h1><p>เลขที่คำสั่งซื้อ <strong>{{ order.orderNo }}</strong></p><small>โปรดชำระเงินและส่งสลิปเพื่อให้ร้านค้าตรวจสอบ</small></section>
      <div class="confirmation-steps"><div class="active"><span>1</span><strong>รอชำระเงิน</strong></div><i></i><div><span>2</span><strong>กำลังตรวจสอบการชำระเงิน</strong></div><i></i><div><span>3</span><strong>กำลังจัดเตรียมสินค้า</strong></div><i></i><div><span>4</span><strong>จัดส่งสินค้าแล้ว</strong></div></div>
      <div class="confirmation-grid">
        <section class="confirmation-card"><h2><MapPin :size="17" /> ที่อยู่สำหรับจัดส่ง</h2><p><strong>{{ order.customer.name }}</strong> | {{ order.customer.phone }}</p><p>{{ order.customer.address }} {{ order.customer.postalCode }}</p></section>
        <section class="confirmation-card"><h2><Package :size="17" /> รายการสินค้า</h2><div v-for="item in order.items" :key="`${item.sku}-${item.color}-${item.size}`" class="confirmation-item"><span style="display:flex;align-items:center;gap:12px;min-width:0"><StoreThumb :src="item.imageUrl" :alt="item.name" :tone="item.tone" :size="56" /><span style="display:grid;min-width:0"><strong>{{ item.name }} ×{{ item.quantity }}</strong><small v-if="item.color || item.size">{{ [item.color, item.size].filter(Boolean).join(' / ') }}</small></span></span><b>{{ money(item.price * item.quantity) }}</b></div><div class="confirmation-total"><span>ยอดสินค้า</span><b>{{ money(order.subtotal) }}</b></div><div class="confirmation-total"><span>ค่าส่ง EMS</span><b>{{ money(order.shipping) }}</b></div><div class="confirmation-total grand"><span>ยอดชำระ</span><b>{{ money(order.total) }}</b></div></section>
        <section class="confirmation-card payment-card"><h2>💵 โอนเงินเข้าบัญชี</h2><div class="bank-account"><strong>ธนาคารไทยธนชาต · จิรวรรณ สุทธิพิจ</strong><b>2337167882</b><button type="button" @click="copyAccount"><Clipboard :size="14" /> {{ copied ? 'คัดลอกแล้ว' : 'คัดลอก' }}</button></div><p class="hint">โอนภายใน 1–3 วัน หากโอนแล้วกรุณาส่งสลิปเพื่อยืนยันการชำระเงิน</p></section>
        <section class="confirmation-card payment-card"><h2><Upload :size="17" /> แนบสลิปโอนเงิน</h2><p v-if="paymentError" class="payment-error">{{ paymentError }}</p><label class="slip-drop"><input type="file" accept="image/*" @change="selectSlip" /><img v-if="slipPreview" :src="slipPreview" alt="ตัวอย่างสลิป" /><span v-else><ImagePlus :size="24" />แตะเพื่อเลือกรูปสลิป</span></label><label class="slip-more"><input type="file" accept="image/*" @change="selectSlip" />＋ เพิ่มสลิป (โอนได้หลายครั้ง)</label><label>ยอดที่โอน (บาท)<input v-model="transferAmount" type="number" min="1" /></label><label>วันที่โอน<input v-model="transferredAt" type="datetime-local" /></label><button class="confirmation-submit" :disabled="!slipPreview || !transferAmount || paymentSent" @click="submitSlip">{{ paymentSent ? 'ส่งสลิปแล้ว รอตรวจสอบ' : 'ส่งสลิป' }}</button></section>
      </div>
      <div class="confirmation-footer"><Truck :size="16" /> จัดส่ง EMS ทั่วประเทศ · ค่าส่ง 40 บาทต่อออเดอร์ <RouterLink to="/">กลับไปเลือกซื้อสินค้า</RouterLink></div>
    </template>
  </main>
</template>

<script setup lang="ts">
import { lineTotal as lineTotalOf, money } from '../utils/money'
import { formatPhone, localPhone } from '../utils/phone'
import { computed, onMounted, ref } from 'vue'
import { Check, Copy, Home, ImagePlus, MapPin, Package, Phone, Truck, Upload, UserRound } from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../services/api'
import type { ApiEnvelope } from '../types/api'
import { customerCsrfHeaders } from '../services/session'
import { compressSlip } from '../utils/slip'
import StoreThumb from '../components/StoreThumb.vue'
import PaymentAccountList from '../components/PaymentAccountList.vue'
import StoreHeader from '../components/StoreHeader.vue'
import BackButton from '../components/BackButton.vue'

interface OrderItem { name: string; sku?: string; quantity: number; price: number; color?: string; size?: string; imageUrl?: string | null; tone?: string }
interface OrderSnapshot { orderNo: string; customer: { name: string; phone: string; address: string; postalCode: string }; items: OrderItem[]; subtotal: number; shipping: number; total: number }

const route = useRoute(); const router = useRouter()
const order = ref<OrderSnapshot | null>(null); const slipPreview = ref(''); const paymentSent = ref(false); const paymentError = ref('')
const transferAmount = ref(''); const transferredAt = ref(new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16))
const lineTotal = (item: OrderItem) => lineTotalOf(item.price, item.quantity)
const qtyText = (value: number) => Number(value).toLocaleString('th-TH')
const orderNo = computed(() => String(route.params.orderNo ?? ''))

// Full delivery address comes from the server (Thai subdistrict/district/province names),
// so it shows completely even after a refresh or when opened from another tab.
interface ServerOrder { customerName: string; customerPhone: string; shippingAddress: string; postalCode: string; provinceName?: string | null; districtName?: string | null; subdistrictName?: string | null; subtotal: string; shippingFee: string; total: string; items: Array<{ sku: string; productName: string; color: string | null; size: string | null; quantity: string; unitPrice: string; imageUrl?: string | null }> }
const shipping = ref<{ name: string; phone: string; street: string; subdistrict: string; district: string; province: string; postalCode: string } | null>(null)
const isBangkok = computed(() => /กรุงเทพ/.test(shipping.value?.province ?? ''))
// Phones may be stored as 66xxxxxxxxx; show the Thai local form.
const localPhoneText = computed(() => localPhone(shipping.value?.phone))
const phoneText = computed(() => formatPhone(shipping.value?.phone))
const fullAddress = computed(() => {
  const s = shipping.value
  if (!s) return ''
  const area = [s.subdistrict && `${isBangkok.value ? 'แขวง' : 'ตำบล'}${s.subdistrict}`, s.district && `${isBangkok.value ? 'เขต' : 'อำเภอ'}${s.district}`, s.province && (isBangkok.value ? s.province : `จังหวัด${s.province}`)].filter(Boolean).join(' ')
  return `${s.street} ${area} ${s.postalCode}`.replace(/\s+/g, ' ').trim()
})
const totalQty = computed(() => (order.value?.items ?? []).reduce((sum, item) => sum + Number(item.quantity), 0))
// Variant SKUs look like "<product sku>-<color>-<size>"; the product page is keyed by the product SKU.
const productSlug = (item: OrderItem) => (item.sku ? item.sku.split('-').slice(0, 3).join('-') : '')
const orderNoCopied = ref(false)
async function copyOrderNo() {
  try { await navigator.clipboard.writeText(orderNo.value); orderNoCopied.value = true; window.setTimeout(() => { orderNoCopied.value = false }, 1500) } catch { /* ignore */ }
}
const addressCopied = ref(false)
async function copyAddress() {
  if (!shipping.value) return
  try { await navigator.clipboard.writeText(`${shipping.value.name} ${phoneText.value}\n${fullAddress.value}`); addressCopied.value = true; window.setTimeout(() => { addressCopied.value = false }, 1600) } catch { /* ignore */ }
}

// Everything shown comes from the server, which only returns orders owned by the
// logged-in customer. The tab snapshot is only used to keep the item colour tiles.
const accessDenied = ref(false)
const loadingOrder = ref(true)
onMounted(async () => {
  let snapshot: OrderSnapshot | null = null
  try { const raw = sessionStorage.getItem(`jeffb-order:${orderNo.value}`); snapshot = raw ? JSON.parse(raw) as OrderSnapshot : null } catch { snapshot = null }
  try {
    const data = (await api.get<ApiEnvelope<ServerOrder>>(`/customer/orders/${encodeURIComponent(orderNo.value)}`)).data.data
    shipping.value = { name: data.customerName, phone: data.customerPhone, street: data.shippingAddress, subdistrict: data.subdistrictName ?? '', district: data.districtName ?? '', province: data.provinceName ?? '', postalCode: data.postalCode }
    order.value = { orderNo: orderNo.value, customer: { name: data.customerName, phone: data.customerPhone, address: data.shippingAddress, postalCode: data.postalCode }, items: data.items.map((item, index) => ({ name: item.productName, sku: item.sku, quantity: Number(item.quantity), price: Number(item.unitPrice), color: item.color ?? undefined, size: item.size ?? undefined, imageUrl: item.imageUrl ?? snapshot?.items?.[index]?.imageUrl ?? null, tone: snapshot?.items?.[index]?.tone })), subtotal: Number(data.subtotal), shipping: Number(data.shippingFee), total: Number(data.total) }
    transferAmount.value = String(order.value.total)
  } catch {
    // 401 / 404: not this customer's order. Never fall back to cached data.
    order.value = null; shipping.value = null; accessDenied.value = true
    sessionStorage.removeItem(`jeffb-order:${orderNo.value}`)
  } finally { loadingOrder.value = false }
})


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
    <StoreHeader :show-search="false" />
    <div class="oc-bar">
      <BackButton fallback="/customer/account" />
      <div v-if="!accessDenied" class="oc-bar-title"><small>คำสั่งซื้อ</small><strong>{{ orderNo }}</strong><button type="button" class="oc-bar-copy" :aria-label="`คัดลอกเลขคำสั่งซื้อ ${orderNo}`" @click="copyOrderNo"><Check v-if="orderNoCopied" :size="14" /><Copy v-else :size="14" /></button></div>
      <RouterLink to="/customer/account" class="oc-bar-link">คำสั่งซื้อของฉัน</RouterLink>
    </div>
    <div v-if="loadingOrder" class="oc-state">กำลังโหลดคำสั่งซื้อ…</div>
    <section v-else-if="accessDenied" class="nf" role="alert">
      <div class="nf-art" aria-hidden="true"><span class="nf-ring"></span><span class="nf-icon"><Package :size="40" /></span><span class="nf-badge">?</span></div>
      <h2>ไม่พบคำสั่งซื้อนี้</h2>
      <p>คำสั่งซื้อนี้ไม่ได้อยู่ในบัญชีของคุณ หรือลิงก์ไม่ถูกต้อง</p>
      <div class="nf-code"><small>เลขที่คำสั่งซื้อ</small><strong>{{ orderNo }}</strong></div>
      <ul class="nf-tips">
        <li>ตรวจสอบว่าเข้าสู่ระบบด้วยบัญชีที่ใช้สั่งซื้อ</li>
        <li>ตรวจเลขคำสั่งซื้อในลิงก์อีกครั้ง</li>
      </ul>
      <div class="nf-actions">
        <RouterLink to="/customer/account" class="store-primary-button">ดูคำสั่งซื้อของฉัน</RouterLink>
        <RouterLink to="/" class="nf-secondary">กลับไปหน้าร้าน</RouterLink>
      </div>
    </section>
    
    <template v-if="!loadingOrder && !accessDenied && order">
      <section class="confirmation-success"><div class="confirmation-check"><Check :size="34" /></div><p class="store-kicker">order confirmed</p><h1>สั่งซื้อเรียบร้อยแล้วค่ะ</h1><p>เลขที่คำสั่งซื้อ <strong>{{ order.orderNo }}</strong></p><small>โปรดชำระเงินและส่งสลิปเพื่อให้ร้านค้าตรวจสอบ</small></section>
      <div class="confirmation-steps"><div class="active"><span>1</span><strong>รอชำระเงิน</strong></div><i></i><div><span>2</span><strong>กำลังตรวจสอบการชำระเงิน</strong></div><i></i><div><span>3</span><strong>กำลังจัดเตรียมสินค้า</strong></div><i></i><div><span>4</span><strong>จัดส่งสินค้าแล้ว</strong></div></div>
      <div class="confirmation-grid">
        <section class="confirmation-card ship-card">
          <div class="ship-head"><h2><MapPin :size="17" /> ที่อยู่สำหรับจัดส่ง</h2><button v-if="shipping" type="button" class="ship-copy" @click="copyAddress"><Check v-if="addressCopied" :size="14" /><Copy v-else :size="14" /> {{ addressCopied ? 'คัดลอกแล้ว' : 'คัดลอก' }}</button></div>
          <template v-if="shipping">
            <dl class="ship-dl">
              <div><dt><UserRound :size="14" /> ผู้รับ</dt><dd><strong>{{ shipping.name }}</strong></dd></div>
              <div><dt><Phone :size="14" /> เบอร์โทร</dt><dd><a :href="`tel:${localPhoneText}`">{{ phoneText }}</a></dd></div>
              <div><dt><Home :size="14" /> ที่อยู่</dt><dd>{{ shipping.street }}</dd></div>
              <div v-if="shipping.subdistrict"><dt>{{ isBangkok ? 'แขวง' : 'ตำบล' }}</dt><dd>{{ shipping.subdistrict }}</dd></div>
              <div v-if="shipping.district"><dt>{{ isBangkok ? 'เขต' : 'อำเภอ' }}</dt><dd>{{ shipping.district }}</dd></div>
              <div v-if="shipping.province"><dt>จังหวัด</dt><dd>{{ shipping.province }}</dd></div>
              <div><dt>รหัสไปรษณีย์</dt><dd class="ship-postal">{{ shipping.postalCode }}</dd></div>
            </dl>
            <p class="ship-full">{{ fullAddress }}</p>
          </template>
        </section>
        <section class="confirmation-card oi-card">
          <div class="oi-head"><h2><Package :size="17" /> รายการสินค้า</h2><span class="oi-count">{{ qtyText(order.items.length) }} รายการ · รวม {{ qtyText(totalQty) }} ชิ้น</span></div>
          <ul class="oi-list">
            <li v-for="item in order.items" :key="`${item.sku}-${item.color}-${item.size}`" class="oi-row">
              <RouterLink v-if="productSlug(item)" :to="{ name: 'store-product', params: { slug: productSlug(item) } }" class="oi-thumb" :aria-label="item.name"><StoreThumb :src="item.imageUrl" :alt="item.name" :tone="item.tone" :size="72" /><span class="oi-qty-badge" :aria-label="`จำนวน ${item.quantity} ชิ้น`">{{ item.quantity > 99 ? '99+' : item.quantity }}</span></RouterLink>
              <span v-else class="oi-thumb"><StoreThumb :src="item.imageUrl" :alt="item.name" :tone="item.tone" :size="72" /><span class="oi-qty-badge" :aria-label="`จำนวน ${item.quantity} ชิ้น`">{{ item.quantity > 99 ? '99+' : item.quantity }}</span></span>
              <div class="oi-info">
                <strong class="oi-name">{{ item.name }}</strong>
                <div v-if="item.color || item.size" class="oi-opts">
                  <span v-if="item.color" class="oi-chip">สี: {{ item.color }}</span>
                  <span v-if="item.size" class="oi-chip">Size: {{ item.size }}</span>
                </div>
                <small class="oi-unit">{{ money(item.price) }} × {{ qtyText(item.quantity) }} ชิ้น</small>
              </div>
              <b class="oi-line">{{ money(lineTotal(item)) }}</b>
            </li>
          </ul>
          <dl class="oi-sum">
            <div><dt>ค่าสินค้า ({{ qtyText(totalQty) }} ชิ้น)</dt><dd>{{ money(order.subtotal) }}</dd></div>
            <div><dt><Truck :size="14" /> ค่าจัดส่ง (EMS)</dt><dd>{{ money(order.shipping) }}</dd></div>
            <div class="oi-grand"><dt>ยอดที่ต้องชำระ</dt><dd>{{ money(order.total) }}</dd></div>
          </dl>
        </section>
        <section class="confirmation-card payment-card"><h2>💵 โอนเงินเข้าบัญชี</h2><PaymentAccountList /><p class="hint">โอนภายใน 1–3 วัน หากโอนแล้วกรุณาส่งสลิปเพื่อยืนยันการชำระเงิน</p></section>
        <section class="confirmation-card payment-card"><h2><Upload :size="17" /> แนบสลิปโอนเงิน</h2><p v-if="paymentError" class="payment-error">{{ paymentError }}</p><label class="slip-drop"><input type="file" accept="image/*" @change="selectSlip" /><img v-if="slipPreview" :src="slipPreview" alt="ตัวอย่างสลิป" /><span v-else><ImagePlus :size="24" />แตะเพื่อเลือกรูปสลิป</span></label><label class="slip-more"><input type="file" accept="image/*" @change="selectSlip" />＋ เปลี่ยนรูปสลิป</label><label>ยอดที่โอน (บาท)<input v-model="transferAmount" type="number" inputmode="decimal" min="0.01" step="0.01" /><small class="pay-hint">ต้องตรงกับยอดที่ต้องชำระ {{ money(order.total) }}</small></label><label>วันที่โอน<input v-model="transferredAt" type="datetime-local" /></label><button class="confirmation-submit" :disabled="!slipPreview || !transferAmount || paymentSent" @click="submitSlip">{{ paymentSent ? 'ส่งสลิปแล้ว รอตรวจสอบ' : 'ส่งสลิป' }}</button></section>
      </div>
      <div class="confirmation-footer"><Truck :size="16" /> จัดส่ง EMS ทั่วประเทศ · ค่าจัดส่ง {{ money(order.shipping) }} ต่อคำสั่งซื้อ <RouterLink to="/">กลับไปเลือกซื้อสินค้า</RouterLink></div>
    </template>
  </main>
</template>

<style scoped>
.ship-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.ship-head h2 { margin: 0; }
.ship-copy { display: inline-flex; align-items: center; gap: 5px; padding: 5px 12px; border: 1px solid #efe6cc; border-radius: 999px; background: #fff; color: #332600; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; }
.ship-copy:hover { background: #fff8dc; border-color: #f5c842; }
.ship-dl { display: grid; gap: 0; margin: 12px 0 0; border: 1px solid #f1e8cd; border-radius: 12px; overflow: hidden; }
.ship-dl div { display: grid; grid-template-columns: 120px 1fr; gap: 12px; padding: 10px 14px; font-size: 14px; }
.ship-dl div + div { border-top: 1px solid #f6efdb; }
.ship-dl dt { display: inline-flex; align-items: center; gap: 6px; color: #8a7642; }
.ship-dl dt :deep(svg) { color: #b17d00; }
.ship-dl dd { margin: 0; color: #332600; word-break: break-word; }
.ship-dl dd a { color: inherit; }
.ship-postal { font-weight: 800; letter-spacing: .08em; }
.ship-full { margin: 10px 0 0; padding: 10px 14px; border-radius: 12px; background: #fffbeb; color: #4b4128; font-size: 13px; line-height: 1.6; }
@media (max-width: 480px) { .ship-dl div { grid-template-columns: 96px 1fr; gap: 8px; padding: 9px 12px; } }
.oi-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: 6px; }
.oi-head h2 { margin: 0; }
.oi-count { font-size: 13px; color: #8a7642; }
.oi-list { margin: 0; padding: 0; list-style: none; }
.oi-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 14px; padding: 14px 0; }
.oi-row + .oi-row { border-top: 1px dashed #efe6cc; }
.oi-thumb { position: relative; display: block; border-radius: 14px; text-decoration: none; }
.oi-thumb :deep(.store-thumb) { border-radius: 14px; }
.oi-qty-badge { position: absolute; top: -6px; right: -6px; min-width: 22px; height: 22px; padding: 0 6px; border: 2px solid #fff; border-radius: 999px; background: #332600; color: #f5b400; font-size: 11px; font-weight: 800; display: grid; place-items: center; }
.oi-info { display: grid; gap: 5px; min-width: 0; }
.oi-name { font-size: 15px; line-height: 1.4; color: #332600; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.oi-opts { display: flex; flex-wrap: wrap; gap: 6px; }
.oi-chip { padding: 2px 9px; border-radius: 999px; background: #fff8dc; border: 1px solid #f6e7b0; color: #7a5600; font-size: 12px; font-weight: 600; }
.oi-unit { font-size: 12px; color: #8a7642; }
.oi-line { font-size: 15px; font-weight: 800; color: #332600; white-space: nowrap; }
.oi-sum { margin: 8px 0 0; padding: 14px 16px; border-radius: 14px; background: #fffbeb; display: grid; gap: 8px; }
.oi-sum div { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; }
.oi-sum dt { display: inline-flex; align-items: center; gap: 6px; color: #6b5a2a; } .oi-sum dt :deep(svg) { color: #b17d00; }
.oi-sum dd { margin: 0; font-weight: 700; color: #332600; }
.oi-grand { margin-top: 4px; padding-top: 10px; border-top: 1px solid #f1e3b3; }
.oi-grand dt { font-weight: 800; color: #332600; } .oi-grand dd { font-size: 20px; font-weight: 900; }
@media (max-width: 480px) {
  .oi-row { grid-template-columns: auto minmax(0, 1fr); gap: 12px; }
  .oi-line { grid-column: 2; justify-self: start; font-size: 14px; }
  .oi-thumb :deep(.store-thumb) { width: 60px !important; height: 60px !important; }
}
.oc-state { max-width: 520px; margin: 80px auto; padding: 0 20px; text-align: center; color: #8a7642; }
.oc-denied h2 { margin: 0 0 6px; color: #332600; } .oc-denied p { margin: 0 0 18px; }
.nf { max-width: 520px; margin: 56px auto; padding: 44px 24px 36px; display: grid; justify-items: center; text-align: center; border-radius: 28px; background: linear-gradient(180deg, #fff6d0 0%, #fffaf0 100%); border: 1px solid #f1e3b3; }
.nf-art { position: relative; width: 120px; height: 120px; display: grid; place-items: center; margin-bottom: 14px; }
.nf-ring { position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle, #ffe28a 0%, #ffe28a 55%, transparent 56%); animation: nf-pulse 2.8s ease-in-out infinite; }
.nf-icon { position: relative; display: grid; place-items: center; width: 84px; height: 84px; border-radius: 26px; background: #332600; color: #f5b400; box-shadow: 0 12px 26px rgba(51, 38, 0, .22); transform: rotate(-6deg); }
.nf-badge { position: absolute; right: 6px; bottom: 10px; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: #fff; color: #b91c1c; font-weight: 900; font-size: 18px; box-shadow: 0 4px 12px rgba(0, 0, 0, .1); }
.nf h2 { margin: 0; font-size: 24px; font-weight: 800; color: #332600; }
.nf > p { margin: 8px 0 18px; max-width: 360px; color: #8a7642; }
.nf-code { display: grid; gap: 2px; padding: 10px 18px; border-radius: 12px; background: #fff; border: 1px dashed #f5c842; }
.nf-code small { font-size: 11px; color: #8a7642; } .nf-code strong { font: 800 15px ui-monospace, Menlo, Consolas, monospace; letter-spacing: .04em; color: #332600; word-break: break-all; }
.nf-tips { margin: 18px 0 22px; padding: 0; list-style: none; display: grid; gap: 6px; font-size: 13px; color: #6b5a2a; }
.nf-tips li::before { content: '•'; margin-right: 6px; color: #f5b400; }
.nf-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
.nf-secondary { display: inline-flex; align-items: center; min-height: 50px; padding: 0 22px; border: 1.5px solid #332600; border-radius: 12px; color: #332600; font-weight: 700; text-decoration: none; }
.nf-secondary:hover { background: #332600; color: #fff6cc; }
@keyframes nf-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.06); } }
@media (max-width: 520px) { .nf { margin: 24px 14px; padding: 32px 18px 28px; } .nf-actions { flex-direction: column; width: 100%; } .nf-actions > * { justify-content: center; } }
@media (prefers-reduced-motion: reduce) { .nf-ring { animation: none; } }
.oc-bar { display: flex; align-items: center; gap: 14px; max-width: 1180px; margin: 0 auto; padding: 16px 24px 0; }
.oc-bar-title { display: flex; align-items: baseline; gap: 8px; min-width: 0; margin-right: auto; padding: 6px 6px 6px 14px; border-radius: 999px; background: #fff; border: 1px solid #efe6cc; }
.oc-bar-title small { font-size: 12px; color: #8a7642; }
.oc-bar-title strong { font: 800 15px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: .03em; color: #332600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-bar-copy { align-self: center; display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 50%; background: #fff8dc; color: #7a5600; cursor: pointer; }
.oc-bar-copy:hover { background: #ffe9a6; }
.oc-bar-link { color: #332600; font-weight: 700; font-size: 14px; text-decoration: none; white-space: nowrap; } .oc-bar-link:hover { color: #8a7642; }
@media (max-width: 640px) {
  .oc-bar { flex-wrap: wrap; padding: 12px 16px 0; gap: 10px; }
  .oc-bar-title { order: 3; width: 100%; margin-right: 0; }
  .oc-bar-link { margin-left: auto; }
}
.pay-hint { display: block; margin-top: 4px; font-size: 12px; font-weight: 400; color: #8a7642; }
</style>

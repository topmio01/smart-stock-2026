<script setup lang="ts">
import { moneyFixed } from '../utils/money'
import { formatPhone } from '../utils/phone'
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { Printer, ArrowLeft } from '@lucide/vue'
import { api, apiMessage } from '../services/api'
import type { ApiEnvelope, Order } from '../types/api'
import Barcode from '../components/Barcode.vue'
import { storeSender } from '../utils/storeInfo'

// 105 x 148 mm (A6) shipping label, laid out like marketplace labels.
// Open /orders/:id/label (or several: /orders/label?ids=1,2,3) and print; each order gets its own page.
type LabelOrder = Order & { provinceName?: string | null; districtName?: string | null; subdistrictName?: string | null }
const route = useRoute()
const orders = ref<LabelOrder[]>([])
const loading = ref(true)
const error = ref('')

const ids = computed(() => {
  const fromQuery = String(route.query.ids ?? '').split(',').map((id) => id.trim()).filter(Boolean)
  return route.params.id ? [String(route.params.id)] : fromQuery
})

const money = moneyFixed
const printedAt = new Date().toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' })
const shortDate = (value: string) => new Date(value).toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' })
function addressLines(order: LabelOrder) {
  const area = [order.subdistrictName && `ต.${order.subdistrictName}`, order.districtName && `อ.${order.districtName}`, order.provinceName && `จ.${order.provinceName}`].filter(Boolean).join(' ')
  return { street: order.shippingAddress, area, postal: order.postalCode }
}
function printLabels() { window.print() }
const totalQty = (order: LabelOrder) => (order.items ?? []).reduce((sum, item) => sum + Number(item.quantity), 0)

onMounted(async () => {
  if (!ids.value.length) { error.value = 'ไม่ได้ระบุออเดอร์'; loading.value = false; return }
  try {
    const results = await Promise.all(ids.value.map((id) => api.get<ApiEnvelope<LabelOrder>>(`/orders/${encodeURIComponent(id)}`)))
    orders.value = results.map((response) => response.data.data)
    document.title = orders.value.length === 1 ? `ใบปะหน้า ${orders.value[0]!.orderNo}` : `ใบปะหน้า ${orders.value.length} ออเดอร์`
    await nextTick()
    if (route.query.autoprint === '1') window.setTimeout(() => window.print(), 300)
  } catch (cause) { error.value = apiMessage(cause, 'โหลดออเดอร์ไม่สำเร็จ') }
  finally { loading.value = false }
})
</script>

<template>
  <div class="label-screen">
    <div class="label-toolbar no-print">
      <button type="button" class="lt-back" @click="$router.back()"><ArrowLeft :size="16" /> กลับ</button>
      <span>{{ orders.length }} ใบ · ขนาด 105 × 148 มม. (A6)</span>
      <button type="button" class="lt-print" :disabled="loading || !orders.length" @click="printLabels"><Printer :size="16" /> พิมพ์ใบปะหน้า</button>
    </div>
    <p v-if="loading" class="label-msg no-print">กำลังโหลด…</p>
    <p v-else-if="error" class="label-msg label-err no-print">{{ error }}</p>
    <p v-if="!loading && !error" class="label-hint no-print">ตั้งค่าเครื่องพิมพ์: ขนาดกระดาษ A6 หรือ 4×6 นิ้ว · ขอบกระดาษ "ไม่มี" · ปิด "หัวกระดาษและท้ายกระดาษ"</p>

    <article v-for="order in orders" :key="order.id" class="label">
      <!-- Header: brand, carrier and tracking barcode -->
      <header class="lb-head">
        <div class="lb-brand"><strong>JEFFB</strong><span>STORE</span></div>
        <div class="lb-carrier">{{ storeSender.carrier }}</div>
        <div class="lb-track">
          <Barcode v-if="order.trackingNo" :value="order.trackingNo" :height="34" />
          <div v-else class="lb-track-empty">เลขพัสดุ<br /><small>เขียนหลังรับฝาก</small></div>
        </div>
      </header>

      <!-- Sender / receiver and side boxes -->
      <section class="lb-grid">
        <div class="lb-from">
          <p class="lb-tag">ผู้ส่ง (FROM)</p>
          <p class="lb-from-name">{{ storeSender.name }}<template v-if="storeSender.phone"> · {{ formatPhone(storeSender.phone) }}</template></p>
          <p class="lb-from-addr">{{ storeSender.address }}</p>
        </div>
        <aside class="lb-side lb-side-top"><strong>HOME</strong></aside>

        <div class="lb-to">
          <p class="lb-tag">ผู้รับ (TO)</p>
          <p class="lb-to-name">{{ order.customerName }}</p>
          <p class="lb-to-addr">{{ addressLines(order).street }}<br />{{ addressLines(order).area }}</p>
          <p class="lb-to-postal">{{ addressLines(order).postal }}</p>
        </div>
        <aside class="lb-side lb-side-mid">
          <small>โทร</small><strong class="lb-phone">{{ formatPhone(order.customerPhone) }}</strong>
          <div class="lb-cod">ไม่ต้องเก็บเงิน</div>
        </aside>

        <div class="lb-order">
          <div class="lb-order-code"><Barcode :value="order.orderNo" :height="26" :show-text="false" /><small>Order No. {{ order.orderNo }}</small></div>
          <dl class="lb-meta">
            <div><dt>สั่งซื้อ</dt><dd>{{ shortDate(order.createdAt) }}</dd></div>
            <div><dt>จำนวน</dt><dd>{{ totalQty(order) }} ชิ้น</dd></div>
            <div v-if="order.remark"><dt>NOTE</dt><dd class="lb-note">{{ order.remark }}</dd></div>
          </dl>
        </div>
        <aside class="lb-side lb-side-bot">
          <small>Delivery Attempts</small>
          <span>1. ________</span><span>2. ________</span>
        </aside>
      </section>

      <!-- Sort strip: big district + postal code for the sorting hub -->
      <section class="lb-sort">
        <div class="lb-sort-box">{{ (order.provinceName || '').slice(0, 2) || 'TH' }}</div>
        <div class="lb-sort-main"><small>{{ order.districtName || '' }}{{ order.provinceName ? ` · ${order.provinceName}` : '' }}</small><strong>{{ order.postalCode }}</strong></div>
      </section>
      <p class="lb-return">- หากได้รับสินค้าแล้ว กรุณาตรวจสอบสินค้าก่อนเซ็นรับ · หากต้องการคืนสินค้า ติดต่อ {{ storeSender.name }}</p>

      <div class="lb-cut" aria-hidden="true">✂ - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -</div>

      <!-- Packing list -->
      <table class="lb-items">
        <thead><tr><th>#</th><th>ชื่อสินค้า</th><th>ตัวเลือก</th><th>จำนวน</th></tr></thead>
        <tbody>
          <tr v-for="(item, index) in order.items" :key="`${item.sku}-${index}`"><td>{{ index + 1 }}</td><td>{{ item.productName }}<small>{{ item.sku }}</small></td><td>{{ [item.color, item.size].filter(Boolean).join(' / ') || '-' }}</td><td>{{ Number(item.quantity) }}</td></tr>
        </tbody>
      </table>
      <footer class="lb-foot"><span>ยอดรวม {{ money(order.total) }}</span><span>พิมพ์ {{ printedAt }}</span></footer>
    </article>
  </div>
</template>

<style scoped>
/* Screen preview */
.label-screen { min-height: 100vh; padding: 76px 16px 32px; background: #e9e6dd; display: grid; justify-items: center; gap: 18px; }
.label-toolbar { position: fixed; top: 0; left: 0; right: 0; z-index: 5; display: flex; align-items: center; gap: 12px; padding: 12px 20px; background: #332600; color: #fff6cc; font-size: 14px; }
.label-toolbar span { margin-right: auto; opacity: .85; }
.lt-back, .lt-print { display: inline-flex; align-items: center; gap: 6px; height: 38px; padding: 0 14px; border-radius: 10px; border: 0; font: inherit; font-weight: 700; cursor: pointer; }
.lt-back { background: transparent; color: #fff6cc; border: 1px solid rgba(255, 246, 204, .35); }
.lt-print { background: #f5b400; color: #332600; } .lt-print:disabled { opacity: .5; cursor: not-allowed; }
.label-msg { font-size: 15px; color: #4b4128; } .label-err { color: #b91c1c; }
.label-hint { margin: 0; font-size: 12px; color: #6b5f40; }

/* The label itself: exact physical size */
.label { box-sizing: border-box; width: 105mm; height: 148mm; padding: 3mm; background: #fff; color: #000; box-shadow: 0 8px 30px rgba(0, 0, 0, .18);
  font-family: "Noto Sans Thai", "Sarabun", Tahoma, sans-serif; font-size: 8pt; line-height: 1.25; display: flex; flex-direction: column; overflow: hidden; }
.label p { margin: 0; }
.lb-head { display: grid; grid-template-columns: auto auto 1fr; align-items: center; gap: 2mm; padding-bottom: 1.5mm; }
.lb-brand { display: grid; line-height: .9; } .lb-brand strong { font-size: 15pt; font-weight: 900; letter-spacing: -.02em; } .lb-brand span { font-size: 8pt; font-weight: 800; letter-spacing: .3em; }
.lb-carrier { display: grid; place-items: center; height: 11mm; padding: 0 2mm; background: #6b6b6b; color: #fff; font-size: 10pt; font-weight: 800; }
.lb-track { height: 13mm; display: flex; justify-content: flex-end; } .lb-track :deep(.barcode) { width: 48mm; height: 100%; grid-template-rows: 1fr auto; }
.lb-track-empty { width: 48mm; border: .3mm dashed #000; display: grid; place-items: center; text-align: center; font-weight: 700; } .lb-track-empty small { font-weight: 400; font-size: 6.5pt; }

.lb-grid { display: grid; grid-template-columns: 1fr 27mm; border: .35mm solid #000; }
.lb-grid > * { border-bottom: .35mm solid #000; } .lb-grid > :nth-child(odd) { border-right: .35mm solid #000; }
.lb-grid > :nth-last-child(-n + 2) { border-bottom: 0; }
.lb-from, .lb-to, .lb-order { padding: 1.5mm 2mm; }
.lb-tag { font-size: 7pt; font-weight: 800; }
.lb-from-name { font-weight: 700; } .lb-from-addr { font-size: 7pt; }
.lb-to { min-height: 26mm; } .lb-to-name { margin-top: .5mm !important; font-size: 11pt; font-weight: 800; }
.lb-to-addr { margin-top: .5mm !important; font-size: 9pt; } .lb-to-postal { margin-top: .5mm !important; font-size: 12pt; font-weight: 900; letter-spacing: .08em; }
.lb-side { display: grid; align-content: center; justify-items: center; text-align: center; gap: 1mm; padding: 1.5mm; }
.lb-side-top strong { font-size: 11pt; font-weight: 800; }
.lb-side small { font-size: 6.5pt; } .lb-phone { font-size: 9pt; font-weight: 800; letter-spacing: .02em; }
.lb-cod { margin-top: 1mm; padding-top: 1mm; border-top: .3mm solid #000; width: 100%; font-size: 9pt; font-weight: 800; }
.lb-side-bot { justify-items: start; align-content: start; font-size: 7pt; } .lb-side-bot small { font-weight: 700; }
.lb-order { display: grid; grid-template-columns: 1fr auto; gap: 2mm; align-items: center; }
.lb-order-code { display: grid; gap: .5mm; } .lb-order-code :deep(.barcode) { height: 9mm; } .lb-order-code small { font-size: 6.5pt; }
.lb-meta { margin: 0; display: grid; gap: .4mm; font-size: 6.5pt; } .lb-meta div { display: flex; gap: 1mm; } .lb-meta dt { font-weight: 800; } .lb-meta dd { margin: 0; }
.lb-note { max-width: 22mm; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.lb-sort { display: grid; grid-template-columns: 14mm 1fr; gap: 2mm; align-items: center; margin-top: 1.5mm; }
.lb-sort-box { display: grid; place-items: center; height: 12mm; background: #6b6b6b; color: #fff; font-size: 13pt; font-weight: 900; }
.lb-sort-main { display: grid; text-align: center; } .lb-sort-main small { font-size: 9pt; font-weight: 700; } .lb-sort-main strong { font-size: 22pt; font-weight: 900; line-height: 1; letter-spacing: .12em; }
.lb-return { margin-top: 1mm !important; font-size: 5.5pt; color: #333; }
.lb-cut { margin: 1mm 0 1mm; font-size: 7pt; letter-spacing: -.02em; overflow: hidden; white-space: nowrap; color: #444; }

.lb-items { width: 100%; border-collapse: collapse; font-size: 7pt; }
.lb-items th { text-align: left; font-weight: 800; border-bottom: .35mm solid #000; padding: .8mm .6mm; }
.lb-items td { vertical-align: top; border-bottom: .2mm solid #999; padding: .8mm .6mm; }
.lb-items td small { display: block; font-size: 6pt; color: #444; }
.lb-items th:first-child, .lb-items td:first-child { width: 4mm; } .lb-items th:last-child, .lb-items td:last-child { width: 9mm; text-align: center; }
.lb-items th:nth-child(3), .lb-items td:nth-child(3) { width: 22mm; }
.lb-foot { margin-top: auto; padding-top: 1mm; display: flex; justify-content: space-between; font-size: 6pt; color: #444; border-top: .2mm solid #999; }

/* Print: one label per A6 page, nothing else. */
@media print {
  @page { size: 105mm 148mm; margin: 0; }
  :global(html), :global(body) { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  .no-print { display: none !important; }
  .label-screen { padding: 0; min-height: 0; background: none; display: block; }
  .label { box-shadow: none; page-break-after: always; break-after: page; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .label:last-child { page-break-after: auto; break-after: auto; }
}
</style>

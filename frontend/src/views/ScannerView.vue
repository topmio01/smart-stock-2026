<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useRouter } from 'vue-router'
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { Barcode, Camera, CameraOff, Package, Plus, Trash2 } from '@lucide/vue'
import { message } from 'ant-design-vue'
import { apiMessage } from '../services/api'
import { productsApi } from '../services/inventory'
import { useAuthStore } from '../stores/auth'
import { useScannerStore } from '../stores/scanner'
import { useUiStore } from '../stores/ui'
import { useI18n } from '../utils/i18n'
import PageHeader from '../components/PageHeader.vue'
import StatePanel from '../components/StatePanel.vue'
import type { Product } from '../types/api'

const router = useRouter()
const queue = useScannerStore()
const auth = useAuthStore()
const ui = useUiStore()
const { t } = useI18n()
const barcode = ref('')
const video = ref<HTMLVideoElement | null>(null)
const cameraOpen = ref(false)
const lookingUp = ref(false)
const cameraLoading = ref(false)
const error = ref('')
const found = ref<Product | null>(null)
let controls: IScannerControls | null = null
let lastScannedCode = ''

async function lookup() {
  const code = barcode.value.trim()
  if (!code) { error.value = t('validationRequired'); return }
  lookingUp.value = true
  error.value = ''
  found.value = null
  try { found.value = await productsApi.byBarcode(code) }
  catch (cause) { error.value = apiMessage(cause, ui.locale === 'th' ? 'ไม่พบสินค้าในระบบ' : 'Product was not found') }
  finally { lookingUp.value = false }
}

function addFound() {
  if (!found.value) return
  queue.add(found.value)
  message.success(ui.locale === 'th' ? `เพิ่ม ${found.value.name} ในรายการสแกนแล้ว` : `${found.value.name} added to scan list`)
  found.value = null
  barcode.value = ''
}

async function startCamera() {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    error.value = ui.locale === 'th' ? 'กล้องต้องใช้งานผ่าน HTTPS หรือ localhost' : 'Camera access requires HTTPS or localhost.'
    return
  }
  cameraLoading.value = true
  error.value = ''
  cameraOpen.value = true
  try {
    const reader = new BrowserMultiFormatReader()
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    if (!video.value) throw new Error('Camera preview is unavailable')
    controls = await reader.decodeFromVideoDevice(undefined, video.value, (result) => {
      if (!result) return
      const code = result.getText()
      if (code === lastScannedCode) return
      lastScannedCode = code
      barcode.value = code
      stopCamera()
      void lookup()
    })
  } catch (cause) {
    cameraOpen.value = false
    error.value = apiMessage(cause, ui.locale === 'th' ? 'ไม่สามารถเปิดกล้องได้ โปรดตรวจสอบสิทธิ์การใช้งานกล้อง' : 'Unable to start the camera. Check browser camera permissions.')
  } finally { cameraLoading.value = false }
}

function stopCamera() { controls?.stop(); controls = null; cameraOpen.value = false }

function openStockOut() {
  void router.push({ name: 'stock-out', query: { fromScanner: '1' } })
}

onBeforeUnmount(stopCamera)
</script>

<template>
  <div class="view-stack">
    <PageHeader title-key="scanBarcode" subtitle-key="overview" />
    <div class="scanner-grid">
      <section class="surface-card scanner-card"><div class="scanner-intro"><span class="scanner-icon"><Barcode :size="22" /></span><div><h2>{{ t('scanBarcode') }}</h2><p>{{ ui.locale === 'th' ? 'สแกนด้วยกล้อง หรือใช้เครื่องสแกน USB / Bluetooth' : 'Scan with a camera or a USB / Bluetooth scanner.' }}</p></div></div>
        <form class="barcode-entry" @submit.prevent="lookup"><a-input v-model:value="barcode" autofocus :placeholder="t('scanPlaceholder')" :disabled="lookingUp"><template #prefix><Barcode :size="17" /></template><template #suffix><a-button html-type="submit" type="primary" :loading="lookingUp">{{ ui.locale === 'th' ? 'ค้นหา' : 'Find' }}</a-button></template></a-input></form>
        <div class="scanner-divider"><span>{{ ui.locale === 'th' ? 'หรือใช้กล้อง' : 'OR USE CAMERA' }}</span></div>
        <div v-if="cameraOpen" class="camera-frame"><video ref="video" autoplay playsinline muted></video><span class="scan-frame"></span><a-button class="camera-stop" @click="stopCamera"><CameraOff :size="15" /> {{ t('cancel') }}</a-button></div>
        <a-button v-else class="camera-launch" :loading="cameraLoading" @click="startCamera"><Camera :size="19" /> {{ t('scanBarcode') }}</a-button>
        <a-alert v-if="error" type="error" show-icon :message="error" class="form-alert" />
        <div v-if="found" class="scan-result"><span class="found-icon"><Package :size="19" /></span><div class="found-copy"><strong>{{ found.name }}</strong><small>{{ found.sku }} · {{ found.unit }}</small><small v-if="found.barcode">{{ found.barcode }}</small></div><a-button type="primary" @click="addFound"><Plus :size="15" /> {{ ui.locale === 'th' ? 'เพิ่มรายการ' : 'Add item' }}</a-button></div>
      </section>
      <section class="surface-card scan-queue"><div class="surface-heading"><div><h2>{{ ui.locale === 'th' ? 'รายการที่สแกน' : 'Scanned Items' }}</h2><p>{{ queue.lines.length }} {{ t('records') }}</p></div><a-tag color="blue">{{ t('quantity') }} {{ queue.count }}</a-tag></div><StatePanel v-if="!queue.lines.length" state="empty" compact :description="ui.locale === 'th' ? 'สินค้าใหม่จะเพิ่มในรายการนี้หลังสแกน' : 'Scanned products will appear here.'" /><div v-else class="compact-list"><div v-for="line in queue.lines" :key="line.productId" class="compact-row"><span class="product-mark"><Package :size="16" /></span><div class="compact-row-copy"><strong>{{ line.name }}</strong><small>{{ line.sku }} · {{ line.trackingType }}</small></div><a-input-number v-model:value="line.quantity" :min="1" :step="1" string-mode class="scan-quantity" /><a-button type="text" danger :aria-label="t('delete')" @click="queue.remove(line.productId)"><Trash2 :size="15" /></a-button></div><div class="queue-actions"><a-button @click="queue.clear">{{ ui.locale === 'th' ? 'ล้างรายการ' : 'Clear list' }}</a-button><a-button type="primary" :disabled="!auth.hasPermission('stock-out.create')" @click="openStockOut">{{ ui.locale === 'th' ? 'สร้างใบเบิกสินค้า' : 'Create Stock Out' }}</a-button></div></div></section>
    </div>
  </div>
</template>

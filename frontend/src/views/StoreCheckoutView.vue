<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft, CheckCircle2, MapPin, ShoppingBag, Truck } from '@lucide/vue'
import { useStoreCart } from '../stores/storeCart'
import { api } from '../services/api'
import type { ApiEnvelope } from '../types/api'

interface AddressOption { code: string; nameTh: string; nameEn?: string; provinceCode?: string; districtCode?: string }
interface PostalOption { postalCode: string }

const cart = useStoreCart()
const router = useRouter()
const submitted = ref(false)
const orderNo = ref('')
const addressError = ref('')
const provinces = ref<AddressOption[]>([])
const districts = ref<AddressOption[]>([])
const subdistricts = ref<AddressOption[]>([])
const postcodes = ref<PostalOption[]>([])
const addressLoading = ref(false)
const submitError = ref('')
const form = reactive({ name: '', phone: '', address: '', provinceCode: '', districtCode: '', subdistrictCode: '', postalCode: '' })

function money(value: number) { return `฿${value.toLocaleString('th-TH')}` }

async function loadProvinces() {
  addressLoading.value = true; addressError.value = ''
  try {
    const response = await api.get<ApiEnvelope<AddressOption[]>>('/address/provinces')
    provinces.value = response.data.data
  } catch { addressError.value = 'ไม่สามารถโหลดข้อมูลจังหวัดได้ กรุณาลองใหม่อีกครั้ง' }
  finally { addressLoading.value = false }
}

async function selectProvince() {
  form.districtCode = ''; form.subdistrictCode = ''; form.postalCode = ''
  districts.value = []; subdistricts.value = []; postcodes.value = []
  if (!form.provinceCode) return
  addressLoading.value = true; addressError.value = ''
  try {
    const response = await api.get<ApiEnvelope<AddressOption[]>>('/address/districts', { params: { provinceCode: form.provinceCode } })
    districts.value = response.data.data
  } catch { addressError.value = 'ไม่สามารถโหลดข้อมูลอำเภอได้ กรุณาลองใหม่อีกครั้ง' }
  finally { addressLoading.value = false }
}

async function selectDistrict() {
  form.subdistrictCode = ''; form.postalCode = ''; subdistricts.value = []; postcodes.value = []
  if (!form.districtCode) return
  addressLoading.value = true; addressError.value = ''
  try {
    const response = await api.get<ApiEnvelope<AddressOption[]>>('/address/subdistricts', { params: { districtCode: form.districtCode } })
    subdistricts.value = response.data.data
  } catch { addressError.value = 'ไม่สามารถโหลดข้อมูลตำบลได้ กรุณาลองใหม่อีกครั้ง' }
  finally { addressLoading.value = false }
}

async function selectSubdistrict() {
  form.postalCode = ''; postcodes.value = []
  if (!form.subdistrictCode) return
  addressLoading.value = true; addressError.value = ''
  try {
    const response = await api.get<ApiEnvelope<PostalOption[]>>('/address/postcodes', { params: { subdistrictCode: form.subdistrictCode } })
    postcodes.value = response.data.data
    if (postcodes.value.length === 1) form.postalCode = postcodes.value[0].postalCode
  } catch { addressError.value = 'ไม่สามารถโหลดรหัสไปรษณีย์ได้ กรุณาลองใหม่อีกครั้ง' }
  finally { addressLoading.value = false }
}

async function submitOrder() {
  if (!form.name || !form.phone || !form.address || !form.provinceCode || !form.districtCode || !form.subdistrictCode || !form.postalCode || !cart.items.length) return
  submitError.value = ''
  try {
    const response = await api.post<ApiEnvelope<{ orderNo: string }>>('/orders', {
      customerName: form.name, customerPhone: form.phone, shippingAddress: form.address,
      provinceCode: form.provinceCode, districtCode: form.districtCode, subdistrictCode: form.subdistrictCode, postalCode: form.postalCode,
      items: cart.items.map((item) => ({ slug: item.slug, variantId: item.variantId, name: item.name, price: item.price, quantity: item.quantity, color: item.color, size: item.size })),
    })
    orderNo.value = response.data.data.orderNo
    sessionStorage.setItem(`jeffb-order:${orderNo.value}`, JSON.stringify({
      orderNo: orderNo.value,
      customer: { name: form.name, phone: form.phone, address: form.address, postalCode: form.postalCode },
      items: cart.items.map((item) => ({ name: item.name, sku: item.slug, quantity: item.quantity, price: item.price, color: item.color, size: item.size })),
      subtotal: cart.subtotal, shipping: cart.shipping, total: cart.total,
    }))
    cart.clear()
    await router.push({ name: 'store-order-confirmation', params: { orderNo: orderNo.value } })
  } catch { submitError.value = 'ไม่สามารถบันทึกคำสั่งซื้อได้ กรุณาลองใหม่อีกครั้ง' }
}

onMounted(() => { void loadProvinces() })
</script>

<template>
  <main class="storefront store-checkout-page">
    <header class="store-header">
      <RouterLink to="/store" class="store-logo"><span class="store-logo-mark"><ShoppingBag :size="21" /></span><span>JEFFB <span class="store-logo-dot">STORE</span></span></RouterLink>
      <div class="checkout-steps"><span class="done">1 ถุงสินค้า</span><i></i><span class="active">2 ข้อมูลจัดส่ง</span><i></i><span>3 สำเร็จ</span></div>
    </header>
    <div v-if="submitted" class="checkout-success">
      <CheckCircle2 :size="54" /><p class="store-kicker">order confirmed</p><h1>ขอบคุณสำหรับคำสั่งซื้อ</h1>
      <p>เราได้รับคำสั่งซื้อของคุณแล้ว หมายเลขออเดอร์คือ <strong>{{ orderNo }}</strong></p><small>ทีมงานจะติดต่อเพื่อยืนยันการจัดส่ง EMS ให้เร็วที่สุด</small>
      <RouterLink to="/store" class="store-primary-button">กลับไปหน้า Store <ArrowLeft :size="16" /></RouterLink>
    </div>
    <div v-else class="checkout-wrap">
      <div class="checkout-form-card">
        <RouterLink to="/store/cart" class="store-back-link"><ArrowLeft :size="15" /> กลับไปถุงสินค้า</RouterLink>
        <p class="store-kicker checkout-kicker"><MapPin :size="14" /> delivery information</p><h1>ข้อมูลจัดส่ง</h1>
        <p class="checkout-muted">กรอกข้อมูลให้ครบเพื่อให้เราจัดส่งสินค้าได้ถูกต้อง</p>
        <p v-if="addressError" class="address-error">{{ addressError }}</p>
        <p v-if="submitError" class="address-error">{{ submitError }}</p>
        <form @submit.prevent="submitOrder">
          <label>ชื่อ-นามสกุล<input v-model="form.name" required placeholder="ชื่อผู้รับสินค้า" /></label>
          <label>เบอร์โทรศัพท์<input v-model="form.phone" required type="tel" placeholder="08x-xxx-xxxx" /></label>
          <label class="wide">ที่อยู่จัดส่ง<input v-model="form.address" required placeholder="บ้านเลขที่ ถนน ซอย หมู่บ้าน" /></label>
          <label>จังหวัด<select v-model="form.provinceCode" required @change="selectProvince"><option value="">เลือกจังหวัด</option><option v-for="item in provinces" :key="item.code" :value="item.code">{{ item.nameTh }}</option></select></label>
          <label>อำเภอ / เขต<select v-model="form.districtCode" required :disabled="!form.provinceCode" @change="selectDistrict"><option value="">เลือกอำเภอ / เขต</option><option v-for="item in districts" :key="item.code" :value="item.code">{{ item.nameTh }}</option></select></label>
          <label>ตำบล / แขวง<select v-model="form.subdistrictCode" required :disabled="!form.districtCode" @change="selectSubdistrict"><option value="">เลือกตำบล / แขวง</option><option v-for="item in subdistricts" :key="item.code" :value="item.code">{{ item.nameTh }}</option></select></label>
          <label>รหัสไปรษณีย์<select v-model="form.postalCode" required :disabled="!form.subdistrictCode"><option value="">เลือกรหัสไปรษณีย์</option><option v-for="item in postcodes" :key="item.postalCode" :value="item.postalCode">{{ item.postalCode }}</option></select></label>
          <p v-if="addressLoading" class="address-loading">กำลังโหลดข้อมูลที่อยู่…</p>
          <div class="checkout-submit"><button type="submit" class="detail-add-button">ยืนยันคำสั่งซื้อ <CheckCircle2 :size="16" /></button></div>
        </form>
      </div>
      <aside class="cart-summary checkout-summary"><h2>สรุปคำสั่งซื้อ</h2><div v-for="item in cart.items" :key="item.slug" class="checkout-item"><span>{{ item.name }} × {{ item.quantity }}</span><strong>{{ money(item.price * item.quantity) }}</strong></div><hr /><div><span>ยอดสินค้า</span><strong>{{ money(cart.subtotal) }}</strong></div><div><span class="shipping-label"><Truck :size="14" /> EMS</span><strong>{{ money(cart.shipping) }}</strong></div><div class="cart-total"><span>ยอดรวม</span><strong>{{ money(cart.total) }}</strong></div><small class="cart-secure-note">ค่าส่ง EMS 40 บาทต่อออเดอร์</small></aside>
    </div>
  </main>
</template>


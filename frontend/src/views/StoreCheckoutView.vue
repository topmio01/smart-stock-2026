<script setup lang="ts">
import { lineTotal, money } from '../utils/money'
import { formatPhone, localPhone } from '../utils/phone'
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft, ArrowRight, CheckCircle2, Home, MapPin, Phone, Truck, UserRound } from '@lucide/vue'
import { useStoreCart } from '../stores/storeCart'
import { api } from '../services/api'
import type { ApiEnvelope } from '../types/api'
import { customerCsrfHeaders } from '../services/session'
import { useCustomerAuthStore } from '../stores/customerAuth'
import StoreThumb from '../components/StoreThumb.vue'
import StoreHeader from '../components/StoreHeader.vue'
import BackButton from '../components/BackButton.vue'

interface AddressOption { code: string; nameTh: string; nameEn?: string; provinceCode?: string; districtCode?: string }
interface PostalOption { postalCode: string }
interface CustomerAddress { id: string; label: string; recipient: string; phone: string; address: string; provinceCode: string; districtCode: string; subdistrictCode: string; postalCode: string; isDefault: boolean }
interface AddressNames { province?: string; district?: string; subdistrict?: string }

const cart = useStoreCart()
const router = useRouter()
const customerAuth = useCustomerAuthStore()
const submitted = ref(false)
const orderNo = ref('')
const addressError = ref('')
const provinces = ref<AddressOption[]>([])
const districts = ref<AddressOption[]>([])
const subdistricts = ref<AddressOption[]>([])
const postcodes = ref<PostalOption[]>([])
const addressLoading = ref(false)
const submitError = ref('')
const saveAsDefault = ref(false)
const savedAddresses = ref<CustomerAddress[]>([])
const addressPickerOpen = ref(false)
const addressFormModalOpen = ref(false)
const addressNames = ref<Record<string, AddressNames>>({})
const form = reactive({ name: '', phone: '', address: '', provinceCode: '', districtCode: '', subdistrictCode: '', postalCode: '' })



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

async function loadDefaultAddress() {
  try {
    const response = await api.get<ApiEnvelope<CustomerAddress[]>>('/customer/addresses')
    savedAddresses.value = response.data.data
    await Promise.all(savedAddresses.value.map(async (saved) => {
      try {
        const districtResponse = await api.get<ApiEnvelope<AddressOption[]>>('/address/districts', { params: { provinceCode: saved.provinceCode } })
        const district = districtResponse.data.data.find((item) => item.code === saved.districtCode)
        const subdistrictResponse = await api.get<ApiEnvelope<AddressOption[]>>('/address/subdistricts', { params: { districtCode: saved.districtCode } })
        const subdistrict = subdistrictResponse.data.data.find((item) => item.code === saved.subdistrictCode)
        const province = provinces.value.find((item) => item.code === saved.provinceCode)
        addressNames.value[saved.id] = { province: province?.nameTh, district: district?.nameTh, subdistrict: subdistrict?.nameTh }
      } catch { /* The address card can still show the stored codes if master data is unavailable. */ }
    }))
    const saved = savedAddresses.value.find((item) => item.isDefault) || savedAddresses.value[0]
    if (!saved) return
    selectedAddressId.value = saved.id
    form.name = saved.recipient; form.phone = localPhone(saved.phone); form.address = saved.address; form.provinceCode = saved.provinceCode
    await selectProvince(); form.districtCode = saved.districtCode
    await selectDistrict(); form.subdistrictCode = saved.subdistrictCode
    await selectSubdistrict(); form.postalCode = saved.postalCode
  } catch { /* A first-time customer simply starts with an empty address form. */ }
}

// Saved-address management: the address form now saves (add or edit) instead of
// placing the order, so customers can keep and fix addresses before checking out.
const selectedAddressId = ref<string | null>(null)
const editingAddressId = ref<string | null>(null)
const addressSaving = ref(false)
const addressFormError = ref('')

function addressFieldMissing(): string | null {
  if (!form.name.trim()) return 'กรุณากรอกชื่อผู้รับ'
  if (!/^0\d{8,9}$/.test(form.phone.replace(/[\s-]/g, ''))) return 'กรุณากรอกเบอร์โทรให้ถูกต้อง (เช่น 0812345678)'
  if (!form.address.trim()) return 'กรุณากรอกที่อยู่'
  if (!form.provinceCode) return 'กรุณาเลือกจังหวัด'
  if (!form.districtCode) return 'กรุณาเลือกอำเภอ/เขต'
  if (!form.subdistrictCode) return 'กรุณาเลือกตำบล/แขวง'
  if (!form.postalCode) return 'กรุณาเลือกรหัสไปรษณีย์'
  return null
}

async function saveAddress() {
  if (addressSaving.value) return
  addressFormError.value = addressFieldMissing() ?? ''
  if (addressFormError.value) return
  addressSaving.value = true
  const payload = { label: editingAddressId.value ? (savedAddresses.value.find((item) => item.id === editingAddressId.value)?.label || 'บ้าน') : (savedAddresses.value.length ? 'ที่อยู่จัดส่ง' : 'บ้าน'), recipient: form.name.trim(), phone: form.phone.replace(/[\s-]/g, ''), address: form.address.trim(), provinceCode: form.provinceCode, districtCode: form.districtCode, subdistrictCode: form.subdistrictCode, postalCode: form.postalCode, isDefault: saveAsDefault.value }
  try {
    let id = editingAddressId.value
    if (id) await api.patch(`/customer/addresses/${id}`, payload, { headers: customerCsrfHeaders() })
    else id = String((await api.post<ApiEnvelope<{ id: string }>>('/customer/addresses', payload, { headers: customerCsrfHeaders() })).data.data.id)
    await loadDefaultAddress()
    const saved = savedAddresses.value.find((item) => item.id === id)
    if (saved) await chooseAddress(saved)
    addressFormModalOpen.value = false; editingAddressId.value = null; addressBeforeNew = null
  } catch (error) {
    const response = (error as { response?: { data?: { error?: { message?: string } } } }).response
    addressFormError.value = response?.data?.error?.message || 'บันทึกที่อยู่ไม่สำเร็จ กรุณาลองใหม่'
  } finally { addressSaving.value = false }
}

async function editAddress(saved: CustomerAddress) {
  addressBeforeNew = { ...form }
  await chooseAddress(saved)
  editingAddressId.value = saved.id; addressFormError.value = ''
  saveAsDefault.value = saved.isDefault
  addressPickerOpen.value = false; addressFormModalOpen.value = true
}

async function deleteAddress(saved: CustomerAddress) {
  if (!window.confirm(`ลบที่อยู่ "${saved.label || saved.recipient}"?`)) return
  try {
    await api.delete(`/customer/addresses/${saved.id}`, { headers: customerCsrfHeaders() })
    const wasSelected = selectedAddressId.value === saved.id
    await loadDefaultAddress()
    if (!wasSelected && selectedAddressId.value) {
      const keep = savedAddresses.value.find((item) => item.id === selectedAddressId.value)
      if (keep) await chooseAddress(keep)
    }
    if (!savedAddresses.value.length) { Object.assign(form, { name: '', phone: '', address: '', provinceCode: '', districtCode: '', subdistrictCode: '', postalCode: '' }); selectedAddressId.value = null; addressPickerOpen.value = false }
  } catch { window.alert('ลบที่อยู่ไม่สำเร็จ') }
}

function savedLocationLabel(saved: CustomerAddress) {
  const names = addressNames.value[saved.id]
  return `ตำบล/แขวง ${names?.subdistrict || saved.subdistrictCode} · อำเภอ/เขต ${names?.district || saved.districtCode} · จังหวัด ${names?.province || saved.provinceCode} · ${saved.postalCode}`
}

function currentLocationLabel() {
  const saved = savedAddresses.value.find((item) => item.address === form.address && item.recipient === form.name)
  const names = saved ? addressNames.value[saved.id] : undefined
  const province = names?.province || provinces.value.find((item) => item.code === form.provinceCode)?.nameTh || form.provinceCode
  const district = names?.district || districts.value.find((item) => item.code === form.districtCode)?.nameTh || form.districtCode
  const subdistrict = names?.subdistrict || subdistricts.value.find((item) => item.code === form.subdistrictCode)?.nameTh || form.subdistrictCode
  return `ตำบล/แขวง ${subdistrict} · อำเภอ/เขต ${district} · จังหวัด ${province} · ${form.postalCode}`
}

async function chooseAddress(saved: CustomerAddress) {
  selectedAddressId.value = saved.id
  form.name = saved.recipient; form.phone = localPhone(saved.phone); form.address = saved.address; form.provinceCode = saved.provinceCode
  await selectProvince(); form.districtCode = saved.districtCode
  await selectDistrict(); form.subdistrictCode = saved.subdistrictCode
  await selectSubdistrict(); form.postalCode = saved.postalCode
  addressPickerOpen.value = false; addressFormModalOpen.value = false
}

let addressBeforeNew: typeof form | null = null
function startNewAddress() {
  editingAddressId.value = null; addressFormError.value = ''
  addressBeforeNew = { ...form }
  Object.assign(form, { name: '', phone: '', address: '', provinceCode: '', districtCode: '', subdistrictCode: '', postalCode: '' })
  districts.value = []; subdistricts.value = []; postcodes.value = []
  saveAsDefault.value = false
  addressPickerOpen.value = false
  // First address of a new customer: save it as the default unless they untick it.
  saveAsDefault.value = savedAddresses.value.length === 0
  addressFormModalOpen.value = true
}

// Cancel "add new address": put back the address that was selected before.
async function cancelNewAddress() {
  addressFormModalOpen.value = false
  editingAddressId.value = null; addressFormError.value = ''
  const previous = addressBeforeNew; addressBeforeNew = null
  if (!previous?.provinceCode) return
  Object.assign(form, { name: previous.name, phone: previous.phone, address: previous.address, provinceCode: previous.provinceCode })
  await selectProvince(); form.districtCode = previous.districtCode
  await selectDistrict(); form.subdistrictCode = previous.subdistrictCode
  await selectSubdistrict(); form.postalCode = previous.postalCode
}

const submitting = ref(false)
// Server lines carry the variant SKU; match cart lines by name + colour + size to reuse the chosen photo.
function cartLineFor(item: { name: string; color: string | null; size: string | null }) {
  return cart.items.find((line) => line.name === item.name && (line.color ?? null) === (item.color ?? null) && (line.size ?? null) === (item.size ?? null))
}
// Names the first missing field instead of failing silently.
function missingField(): string | null {
  if (!cart.items.length) return 'ตะกร้าว่าง กรุณาเลือกสินค้าก่อน'
  if (!form.name.trim()) return 'กรุณากรอกชื่อผู้รับ'
  if (!/^0\d{8,9}$/.test(form.phone.replace(/[\s-]/g, ''))) return 'กรุณากรอกเบอร์โทรให้ถูกต้อง (เช่น 0812345678)'
  if (!form.address.trim()) return 'กรุณากรอกที่อยู่'
  if (!form.provinceCode) return 'กรุณาเลือกจังหวัด'
  if (!form.districtCode) return 'กรุณาเลือกอำเภอ/เขต'
  if (!form.subdistrictCode) return 'กรุณาเลือกตำบล/แขวง'
  if (!form.postalCode) return 'กรุณาเลือกรหัสไปรษณีย์'
  return null
}

async function submitOrder() {
  if (submitting.value) return
  const missing = missingField()
  if (missing) {
    submitError.value = missing
    // A saved-address customer cannot see the hidden form; open it so the field can be fixed.
    if (cart.items.length) { if (savedAddresses.value.length) addressPickerOpen.value = true; else startNewAddress() }
    return
  }
  submitError.value = ''
  submitting.value = true
  try {
    if (!await customerAuth.refresh()) { await router.replace({ name: 'customer-login', query: { redirect: '/store/checkout' } }); return }
    if (false as boolean) await api.post('/customer/addresses', { label: 'ที่อยู่เริ่มต้น', recipient: form.name, phone: form.phone, address: form.address, provinceCode: form.provinceCode, districtCode: form.districtCode, subdistrictCode: form.subdistrictCode, postalCode: form.postalCode, isDefault: true }, { headers: customerCsrfHeaders() })
    const response = await api.post<ApiEnvelope<{ orderNo: string; subtotal: string; shippingFee: string; total: string; items: Array<{ sku: string; name: string; color: string | null; size: string | null; quantity: number; unitPrice: string }> }>>('/orders', {
      customerName: form.name, customerPhone: form.phone, shippingAddress: form.address,
      provinceCode: form.provinceCode, districtCode: form.districtCode, subdistrictCode: form.subdistrictCode, postalCode: form.postalCode,
      items: cart.items.map((item) => ({ slug: item.slug, variantId: item.variantId, name: item.name, price: item.price, quantity: item.quantity, color: item.color, size: item.size })),
    }, { headers: customerCsrfHeaders() })
    orderNo.value = response.data.data.orderNo
    sessionStorage.setItem(`jeffb-order:${orderNo.value}`, JSON.stringify({
      orderNo: orderNo.value,
      customer: { name: form.name, phone: form.phone, address: form.address, postalCode: form.postalCode },
      // Use the server-priced totals so the confirmation always matches the saved order.
      items: response.data.data.items.map((item) => ({ name: item.name, sku: item.sku, quantity: item.quantity, price: Number(item.unitPrice), color: item.color ?? undefined, size: item.size ?? undefined, imageUrl: cartLineFor(item)?.imageUrl ?? null, tone: cartLineFor(item)?.tone })),
      subtotal: Number(response.data.data.subtotal), shipping: Number(response.data.data.shippingFee), total: Number(response.data.data.total),
    }))
    cart.clear()
    await router.push({ name: 'store-order-confirmation', params: { orderNo: orderNo.value } })
  } catch (error) {
    const code = (error as { response?: { data?: { error?: { code?: string } } } }).response?.data?.error?.code
    const serverMessage = (error as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message
    submitError.value = code === 'PRODUCT_UNAVAILABLE' ? (serverMessage?.replace(/^Product (.+) is unavailable or out of stock$/, 'สินค้า "$1" มีไม่พอ กรุณาปรับจำนวนในตะกร้า') || 'มีสินค้าบางรายการไม่พอ กรุณาปรับจำนวนในตะกร้า')
      : code === 'ADDRESS_INVALID' ? 'ที่อยู่จัดส่งไม่ถูกต้อง กรุณาเลือกจังหวัด อำเภอ ตำบล และรหัสไปรษณีย์ใหม่'
      : code === 'VALIDATION_ERROR' ? 'ข้อมูลไม่ครบหรือไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง'
      : code === 'CSRF_INVALID' || code === 'UNAUTHENTICATED' ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'
      : 'ไม่สามารถบันทึกคำสั่งซื้อได้ กรุณาลองใหม่อีกครั้ง'
  } finally {
    submitting.value = false
  }
}

onMounted(async () => { await loadProvinces(); await loadDefaultAddress() })
</script>

<template>
  <main class="storefront store-checkout-page">
    <StoreHeader :show-search="false" />
    <div class="page-backbar"><BackButton fallback="/store/cart" label="ย้อนกลับ" /><div class="checkout-steps"><span class="done">1 ถุงสินค้า</span><i></i><span class="active">2 ข้อมูลจัดส่ง</span><i></i><span>3 สำเร็จ</span></div></div>
    <div v-if="submitted" class="checkout-success">
      <CheckCircle2 :size="54" /><p class="store-kicker">order confirmed</p><h1>ขอบคุณสำหรับคำสั่งซื้อ</h1>
      <p>เราได้รับคำสั่งซื้อของคุณแล้ว หมายเลขออเดอร์คือ <strong>{{ orderNo }}</strong></p><small>ทีมงานจะติดต่อเพื่อยืนยันการจัดส่ง EMS ให้เร็วที่สุด</small>
      <RouterLink to="/" class="store-primary-button">กลับไปหน้า Store <ArrowLeft :size="16" /></RouterLink>
    </div>
    <div v-else class="checkout-wrap">
      <div class="checkout-form-card">
        
        <p class="store-kicker checkout-kicker"><MapPin :size="14" /> delivery information</p><h1>ข้อมูลจัดส่ง</h1>
        <p class="checkout-muted">กรอกข้อมูลให้ครบเพื่อให้เราจัดส่งสินค้าได้ถูกต้อง</p>
        <p v-if="addressError" class="address-error">{{ addressError }}</p>
        <p v-if="submitError" class="address-error">{{ submitError }}</p>
        <section v-if="!savedAddresses.length && !addressFormModalOpen" class="checkout-recipient-card checkout-empty-address">
          <div class="checkout-empty-heading"><span class="checkout-empty-icon"><MapPin :size="16" /></span><strong>ข้อมูลผู้รับสินค้า</strong></div>
          <button type="button" class="checkout-add-address-button" @click="startNewAddress"><span aria-hidden="true">＋</span> เพิ่มที่อยู่ใหม่</button>
        </section>
        <section v-if="savedAddresses.length" class="checkout-recipient-card">
          <div class="checkout-recipient-heading"><span class="checkout-section-icon"><Home :size="15" /></span><div><strong>ที่อยู่จัดส่ง</strong><small>เลือกที่อยู่ที่ต้องการรับสินค้า</small></div></div>
          <button type="button" class="checkout-address-card" @click="addressPickerOpen = true"><span class="checkout-address-label">⌾ {{ savedAddresses.find((item) => item.isDefault)?.label || 'บ้าน' }}</span><span>♙ {{ form.name || savedAddresses[0].recipient }}</span><span>♧ {{ formatPhone(form.phone || savedAddresses[0].phone) }}</span><span>⌾ {{ form.address || savedAddresses[0].address }}</span><span class="checkout-address-location"><MapPin :size="13" /> {{ currentLocationLabel() }}</span><i>›</i></button>
          <div class="checkout-address-actions"><button type="button" class="checkout-change-address" @click="addressPickerOpen = true">เปลี่ยนที่อยู่จัดส่ง</button><button type="button" class="checkout-change-address" @click="() => { const current = savedAddresses.find((item) => item.id === selectedAddressId); if (current) editAddress(current) }">แก้ไขที่อยู่นี้</button><button type="button" class="checkout-add-inline" @click="startNewAddress">＋ เพิ่มที่อยู่ใหม่</button></div>
        </section>
        <section v-else class="checkout-new-customer-note">
          <span class="checkout-section-icon"><UserRound :size="16" /></span>
          <div><strong>เพิ่มที่อยู่จัดส่ง</strong><p>กรอกข้อมูลผู้รับสินค้าให้ครบถ้วน ระบบจะใช้ข้อมูลนี้สำหรับจัดส่งคำสั่งซื้อ</p></div>
        </section>
        <div v-if="addressFormModalOpen" class="checkout-address-form-backdrop" @click="cancelNewAddress"></div>
        <form id="checkout-address-form" novalidate v-show="addressFormModalOpen" :class="{ 'checkout-address-form-modal': addressFormModalOpen }" @submit.prevent="saveAddress">
          <div v-if="addressFormModalOpen" class="checkout-form-modal-header"><div><strong>{{ editingAddressId ? 'แก้ไขที่อยู่' : 'เพิ่มที่อยู่ใหม่' }}</strong><small>{{ editingAddressId ? 'แก้ไขข้อมูลแล้วกดบันทึก' : 'บันทึกไว้ใช้ครั้งถัดไปได้' }}</small></div><button type="button" aria-label="ปิด" @click="cancelNewAddress">×</button></div>
          <section class="checkout-form-section">
            <div class="checkout-section-title"><span>1</span><div><strong>ข้อมูลผู้รับสินค้า</strong><small>ชื่อและเบอร์โทรศัพท์สำหรับติดต่อจัดส่ง</small></div></div>
            <label><span>ชื่อ-นามสกุล <em>*</em></span><div class="checkout-input-with-icon"><UserRound :size="16" /><input v-model="form.name" required autocomplete="name" placeholder="ชื่อผู้รับสินค้า" /></div></label>
            <label><span>เบอร์โทรศัพท์ <em>*</em></span><div class="checkout-input-with-icon"><Phone :size="16" /><input v-model="form.phone" required type="tel" inputmode="tel" autocomplete="tel" placeholder="08x-xxx-xxxx" /></div></label>
          </section>
          <section class="checkout-form-section">
            <div class="checkout-section-title"><span>2</span><div><strong>ที่อยู่สำหรับจัดส่ง</strong><small>ระบุที่อยู่โดยละเอียดเพื่อป้องกันการจัดส่งผิดพลาด</small></div></div>
            <label class="wide"><span>บ้านเลขที่ ถนน ซอย หมู่บ้าน <em>*</em></span><div class="checkout-input-with-icon"><Home :size="16" /><input v-model="form.address" required autocomplete="street-address" placeholder="บ้านเลขที่ ถนน ซอย หมู่บ้าน" /></div></label>
            <label><span>จังหวัด <em>*</em></span><select v-model="form.provinceCode" required @change="selectProvince"><option value="">เลือกจังหวัด</option><option v-for="item in provinces" :key="item.code" :value="item.code">{{ item.nameTh }}</option></select></label>
            <label><span>อำเภอ / เขต <em>*</em></span><select v-model="form.districtCode" required :disabled="!form.provinceCode" @change="selectDistrict"><option value="">เลือกอำเภอ / เขต</option><option v-for="item in districts" :key="item.code" :value="item.code">{{ item.nameTh }}</option></select></label>
            <label><span>ตำบล / แขวง <em>*</em></span><select v-model="form.subdistrictCode" required :disabled="!form.districtCode" @change="selectSubdistrict"><option value="">เลือกตำบล / แขวง</option><option v-for="item in subdistricts" :key="item.code" :value="item.code">{{ item.nameTh }}</option></select></label>
            <label><span>รหัสไปรษณีย์ <em>*</em></span><select v-model="form.postalCode" required :disabled="!form.subdistrictCode"><option value="">เลือกรหัสไปรษณีย์</option><option v-for="item in postcodes" :key="item.postalCode" :value="item.postalCode">{{ item.postalCode }}</option></select></label>
            <label class="save-default-address wide"><input v-model="saveAsDefault" type="checkbox" /> <span>ตั้งเป็นที่อยู่เริ่มต้น</span></label>
          </section>
          <p v-if="addressLoading" class="address-loading">กำลังโหลดข้อมูลที่อยู่…</p>
          <p v-if="addressFormError" class="address-error" role="alert">{{ addressFormError }}</p><div v-if="addressFormModalOpen" class="checkout-submit checkout-submit-row"><button type="button" class="checkout-cancel-button" @click="cancelNewAddress">ยกเลิก</button><button type="submit" class="detail-add-button" :disabled="addressSaving">{{ addressSaving ? 'กำลังบันทึก…' : editingAddressId ? 'บันทึกการแก้ไข' : 'บันทึกที่อยู่' }} <CheckCircle2 :size="16" /></button></div>
        </form>
      </div>
      <div v-if="addressPickerOpen" class="checkout-address-overlay" @click.self="addressPickerOpen = false"><section class="checkout-address-modal"><header><h2>⌾ เลือกที่อยู่จัดส่ง</h2><button type="button" @click="addressPickerOpen = false">×</button></header><div v-for="saved in savedAddresses" :key="saved.id" class="checkout-address-row"><button type="button" class="checkout-address-option" :class="{ selected: selectedAddressId === saved.id }" @click="chooseAddress(saved)"><span class="checkout-address-label">⌾ {{ saved.label || 'บ้าน' }}</span><span>♙ {{ saved.recipient }}</span><span>♧ {{ formatPhone(saved.phone) }}</span><span>⌾ {{ saved.address }}</span><span class="checkout-address-location"><MapPin :size="13" /> {{ savedLocationLabel(saved) }}</span></button><div class="checkout-address-row-actions"><span v-if="saved.isDefault" class="checkout-default-tag">ค่าเริ่มต้น</span><button type="button" @click="editAddress(saved)">แก้ไข</button><button type="button" class="danger" @click="deleteAddress(saved)">ลบ</button></div></div><button type="button" class="checkout-add-address" @click="startNewAddress">＋ เพิ่มที่อยู่ใหม่</button></section></div>
      <aside class="cart-summary checkout-summary"><h2>สรุปคำสั่งซื้อ</h2><div v-for="item in cart.items" :key="cart.cartKey(item)" class="checkout-item"><span style="display:flex;align-items:center;gap:10px;min-width:0"><StoreThumb :src="item.imageUrl" :alt="item.name" :tone="item.tone" :size="48" /><span style="min-width:0">{{ item.name }} × {{ item.quantity }}<small v-if="item.color || item.size" style="display:block;color:#6f6a5f">{{ [item.color, item.size].filter(Boolean).join(' / ') }}</small></span></span><strong>{{ money(lineTotal(item.price, item.quantity)) }}</strong></div><hr /><div><span>ยอดสินค้า</span><strong>{{ money(cart.subtotal) }}</strong></div><div><span class="shipping-label"><Truck :size="14" /> EMS</span><strong>{{ money(cart.shipping) }}</strong></div><div class="cart-total"><span>ยอดรวม</span><strong>{{ money(cart.total) }}</strong></div><small class="cart-secure-note">ค่าส่ง EMS 40 บาทต่อออเดอร์</small><p v-if="submitError && !addressFormModalOpen" class="address-error" role="alert">{{ submitError }}</p><button v-if="!addressFormModalOpen" type="button" class="detail-add-button checkout-next-button" @click="submitOrder" :disabled="submitting || !cart.items.length">{{ submitting ? 'กำลังสั่งซื้อ…' : 'ไปขั้นตอนถัดไป' }} <ArrowRight :size="16" /></button></aside>
    </div>
  </main>
</template>

<style scoped>
/* Matches the checkout's yellow theme (see store-checkout.css). */
.checkout-empty-address { padding: 0; overflow: hidden; border: 1px solid #f1e3b3; border-radius: 14px; background: #fff; }
.checkout-empty-heading { display: flex; align-items: center; gap: 10px; padding: 14px 18px; border-bottom: 1px solid #f6edcf; }
.checkout-empty-heading strong { font-size: 14px; color: #332600; }
.checkout-empty-icon { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: #ffe28a; color: #855e00; }
.checkout-add-address-button { display: flex; align-items: center; justify-content: center; gap: 8px; width: calc(100% - 32px); margin: 16px; min-height: 44px; border: 1.5px dashed #f5c842; border-radius: 12px; background: #fffdf5; color: #855e00; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; transition: background .15s, border-color .15s; }
.checkout-add-address-button span { font-size: 16px; line-height: 1; }
.checkout-add-address-button:hover { background: #fff6d6; border-color: #f5b400; }
.checkout-add-address-button:focus-visible { outline: 2px solid #f5b400; outline-offset: 2px; }
.checkout-submit-row { display: flex; gap: 10px; } .checkout-submit-row .detail-add-button { flex: 1; }
.checkout-cancel-button { min-height: 50px; padding: 0 20px; border: 1.5px solid #e6dcc0; border-radius: 12px; background: #fff; color: #332600; font: inherit; font-weight: 700; cursor: pointer; }
.checkout-cancel-button:hover { background: #fff8dc; }
.checkout-address-row { display: grid; gap: 6px; margin-bottom: 10px; }
.checkout-address-row .checkout-address-option { margin-bottom: 0; }
.checkout-address-row-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
.checkout-address-row-actions button { padding: 5px 12px; border: 1px solid #efe6cc; border-radius: 999px; background: #fff; color: #332600; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; }
.checkout-address-row-actions button:hover { background: #fff8dc; border-color: #f5c842; }
.checkout-address-row-actions button.danger { color: #b91c1c; } .checkout-address-row-actions button.danger:hover { background: #fff5f5; border-color: #fecaca; }
.checkout-default-tag { margin-right: auto; padding: 3px 10px; border-radius: 999px; background: #332600; color: #f5b400; font-size: 11px; font-weight: 800; }
.page-backbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; max-width: 1180px; margin: 0 auto; padding: 16px 24px 0; flex-wrap: wrap; }
.page-backbar .checkout-steps { margin: 0; }
@media (max-width: 520px) { .page-backbar { padding: 12px 16px 0; } .page-backbar .checkout-steps { width: 100%; justify-content: center; } }
</style>

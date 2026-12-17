<script setup lang="ts">
import { formatPhone, localPhone } from '../utils/phone'
import { onMounted, reactive, ref } from 'vue'
import { Home, MapPin, Pencil, Phone, Plus, Star, Trash2, UserRound, X } from '@lucide/vue'
import { api } from '../services/api'
import type { ApiEnvelope } from '../types/api'
import { customerCsrfHeaders } from '../services/session'

// Saved delivery addresses for the customer account page: list, add, edit, delete, set default.
interface Option { code: string; nameTh: string }
interface Address { id: string; label: string; recipient: string; phone: string; address: string; provinceCode: string; districtCode: string; subdistrictCode: string; postalCode: string; isDefault: boolean }

const addresses = ref<Address[]>([])
const names = ref<Record<string, { province?: string; district?: string; subdistrict?: string }>>({})
const loading = ref(true)
const error = ref('')
const open = ref(false)
const editingId = ref<string | null>(null)
const saving = ref(false)
const formError = ref('')
const provinces = ref<Option[]>([]); const districts = ref<Option[]>([]); const subdistricts = ref<Option[]>([]); const postcodes = ref<Array<{ postalCode: string }>>([])
const form = reactive({ label: 'บ้าน', recipient: '', phone: '', address: '', provinceCode: '', districtCode: '', subdistrictCode: '', postalCode: '', isDefault: false })
const labels = ['บ้าน', 'ที่ทำงาน', 'อื่น ๆ']

async function loadProvinces() { if (!provinces.value.length) provinces.value = (await api.get<ApiEnvelope<Option[]>>('/address/provinces')).data.data }
async function loadDistricts() { districts.value = form.provinceCode ? (await api.get<ApiEnvelope<Option[]>>('/address/districts', { params: { provinceCode: form.provinceCode } })).data.data : [] }
async function loadSubdistricts() { subdistricts.value = form.districtCode ? (await api.get<ApiEnvelope<Option[]>>('/address/subdistricts', { params: { districtCode: form.districtCode } })).data.data : [] }
async function loadPostcodes() {
  postcodes.value = form.subdistrictCode ? (await api.get<ApiEnvelope<Array<{ postalCode: string }>>>('/address/postcodes', { params: { subdistrictCode: form.subdistrictCode } })).data.data : []
  if (postcodes.value.length === 1) form.postalCode = postcodes.value[0]!.postalCode
}
async function onProvince() { form.districtCode = ''; form.subdistrictCode = ''; form.postalCode = ''; subdistricts.value = []; postcodes.value = []; await loadDistricts() }
async function onDistrict() { form.subdistrictCode = ''; form.postalCode = ''; postcodes.value = []; await loadSubdistricts() }
async function onSubdistrict() { form.postalCode = ''; await loadPostcodes() }

async function load() {
  loading.value = true; error.value = ''
  try {
    await loadProvinces()
    addresses.value = (await api.get<ApiEnvelope<Address[]>>('/customer/addresses')).data.data
    // Resolve Thai names for the cards.
    await Promise.all(addresses.value.map(async (item) => {
      try {
        const [d, s] = await Promise.all([
          api.get<ApiEnvelope<Option[]>>('/address/districts', { params: { provinceCode: item.provinceCode } }),
          api.get<ApiEnvelope<Option[]>>('/address/subdistricts', { params: { districtCode: item.districtCode } }),
        ])
        names.value[item.id] = { province: provinces.value.find((p) => p.code === item.provinceCode)?.nameTh, district: d.data.data.find((x) => x.code === item.districtCode)?.nameTh, subdistrict: s.data.data.find((x) => x.code === item.subdistrictCode)?.nameTh }
      } catch { /* codes are shown instead */ }
    }))
  } catch { error.value = 'โหลดที่อยู่ไม่สำเร็จ' } finally { loading.value = false }
}
const location = (item: Address) => { const n = names.value[item.id]; return `ต.${n?.subdistrict || item.subdistrictCode} อ.${n?.district || item.districtCode} จ.${n?.province || item.provinceCode} ${item.postalCode}` }

async function openForm(item?: Address) {
  formError.value = ''; editingId.value = item?.id ?? null
  Object.assign(form, item ? { label: item.label || 'บ้าน', recipient: item.recipient, phone: localPhone(item.phone), address: item.address, provinceCode: item.provinceCode, districtCode: '', subdistrictCode: '', postalCode: '', isDefault: item.isDefault } : { label: addresses.value.length ? 'ที่ทำงาน' : 'บ้าน', recipient: '', phone: '', address: '', provinceCode: '', districtCode: '', subdistrictCode: '', postalCode: '', isDefault: addresses.value.length === 0 })
  districts.value = []; subdistricts.value = []; postcodes.value = []
  open.value = true
  if (item) {
    await loadDistricts(); form.districtCode = item.districtCode
    await loadSubdistricts(); form.subdistrictCode = item.subdistrictCode
    await loadPostcodes(); form.postalCode = item.postalCode
  }
}

function missing(): string | null {
  if (!form.recipient.trim()) return 'กรุณากรอกชื่อผู้รับ'
  if (!/^0\d{8,9}$/.test(form.phone.replace(/[\s-]/g, ''))) return 'กรุณากรอกเบอร์โทรให้ถูกต้อง (เช่น 0812345678)'
  if (!form.address.trim()) return 'กรุณากรอกที่อยู่'
  if (!form.provinceCode) return 'กรุณาเลือกจังหวัด'
  if (!form.districtCode) return 'กรุณาเลือกอำเภอ/เขต'
  if (!form.subdistrictCode) return 'กรุณาเลือกตำบล/แขวง'
  if (!form.postalCode) return 'กรุณาเลือกรหัสไปรษณีย์'
  return null
}
async function save() {
  formError.value = missing() ?? ''
  if (formError.value || saving.value) return
  saving.value = true
  const payload = { ...form, label: form.label.trim() || 'ที่อยู่จัดส่ง', recipient: form.recipient.trim(), phone: form.phone.replace(/[\s-]/g, ''), address: form.address.trim() }
  try {
    if (editingId.value) await api.patch(`/customer/addresses/${editingId.value}`, payload, { headers: customerCsrfHeaders() })
    else await api.post('/customer/addresses', payload, { headers: customerCsrfHeaders() })
    open.value = false
    await load()
  } catch (cause) {
    formError.value = (cause as { response?: { data?: { error?: { message?: string } } } }).response?.data?.error?.message || 'บันทึกไม่สำเร็จ กรุณาลองใหม่'
  } finally { saving.value = false }
}
async function makeDefault(item: Address) {
  try { await api.patch(`/customer/addresses/${item.id}`, { ...item, isDefault: true }, { headers: customerCsrfHeaders() }); await load() } catch { error.value = 'ตั้งค่าเริ่มต้นไม่สำเร็จ' }
}
async function remove(item: Address) {
  if (!window.confirm(`ลบที่อยู่ "${item.label || item.recipient}"?`)) return
  try { await api.delete(`/customer/addresses/${item.id}`, { headers: customerCsrfHeaders() }); await load() } catch { error.value = 'ลบที่อยู่ไม่สำเร็จ' }
}

onMounted(() => { void load() })
</script>

<template>
  <section class="am">
    <div class="am-head">
      <div><p class="am-eyebrow">ADDRESS BOOK</p><h2>ที่อยู่จัดส่ง</h2><p class="am-sub">บันทึกไว้ใช้ตอนสั่งซื้อ สูงสุด 10 ที่อยู่</p></div>
      <button v-if="addresses.length < 10" type="button" class="am-add" @click="openForm()"><Plus :size="15" /> เพิ่มที่อยู่</button>
    </div>
    <p v-if="error" class="address-error">{{ error }}</p>
    <div v-if="loading" class="am-grid"><div v-for="n in 2" :key="n" class="am-skel"></div></div>
    <div v-else-if="addresses.length" class="am-grid">
      <article v-for="item in addresses" :key="item.id" class="am-card" :class="{ main: item.isDefault }">
        <header><span class="am-label"><MapPin :size="13" /> {{ item.label || 'ที่อยู่' }}</span><span v-if="item.isDefault" class="am-default"><Star :size="11" /> ค่าเริ่มต้น</span></header>
        <p class="am-name"><UserRound :size="14" /> {{ item.recipient }}</p>
        <p class="am-line"><Phone :size="14" /> {{ formatPhone(item.phone) }}</p>
        <p class="am-line"><Home :size="14" /> <span>{{ item.address }}<br /><small>{{ location(item) }}</small></span></p>
        <footer>
          <button v-if="!item.isDefault" type="button" @click="makeDefault(item)"><Star :size="13" /> ตั้งเป็นค่าเริ่มต้น</button>
          <span class="am-spacer"></span>
          <button type="button" aria-label="แก้ไข" @click="openForm(item)"><Pencil :size="13" /> แก้ไข</button>
          <button type="button" class="danger" aria-label="ลบ" @click="remove(item)"><Trash2 :size="13" /></button>
        </footer>
      </article>
    </div>
    <button v-else type="button" class="am-empty" @click="openForm()"><span><MapPin :size="18" /></span><strong>＋ เพิ่มที่อยู่แรก</strong><small>ครั้งหน้าสั่งซื้อได้เร็วขึ้น ไม่ต้องกรอกใหม่</small></button>

    <Transition name="am-fade">
      <div v-if="open" class="am-backdrop" @click.self="open = false">
        <form class="am-modal" novalidate @submit.prevent="save">
          <header><div><strong>{{ editingId ? 'แก้ไขที่อยู่' : 'เพิ่มที่อยู่ใหม่' }}</strong><small>ข้อมูลนี้ใช้สำหรับจัดส่งสินค้าเท่านั้น</small></div><button type="button" aria-label="ปิด" @click="open = false"><X :size="18" /></button></header>
          <div class="am-body">
            <div class="am-chips"><button v-for="label in labels" :key="label" type="button" :class="{ active: form.label === label }" @click="form.label = label">{{ label }}</button></div>
            <label><span>ชื่อ-นามสกุลผู้รับ *</span><input v-model="form.recipient" autocomplete="name" maxlength="160" /></label>
            <label><span>เบอร์โทรศัพท์ *</span><input v-model="form.phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="08x-xxx-xxxx" /></label>
            <label class="wide"><span>บ้านเลขที่ ถนน ซอย หมู่บ้าน *</span><input v-model="form.address" autocomplete="street-address" maxlength="500" /></label>
            <label><span>จังหวัด *</span><select v-model="form.provinceCode" @change="onProvince"><option value="">เลือกจังหวัด</option><option v-for="p in provinces" :key="p.code" :value="p.code">{{ p.nameTh }}</option></select></label>
            <label><span>อำเภอ / เขต *</span><select v-model="form.districtCode" :disabled="!form.provinceCode" @change="onDistrict"><option value="">เลือกอำเภอ / เขต</option><option v-for="d in districts" :key="d.code" :value="d.code">{{ d.nameTh }}</option></select></label>
            <label><span>ตำบล / แขวง *</span><select v-model="form.subdistrictCode" :disabled="!form.districtCode" @change="onSubdistrict"><option value="">เลือกตำบล / แขวง</option><option v-for="s in subdistricts" :key="s.code" :value="s.code">{{ s.nameTh }}</option></select></label>
            <label><span>รหัสไปรษณีย์ *</span><select v-model="form.postalCode" :disabled="!form.subdistrictCode"><option value="">เลือกรหัสไปรษณีย์</option><option v-for="pc in postcodes" :key="pc.postalCode" :value="pc.postalCode">{{ pc.postalCode }}</option></select></label>
            <label class="wide am-check"><input v-model="form.isDefault" type="checkbox" /> ตั้งเป็นที่อยู่เริ่มต้น</label>
            <p v-if="formError" class="address-error wide" role="alert">{{ formError }}</p>
          </div>
          <footer><button type="button" class="am-cancel" @click="open = false">ยกเลิก</button><button type="submit" class="am-save" :disabled="saving">{{ saving ? 'กำลังบันทึก…' : editingId ? 'บันทึกการแก้ไข' : 'บันทึกที่อยู่' }}</button></footer>
        </form>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
.am { padding: 22px; border-radius: 20px; background: #fff; border: 1px solid #f1e3b3; }
.am-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
.am-eyebrow { margin: 0; font-size: 11px; font-weight: 800; letter-spacing: .16em; color: #b17d00; }
.am-head h2 { margin: 2px 0; font-size: 20px; font-weight: 800; color: #332600; } .am-sub { margin: 0; font-size: 13px; color: #8a7642; }
.am-add { display: inline-flex; align-items: center; gap: 6px; height: 40px; padding: 0 16px; border: 1px solid #f5b400; border-radius: 10px; background: #fff8dc; color: #7a5600; font: inherit; font-weight: 700; cursor: pointer; } .am-add:hover { background: #fff1bf; }
.am-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.am-card { display: grid; gap: 6px; padding: 14px; border-radius: 14px; border: 1px solid #efe6cc; background: #fffdf7; }
.am-card.main { border-color: #f5b400; box-shadow: 0 0 0 3px rgba(245, 180, 0, .15); }
.am-card header { display: flex; align-items: center; justify-content: space-between; }
.am-label { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; font-weight: 800; color: #332600; }
.am-default { display: inline-flex; align-items: center; gap: 3px; padding: 2px 9px; border-radius: 999px; background: #332600; color: #f5b400; font-size: 11px; font-weight: 800; }
.am-name, .am-line { display: flex; gap: 8px; margin: 0; font-size: 14px; color: #4b4128; line-height: 1.5; } .am-name { font-weight: 700; color: #332600; }
.am-name :deep(svg), .am-line :deep(svg) { flex: 0 0 auto; margin-top: 3px; color: #b17d00; } .am-line small { color: #8a7642; }
.am-card footer { display: flex; align-items: center; gap: 6px; margin-top: 4px; padding-top: 10px; border-top: 1px dashed #efe6cc; }
.am-card footer button { display: inline-flex; align-items: center; gap: 4px; padding: 5px 11px; border: 1px solid #efe6cc; border-radius: 999px; background: #fff; color: #332600; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; }
.am-card footer button:hover { background: #fff8dc; border-color: #f5c842; } .am-card footer button.danger { color: #b91c1c; } .am-card footer button.danger:hover { background: #fff5f5; border-color: #fecaca; }
.am-spacer { flex: 1; }
.am-empty { display: grid; justify-items: center; gap: 4px; width: 100%; padding: 24px; border: 1.5px dashed #f5c842; border-radius: 14px; background: #fffdf5; color: #855e00; font: inherit; cursor: pointer; }
.am-empty span { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: #ffe28a; } .am-empty small { color: #8a7642; } .am-empty:hover { background: #fff6d6; }
.am-skel { height: 160px; border-radius: 14px; background: linear-gradient(90deg, #f6f0de 25%, #fbf7ec 50%, #f6f0de 75%); background-size: 200% 100%; animation: am-shimmer 1.2s infinite; }
@keyframes am-shimmer { to { background-position: -200% 0; } }
.am-backdrop { position: fixed; inset: 0; z-index: 70; display: grid; place-items: center; padding: 16px; background: rgba(0, 0, 0, .45); }
.am-modal { width: min(560px, 100%); max-height: 92vh; display: flex; flex-direction: column; border-radius: 18px; background: #fff; box-shadow: 0 20px 60px rgba(0, 0, 0, .25); }
.am-modal header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 18px; border-bottom: 1px solid #efe6cc; }
.am-modal header strong { display: block; font-size: 17px; color: #332600; } .am-modal header small { color: #8a7642; }
.am-modal header button { display: grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 50%; background: transparent; color: #8a7642; cursor: pointer; }
.am-body { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; padding: 16px 18px; overflow-y: auto; }
.am-body label { display: grid; gap: 5px; font-size: 13px; font-weight: 600; color: #4b4128; } .am-body .wide { grid-column: 1 / -1; }
.am-body input:not([type='checkbox']), .am-body select { min-height: 42px; padding: 0 12px; border: 1.5px solid #efe6cc; border-radius: 10px; background: #fffdf7; font: inherit; color: #332600; }
.am-body input:focus, .am-body select:focus { outline: none; border-color: #f5b400; box-shadow: 0 0 0 3px rgba(245, 180, 0, .28); }
.am-chips { grid-column: 1 / -1; display: flex; gap: 8px; }
.am-chips button { padding: 6px 14px; border: 1.5px solid #efe6cc; border-radius: 999px; background: #fff; font: inherit; font-size: 13px; font-weight: 700; color: #332600; cursor: pointer; }
.am-chips button.active { background: #332600; border-color: #332600; color: #f5b400; }
.am-check { display: flex !important; align-items: center; gap: 8px; cursor: pointer; }
.am-modal footer { display: flex; gap: 10px; padding: 12px 18px; border-top: 1px solid #efe6cc; }
.am-cancel, .am-save { min-height: 46px; padding: 0 20px; border-radius: 12px; font: inherit; font-weight: 700; cursor: pointer; }
.am-cancel { border: 1.5px solid #e6dcc0; background: #fff; color: #332600; } .am-save { flex: 1; border: 0; background: #332600; color: #fff6cc; } .am-save:disabled { opacity: .6; cursor: not-allowed; }
.am-fade-enter-active, .am-fade-leave-active { transition: opacity .2s; } .am-fade-enter-from, .am-fade-leave-to { opacity: 0; }
@media (max-width: 560px) { .am { padding: 16px; } .am-body { grid-template-columns: 1fr; } .am-backdrop { place-items: end center; padding: 0; } .am-modal { border-radius: 18px 18px 0 0; } }
@media (prefers-reduced-motion: reduce) { .am-skel { animation: none; } }
</style>

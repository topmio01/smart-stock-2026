<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { Building2, Copy, Pencil, Plus, QrCode, Star, Trash2 } from '@lucide/vue'
import { api, apiMessage } from '../services/api'
import type { ApiEnvelope } from '../types/api'
import { useAuthStore } from '../stores/auth'
import PageHeader from '../components/PageHeader.vue'

type AccountType = 'BANK' | 'PROMPTPAY'
interface PaymentAccount { id: number; accountType: AccountType; bankCode: string | null; bankName: string; accountName: string; accountNumber: string; branch: string | null; note: string | null; isActive: boolean; isDefault: boolean; sortOrder: number; updatedAt?: string }

// Common Thai banks for the picker; "อื่น ๆ" lets staff type any name.
const banks = [
  { code: 'KBANK', name: 'ธนาคารกสิกรไทย', color: '#138f2d' }, { code: 'SCB', name: 'ธนาคารไทยพาณิชย์', color: '#4e2e7f' },
  { code: 'BBL', name: 'ธนาคารกรุงเทพ', color: '#1e4598' }, { code: 'KTB', name: 'ธนาคารกรุงไทย', color: '#1ba5e1' },
  { code: 'BAY', name: 'ธนาคารกรุงศรีอยุธยา', color: '#fec43b' }, { code: 'TTB', name: 'ธนาคารทหารไทยธนชาต', color: '#0050f0' },
  { code: 'GSB', name: 'ธนาคารออมสิน', color: '#eb198d' }, { code: 'BAAC', name: 'ธ.ก.ส.', color: '#4b9b1d' },
  { code: 'KKP', name: 'ธนาคารเกียรตินาคินภัทร', color: '#635f98' }, { code: 'CIMBT', name: 'ธนาคารซีไอเอ็มบี ไทย', color: '#7e2f36' },
  { code: 'UOBT', name: 'ธนาคารยูโอบี', color: '#0b3979' }, { code: 'LHB', name: 'ธนาคารแลนด์ แอนด์ เฮ้าส์', color: '#6d6e71' },
  { code: 'OTHER', name: 'อื่น ๆ', color: '#8a7642' },
]
const bankColor = (account: PaymentAccount) => account.accountType === 'PROMPTPAY' ? '#113566' : banks.find((bank) => bank.code === account.bankCode)?.color ?? '#8a7642'

const auth = useAuthStore()
const canManage = computed(() => auth.hasPermission('payment-accounts.manage'))
const accounts = ref<PaymentAccount[]>([])
const loading = ref(false)
const saving = ref(false)
const drawerOpen = ref(false)
const editing = ref<PaymentAccount | null>(null)
const form = reactive({ accountType: 'BANK' as AccountType, bankCode: 'KBANK', bankName: 'ธนาคารกสิกรไทย', accountName: '', accountNumber: '', branch: '', note: '', isActive: true, isDefault: false })
const formError = ref('')

const activeCount = computed(() => accounts.value.filter((account) => account.isActive).length)

// Groups digits the way Thai banks print them, e.g. 123-4-56789-0.
function formatNumber(account: Pick<PaymentAccount, 'accountType' | 'accountNumber'>) {
  const d = account.accountNumber
  if (account.accountType === 'PROMPTPAY') return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : `${d.slice(0, 1)}-${d.slice(1, 5)}-${d.slice(5, 10)}-${d.slice(10, 12)}-${d.slice(12)}`
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 4)}-${d.slice(4, 9)}-${d.slice(9)}` : d
}

async function load() {
  loading.value = true
  try { accounts.value = (await api.get<ApiEnvelope<PaymentAccount[]>>('/payment-accounts')).data.data }
  catch (error) { message.error(apiMessage(error, 'โหลดบัญชีไม่สำเร็จ')) }
  finally { loading.value = false }
}

function openCreate() {
  editing.value = null; formError.value = ''
  Object.assign(form, { accountType: 'BANK', bankCode: 'KBANK', bankName: 'ธนาคารกสิกรไทย', accountName: '', accountNumber: '', branch: '', note: '', isActive: true, isDefault: accounts.value.length === 0 })
  drawerOpen.value = true
}
function openEdit(account: PaymentAccount) {
  editing.value = account; formError.value = ''
  Object.assign(form, { accountType: account.accountType, bankCode: account.bankCode || 'OTHER', bankName: account.bankName, accountName: account.accountName, accountNumber: formatNumber(account), branch: account.branch || '', note: account.note || '', isActive: account.isActive, isDefault: account.isDefault })
  drawerOpen.value = true
}
function pickBank(code: string) {
  form.bankCode = code
  const bank = banks.find((item) => item.code === code)
  if (bank && code !== 'OTHER') form.bankName = bank.name
  else if (code === 'OTHER' && banks.some((item) => item.name === form.bankName)) form.bankName = ''
}
function setType(type: AccountType) {
  form.accountType = type
  if (type === 'PROMPTPAY') { form.bankCode = ''; form.bankName = 'พร้อมเพย์' } else if (form.bankName === 'พร้อมเพย์') pickBank('KBANK')
}

function validate(): string | null {
  const digits = form.accountNumber.replace(/\D/g, '')
  if (form.accountType === 'BANK' && !form.bankName.trim()) return 'กรุณาเลือกหรือพิมพ์ชื่อธนาคาร'
  if (!form.accountName.trim()) return 'กรุณากรอกชื่อบัญชี'
  if (form.accountType === 'PROMPTPAY' ? ![10, 13].includes(digits.length) : digits.length < 10 || digits.length > 15) return form.accountType === 'PROMPTPAY' ? 'พร้อมเพย์ต้องเป็นเบอร์ 10 หลัก หรือเลขประจำตัว 13 หลัก' : 'เลขบัญชีต้องเป็นตัวเลข 10–15 หลัก'
  if (!form.isActive && form.isDefault) return 'บัญชีหลักต้องเปิดใช้งาน'
  return null
}

async function save() {
  formError.value = validate() ?? ''
  if (formError.value) return
  saving.value = true
  const payload = { ...form, bankCode: form.accountType === 'PROMPTPAY' ? null : form.bankCode, accountNumber: form.accountNumber.replace(/\D/g, '') }
  try {
    if (editing.value) await api.patch(`/payment-accounts/${editing.value.id}`, payload)
    else await api.post('/payment-accounts', payload)
    message.success(editing.value ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มบัญชีแล้ว')
    drawerOpen.value = false
    await load()
  } catch (error) { formError.value = apiMessage(error, 'บันทึกไม่สำเร็จ') }
  finally { saving.value = false }
}

async function toggleActive(account: PaymentAccount, value: boolean) {
  if (!value && account.isActive && activeCount.value <= 1) { message.warning('ต้องมีบัญชีที่เปิดใช้อย่างน้อย 1 บัญชี'); return }
  try { await api.patch(`/payment-accounts/${account.id}`, { isActive: value }); await load() }
  catch (error) { message.error(apiMessage(error, 'เปลี่ยนสถานะไม่สำเร็จ')) }
}
async function makeDefault(account: PaymentAccount) {
  try { await api.patch(`/payment-accounts/${account.id}`, { isDefault: true, isActive: true }); message.success('ตั้งเป็นบัญชีหลักแล้ว'); await load() }
  catch (error) { message.error(apiMessage(error, 'ตั้งบัญชีหลักไม่สำเร็จ')) }
}
async function remove(account: PaymentAccount) {
  try { await api.delete(`/payment-accounts/${account.id}`); message.success('ลบบัญชีแล้ว'); await load() }
  catch (error) { message.error(apiMessage(error, 'ลบไม่สำเร็จ')) }
}
async function copy(account: PaymentAccount) {
  try { await navigator.clipboard.writeText(account.accountNumber); message.success('คัดลอกเลขบัญชีแล้ว') } catch { message.error('คัดลอกไม่สำเร็จ') }
}

onMounted(() => { void load() })
</script>

<template>
  <div class="view-stack pa">
    <PageHeader title-key="paymentAccounts" subtitle-key="paymentAccountsSubtitle">
      <a-button v-if="canManage" type="primary" @click="openCreate"><Plus :size="16" /> เพิ่มบัญชี</a-button>
    </PageHeader>

    <a-alert v-if="!loading && activeCount === 0" type="error" show-icon message="ยังไม่มีบัญชีที่เปิดใช้งาน ลูกค้าจะไม่เห็นเลขบัญชีสำหรับโอนเงิน" />

    <section v-if="loading" class="pa-grid"><div v-for="n in 3" :key="n" class="pa-skel"></div></section>
    <section v-else-if="accounts.length" class="pa-grid">
      <article v-for="account in accounts" :key="account.id" class="pa-card" :class="{ inactive: !account.isActive, primary: account.isDefault }">
        <div class="pa-card-top">
          <span class="pa-logo" :style="{ background: bankColor(account) }"><QrCode v-if="account.accountType === 'PROMPTPAY'" :size="20" /><Building2 v-else :size="20" /></span>
          <div class="pa-bank"><strong>{{ account.bankName }}</strong><small>{{ account.accountType === 'PROMPTPAY' ? 'พร้อมเพย์' : (account.branch ? `สาขา ${account.branch}` : 'บัญชีธนาคาร') }}</small></div>
          <span v-if="account.isDefault" class="pa-badge pa-badge-main"><Star :size="12" /> บัญชีหลัก</span>
          <span v-else-if="!account.isActive" class="pa-badge">ปิดใช้งาน</span>
        </div>
        <button type="button" class="pa-number" :aria-label="`คัดลอก ${account.accountNumber}`" @click="copy(account)">{{ formatNumber(account) }} <Copy :size="14" /></button>
        <p class="pa-name">{{ account.accountName }}</p>
        <p v-if="account.note" class="pa-note">{{ account.note }}</p>
        <footer v-if="canManage" class="pa-actions">
          <label class="pa-switch"><a-switch size="small" :checked="account.isActive" @change="(value: boolean) => toggleActive(account, value)" /> แสดงให้ลูกค้า</label>
          <span class="pa-spacer"></span>
          <a-button v-if="!account.isDefault" size="small" @click="makeDefault(account)"><Star :size="13" /> ตั้งเป็นหลัก</a-button>
          <a-button size="small" aria-label="แก้ไข" @click="openEdit(account)"><Pencil :size="13" /></a-button>
          <a-popconfirm title="ลบบัญชีนี้?" ok-text="ลบ" cancel-text="ยกเลิก" :ok-button-props="{ danger: true }" @confirm="remove(account)"><a-button size="small" danger aria-label="ลบ"><Trash2 :size="13" /></a-button></a-popconfirm>
        </footer>
      </article>
    </section>
    <section v-else class="surface-card pa-empty"><Building2 :size="36" /><strong>ยังไม่มีบัญชีรับโอน</strong><span>เพิ่มบัญชีธนาคารหรือพร้อมเพย์ เพื่อให้ลูกค้าโอนเงินได้</span><a-button v-if="canManage" type="primary" @click="openCreate"><Plus :size="16" /> เพิ่มบัญชีแรก</a-button></section>

    <a-drawer v-model:open="drawerOpen" :title="editing ? 'แก้ไขบัญชี' : 'เพิ่มบัญชีรับโอน'" width="480">
      <a-form layout="vertical" @submit.prevent="save">
        <a-form-item label="ประเภท"><div class="pa-seg"><button type="button" :class="{ active: form.accountType === 'BANK' }" @click="setType('BANK')"><Building2 :size="15" /> บัญชีธนาคาร</button><button type="button" :class="{ active: form.accountType === 'PROMPTPAY' }" @click="setType('PROMPTPAY')"><QrCode :size="15" /> พร้อมเพย์</button></div></a-form-item>
        <template v-if="form.accountType === 'BANK'">
          <a-form-item label="ธนาคาร"><a-select :value="form.bankCode" show-search option-filter-prop="label" :options="banks.map((bank) => ({ value: bank.code, label: bank.name }))" @change="(value: string) => pickBank(value)" /></a-form-item>
          <a-form-item v-if="form.bankCode === 'OTHER'" label="ชื่อธนาคาร" required><a-input v-model:value="form.bankName" :maxlength="120" placeholder="พิมพ์ชื่อธนาคาร" /></a-form-item>
        </template>
        <a-form-item :label="form.accountType === 'PROMPTPAY' ? 'เบอร์โทร หรือเลขประจำตัว 13 หลัก' : 'เลขที่บัญชี'" required><a-input v-model:value="form.accountNumber" size="large" inputmode="numeric" :maxlength="20" :placeholder="form.accountType === 'PROMPTPAY' ? '08x-xxx-xxxx' : 'xxx-x-xxxxx-x'" class="pa-input-number" /></a-form-item>
        <a-form-item label="ชื่อบัญชี" required><a-input v-model:value="form.accountName" :maxlength="160" placeholder="ชื่อตามหน้าสมุดบัญชี" /></a-form-item>
        <a-form-item v-if="form.accountType === 'BANK'" label="สาขา (ไม่บังคับ)"><a-input v-model:value="form.branch" :maxlength="120" /></a-form-item>
        <a-form-item label="หมายเหตุถึงลูกค้า (ไม่บังคับ)"><a-input v-model:value="form.note" :maxlength="255" placeholder="เช่น โอนแล้วแนบสลิปภายใน 24 ชม." /></a-form-item>
        <div class="pa-toggles">
          <label><a-switch v-model:checked="form.isActive" /> แสดงให้ลูกค้าเห็น</label>
          <label><a-switch v-model:checked="form.isDefault" :disabled="!form.isActive" /> ตั้งเป็นบัญชีหลัก</label>
        </div>
        <div v-if="form.accountNumber && form.accountName" class="pa-preview"><small>ลูกค้าจะเห็นแบบนี้</small><strong>{{ form.accountType === 'PROMPTPAY' ? 'พร้อมเพย์' : form.bankName }} · {{ form.accountName }}</strong><b>{{ formatNumber({ accountType: form.accountType, accountNumber: form.accountNumber.replace(/\D/g, '') }) }}</b></div>
        <a-alert v-if="formError" type="error" show-icon :message="formError" style="margin-top: 12px" />
      </a-form>
      <template #footer><div class="pa-footer"><a-button @click="drawerOpen = false">ยกเลิก</a-button><a-button type="primary" :loading="saving" @click="save">{{ editing ? 'บันทึก' : 'เพิ่มบัญชี' }}</a-button></div></template>
    </a-drawer>
  </div>
</template>

<style scoped>
.pa-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; }
.pa-card { display: grid; gap: 8px; padding: 18px; border: 1px solid var(--adm-line, #efe6cc); border-radius: 18px; background: var(--surface, #fff); transition: box-shadow .15s, opacity .15s; }
.pa-card:hover { box-shadow: 0 10px 24px rgba(51, 38, 0, .08); }
.pa-card.primary { border-color: #f5b400; box-shadow: 0 0 0 3px rgba(245, 180, 0, .18); }
.pa-card.inactive { opacity: .6; }
.pa-card-top { display: flex; align-items: center; gap: 12px; }
.pa-logo { display: grid; place-items: center; flex: 0 0 auto; width: 42px; height: 42px; border-radius: 12px; color: #fff; }
.pa-bank { display: grid; min-width: 0; flex: 1; } .pa-bank strong { color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .pa-bank small { color: var(--muted); }
.pa-badge { display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 999px; background: #f3eedf; color: #6b5a2a; font-size: 12px; font-weight: 700; white-space: nowrap; }
.pa-badge-main { background: #332600; color: #f5b400; }
.pa-number { display: inline-flex; align-items: center; gap: 8px; justify-self: start; margin-top: 6px; padding: 0; border: 0; background: none; font: 800 22px/1.2 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: .04em; color: var(--ink); cursor: copy; }
.pa-number :deep(svg) { color: var(--muted); } .pa-number:hover :deep(svg) { color: #f5b400; }
.pa-name { margin: 0; font-weight: 600; color: var(--ink); } .pa-note { margin: 0; font-size: 12px; color: var(--muted); }
.pa-actions { display: flex; align-items: center; gap: 6px; margin-top: 6px; padding-top: 12px; border-top: 1px solid var(--adm-line, #efe6cc); }
.pa-switch { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); cursor: pointer; } .pa-spacer { flex: 1; }
.pa-empty { display: grid; justify-items: center; gap: 8px; padding: 48px 20px; text-align: center; color: var(--muted); } .pa-empty strong { color: var(--ink); font-size: 16px; }
.pa-skel { height: 190px; border-radius: 18px; background: linear-gradient(90deg, #f6f0de 25%, #fbf7ec 50%, #f6f0de 75%); background-size: 200% 100%; animation: pa-shimmer 1.2s infinite; }
@keyframes pa-shimmer { to { background-position: -200% 0; } }
.pa-seg { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 4px; border-radius: 12px; background: #f6f1e2; }
.pa-seg button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 38px; border: 0; border-radius: 9px; background: transparent; font: inherit; font-weight: 700; color: var(--muted); cursor: pointer; }
.pa-seg button.active { background: #332600; color: #f5b400; }
.pa-input-number :deep(input), .pa-input-number { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: .04em; }
.pa-toggles { display: grid; gap: 10px; margin: 4px 0 8px; } .pa-toggles label { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; }
.pa-preview { display: grid; gap: 2px; margin-top: 12px; padding: 14px; border-radius: 14px; background: #fff8dc; border: 1px dashed #f5c842; }
.pa-preview small { color: var(--muted); } .pa-preview strong { color: var(--ink); } .pa-preview b { font: 800 18px ui-monospace, Menlo, monospace; color: var(--ink); letter-spacing: .04em; }
.pa-footer { display: flex; justify-content: flex-end; gap: 8px; }
@media (prefers-reduced-motion: reduce) { .pa-skel { animation: none; } }
</style>

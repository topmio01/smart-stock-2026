<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Check, Clipboard, QrCode } from '@lucide/vue'
import { api } from '../services/api'
import type { ApiEnvelope } from '../types/api'

// Active transfer accounts from the admin "บัญชีรับโอน" master. Default account first.
interface PublicAccount { id: number; accountType: 'BANK' | 'PROMPTPAY'; bankName: string; accountName: string; accountNumber: string; branch: string | null; note: string | null; isDefault: boolean }
const accounts = ref<PublicAccount[]>([])
const loading = ref(true)
const copiedId = ref<number | null>(null)

function formatNumber(account: PublicAccount) {
  const d = account.accountNumber
  if (account.accountType === 'PROMPTPAY') return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 4)}-${d.slice(4, 9)}-${d.slice(9)}` : d
}
async function copy(account: PublicAccount) {
  try { await navigator.clipboard.writeText(account.accountNumber) } catch { /* the number is still visible */ }
  copiedId.value = account.id
  window.setTimeout(() => { if (copiedId.value === account.id) copiedId.value = null }, 1800)
}
onMounted(async () => {
  try { accounts.value = (await api.get<ApiEnvelope<PublicAccount[]>>('/store/payment-accounts')).data.data }
  catch { accounts.value = [] }
  finally { loading.value = false }
})
</script>

<template>
  <div class="pay-accounts">
    <p v-if="loading" class="pay-muted">กำลังโหลดเลขบัญชี…</p>
    <p v-else-if="!accounts.length" class="pay-muted">ร้านยังไม่ได้ตั้งค่าบัญชีรับโอน กรุณาติดต่อร้านค้า</p>
    <div v-for="account in accounts" :key="account.id" class="bank-account pay-account" :class="{ main: account.isDefault }">
      <span class="pay-meta"><strong><QrCode v-if="account.accountType === 'PROMPTPAY'" :size="14" /> {{ account.accountType === 'PROMPTPAY' ? 'พร้อมเพย์' : account.bankName }} · {{ account.accountName }}</strong><small v-if="account.branch || account.note">{{ [account.branch && `สาขา ${account.branch}`, account.note].filter(Boolean).join(' · ') }}</small></span>
      <b>{{ formatNumber(account) }}</b>
      <button type="button" @click="copy(account)"><Check v-if="copiedId === account.id" :size="14" /><Clipboard v-else :size="14" /> {{ copiedId === account.id ? 'คัดลอกแล้ว' : 'คัดลอก' }}</button>
    </div>
  </div>
</template>

<style scoped>
.pay-accounts { display: grid; gap: 8px; }
.pay-account { display: grid !important; grid-template-columns: 1fr auto; align-items: center; gap: 4px 12px; }
.pay-meta { display: grid; grid-column: 1 / -1; } .pay-meta strong { display: inline-flex; align-items: center; gap: 4px; } .pay-meta small { color: #8a7642; font-size: 12px; }
.pay-account b { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: .04em; font-size: 18px; }
.pay-account.main { outline: 2px solid #f5b400; outline-offset: -2px; }
.pay-muted { margin: 0; color: #8a7642; font-size: 13px; }
</style>

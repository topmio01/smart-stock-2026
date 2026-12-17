<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useCustomerAuthStore } from '../stores/customerAuth'

const auth = useCustomerAuthStore(); const router = useRouter(); const route = useRoute()
const phone = ref(''); const pin = ref(''); const error = ref('')
async function submit() { error.value = ''; try { await auth.login(phone.value, pin.value); await router.replace(String(route.query.redirect || '/store')) } catch (e) { error.value = e instanceof Error ? e.message : 'เข้าสู่ระบบไม่สำเร็จ' } }
</script>
<template>
  <main class="customer-auth-page"><form class="customer-auth-card" @submit.prevent="submit"><p class="store-kicker">JEFFB STORE</p><h1>เข้าสู่ระบบ</h1><p>ใช้เบอร์โทรศัพท์และ PIN 6 หลัก</p><p v-if="error" class="address-error">{{ error }}</p><label>เบอร์โทรศัพท์<input v-model="phone" type="tel" inputmode="tel" required autocomplete="tel" /></label><label>PIN 6 หลัก<input v-model="pin" type="password" inputmode="numeric" maxlength="6" pattern="\d{6}" required autocomplete="current-password" /></label><button class="detail-add-button" :disabled="auth.loading">เข้าสู่ระบบ</button><RouterLink :to="{ name: 'customer-register', query: { redirect: route.query.redirect } }">ยังไม่มีบัญชี? สมัครสมาชิก</RouterLink></form></main>
</template>

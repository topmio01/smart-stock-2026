<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronDown, Heart, Menu, Search, ShoppingBag, Sparkles, UserRound } from '@lucide/vue'
import { useStoreCart } from '../stores/storeCart'
import { useCustomerAuthStore } from '../stores/customerAuth'
import { useFavoritesStore } from '../stores/favorites'

// Shared storefront header: announcement bar, account menu, logo, nav, search and bag.
// The home page binds `search` to filter products; other pages send the query to the home page.
const props = withDefaults(defineProps<{ showSearch?: boolean; announcement?: string }>(), { showSearch: true, announcement: 'ส่ง EMS ทั่วประเทศ · ช้อปง่ายจาก JEFFB STORE' })
const search = defineModel<string>('search', { default: '' })
const cart = useStoreCart()
const customerAuth = useCustomerAuthStore()
const favorites = useFavoritesStore()
const router = useRouter()
const route = useRoute()
const accountMenuOpen = ref(false)
const isHome = () => route.path === '/'

// Public pages do not restore the customer session through the router guard, so the
// header restores it itself. Without this, a fresh page load looks logged out.
onMounted(() => { if (!customerAuth.initialized) void customerAuth.initialize() })

watch(accountMenuOpen, async (open) => {
  if (!open) return
  // Wait for the session check before deciding the customer is logged out.
  if (!customerAuth.initialized) await customerAuth.initialize()
  if (!customerAuth.isAuthenticated) {
    accountMenuOpen.value = false
    void router.push({ name: 'customer-login', query: { redirect: route.fullPath } })
  }
})
async function logoutCustomer() {
  accountMenuOpen.value = false
  if (customerAuth.isAuthenticated) await customerAuth.logout()
  favorites.resetForLogout()
  if (route.path.startsWith('/customer')) await router.replace('/')
}
function submitSearch() {
  if (isHome()) return
  void router.push({ path: '/', query: search.value.trim() ? { q: search.value.trim() } : {}, hash: '#shop' })
}
// In-app navigation keeps the SPA (and its state) alive instead of reloading the page.
const navTo = (hash: string) => ({ path: '/', hash })
void props
</script>

<template>
  <div class="store-announcement"><Sparkles :size="14" /> {{ announcement }}</div>
  <header class="store-header">
    <div class="store-account-menu-wrap">
      <button class="store-account-trigger" type="button" aria-label="เมนูบัญชี" :aria-expanded="accountMenuOpen" @click="accountMenuOpen = !accountMenuOpen"><UserRound :size="21" /><ChevronDown :size="14" /></button>
      <div v-if="accountMenuOpen" class="store-account-menu">
        <strong>{{ customerAuth.customer?.displayName || 'บัญชีของฉัน' }}</strong>
        <RouterLink to="/" @click="accountMenuOpen = false">หน้าหลัก</RouterLink>
        <RouterLink :to="customerAuth.isAuthenticated ? '/customer/account' : '/customer/login'" @click="accountMenuOpen = false">เข้าสู่ระบบและความปลอดภัย</RouterLink>
        <RouterLink :to="{ path: '/customer/account', hash: '#addresses' }" @click="accountMenuOpen = false">ที่อยู่จัดส่งสินค้า</RouterLink>
        <RouterLink to="/customer/account" @click="accountMenuOpen = false">คำสั่งซื้อ</RouterLink>
        <RouterLink to="/favorites" @click="accountMenuOpen = false">สินค้าที่ชื่นชอบ<span v-if="favorites.count" class="store-menu-count">{{ favorites.count }}</span></RouterLink>
        <RouterLink to="/" @click="accountMenuOpen = false">ประวัติการดูสินค้า</RouterLink>
        <RouterLink to="/" @click="accountMenuOpen = false">คะแนนสะสม</RouterLink>
        <RouterLink to="/" @click="accountMenuOpen = false">โปรโมชั่นสิทธิพิเศษ</RouterLink>
        <button v-if="customerAuth.isAuthenticated" type="button" @click="logoutCustomer">ออกจากระบบ</button>
      </div>
    </div>
    <button class="store-mobile-menu" aria-label="เปิดเมนู"><Menu :size="20" /></button>
    <RouterLink to="/" class="store-logo"><span class="store-logo-mark"><ShoppingBag :size="21" /></span><span>JEFFB <span class="store-logo-dot">STORE</span></span></RouterLink>
    <nav class="store-nav"><RouterLink :to="navTo('#new')">หน้าแรก</RouterLink><RouterLink :to="navTo('#shop')">สินค้า</RouterLink><RouterLink :to="navTo('#story')">เรื่องราวของเรา</RouterLink></nav>
    <div class="store-actions">
      <form v-if="showSearch" class="store-search" role="search" @submit.prevent="submitSearch"><Search :size="17" /><input v-model="search" placeholder="ค้นหาสินค้า" aria-label="ค้นหาสินค้า" /></form>
      <RouterLink to="/favorites" class="store-bag store-fav" aria-label="สินค้าที่ชื่นชอบ"><Heart :size="19" /><span v-if="favorites.count">{{ favorites.count }}</span></RouterLink><RouterLink to="/store/cart" class="store-bag" aria-label="ถุงสินค้า"><ShoppingBag :size="19" /><span>{{ cart.itemCount }}</span></RouterLink>
    </div>
  </header>
</template>

<style scoped>
.store-menu-count { float: right; min-width: 20px; padding: 0 6px; border-radius: 999px; background: #332600; color: #f5b400; font-size: 11px; font-weight: 800; text-align: center; }
.store-fav { margin-right: 2px; }
</style>

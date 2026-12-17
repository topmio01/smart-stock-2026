<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowRight, ChevronDown, Heart, Menu, Search, ShoppingBag, Sparkles, Truck, UserRound } from '@lucide/vue'
import { api } from '../services/api'
import type { ApiEnvelope, StoreProduct } from '../types/api'
import { useStoreCart } from '../stores/storeCart'
import { useCustomerAuthStore } from '../stores/customerAuth'

const products = ref<StoreProduct[]>([])
const search = ref('')
const loading = ref(true)
const cart = useStoreCart()
const customerAuth = useCustomerAuthStore()
const router = useRouter()
const accountMenuOpen = ref(false)
watch(accountMenuOpen, (open) => {
  if (open && !customerAuth.isAuthenticated) {
    accountMenuOpen.value = false
    void router.push({ name: 'customer-login', query: { redirect: '/store' } })
  }
})
async function logoutCustomer() {
  accountMenuOpen.value = false
  if (customerAuth.isAuthenticated) await customerAuth.logout()
}
const filteredProducts = computed(() => {
  const q = search.value.trim().toLowerCase()
  return q ? products.value.filter((item) => item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q)) : products.value
})
function tone(index: number) { return ['product-sun', 'product-sky', 'product-coral', 'product-mint'][index % 4] }
function money(value: string) { return `฿${Number(value).toLocaleString('th-TH')}` }
onMounted(async () => {
  try { const response = await api.get<ApiEnvelope<StoreProduct[]>>('/store/products'); products.value = response.data.data }
  finally { loading.value = false }
})
</script>

<template>
  <main class="storefront">
    <div class="store-announcement"><Sparkles :size="14" /> ส่ง EMS ทั่วประเทศ · ช้อปง่ายจาก JEFFB STORE</div>
    <header class="store-header">
      <div class="store-account-menu-wrap"><button class="store-account-trigger" type="button" aria-label="เมนูบัญชี" @click="accountMenuOpen = !accountMenuOpen"><UserRound :size="21" /><ChevronDown :size="14" /></button><div v-if="accountMenuOpen" class="store-account-menu"><strong>{{ customerAuth.customer?.displayName || 'bundit chatinunt' }}</strong><RouterLink to="/store" @click="accountMenuOpen = false">หน้าหลัก</RouterLink><RouterLink v-if="!customerAuth.isAuthenticated" to="/customer/login" @click="accountMenuOpen = false">เข้าสู่ระบบและความปลอดภัย</RouterLink><RouterLink v-else to="/customer/account" @click="accountMenuOpen = false">เข้าสู่ระบบและความปลอดภัย</RouterLink><RouterLink to="/customer/account" @click="accountMenuOpen = false">ที่อยู่จัดส่งสินค้า</RouterLink><RouterLink to="/customer/account" @click="accountMenuOpen = false">คำสั่งซื้อ</RouterLink><RouterLink to="/store" @click="accountMenuOpen = false">สินค้าที่ชื่นชอบ</RouterLink><RouterLink to="/store" @click="accountMenuOpen = false">ประวัติการดูสินค้า</RouterLink><RouterLink to="/store" @click="accountMenuOpen = false">คะแนนสะสม</RouterLink><RouterLink to="/store" @click="accountMenuOpen = false">โปรโมชั่นสิทธิพิเศษ</RouterLink><button v-if="customerAuth.isAuthenticated" type="button" @click="logoutCustomer">ออกจากระบบ</button></div></div>
      <button class="store-mobile-menu" aria-label="เปิดเมนู"><Menu :size="20" /></button>
      <RouterLink to="/store" class="store-logo"><span class="store-logo-mark"><ShoppingBag :size="21" /></span><span>JEFFB <span class="store-logo-dot">STORE</span></span></RouterLink>
      <nav class="store-nav"><a href="#new">หน้าแรก</a><a href="#shop">สินค้า</a><a href="#story">เรื่องราวของเรา</a></nav>
      <div class="store-actions"><label class="store-search"><Search :size="17" /><input v-model="search" placeholder="ค้นหาสินค้า" aria-label="ค้นหาสินค้า" /></label><RouterLink to="/store/cart" class="store-bag" aria-label="ถุงสินค้า"><ShoppingBag :size="19" /><span>{{ cart.itemCount }}</span></RouterLink></div>
    </header>
    <section class="store-hero" id="new"><div class="store-hero-copy"><p class="store-kicker"><Sparkles :size="15" /> made for good days</p><h1>เติมสีสัน<br /><em>ให้ทุกวัน</em>ของคุณ</h1><p class="store-hero-text">สินค้าคุณภาพดีที่คัดสรรมาให้ใช้ได้จริงและเติมความสุขให้ทุกวัน</p><a class="store-primary-button" href="#shop">เลือกชมสินค้า <ArrowRight :size="17" /></a><div class="store-hero-note"><Truck :size="16" /><span>จัดส่ง EMS ทั่วประเทศ<br /><small>ค่าส่ง 40 บาทต่อออเดอร์</small></span></div></div><div class="store-hero-art"><div class="sun-orb"></div><div class="hero-card hero-card-back"></div><div class="hero-card hero-card-front"><span>good<br />things</span><strong>01</strong></div></div></section>
    <section class="store-section store-products-section" id="shop"><div class="store-section-heading"><div><p class="store-kicker">carefully selected</p><h2>สินค้าที่กำลัง<br /><span>เป็นที่ชื่นชอบ</span></h2></div><span class="store-filter-link">{{ products.length }} รายการ</span></div><div v-if="loading" class="store-loading">กำลังโหลดสินค้าจริงจากระบบ…</div><div v-else-if="!filteredProducts.length" class="store-loading">ไม่พบสินค้าที่ค้นหา</div><div v-else class="store-product-grid"><RouterLink v-for="(product, index) in filteredProducts" :key="product.id" :to="{ name: 'store-product', params: { slug: product.sku } }" class="store-product-card"><div class="product-visual" :class="tone(index)"><span class="product-heart" aria-hidden="true"><Heart :size="16" /></span><div class="product-object"><span></span></div></div><div class="product-info"><small>{{ product.categoryName || 'JEFFB STORE' }}</small><h3>{{ product.name }}</h3><div class="product-price"><strong>{{ money(product.sellingPrice) }}</strong><small v-if="Number(product.availableStock) <= 0" class="out-stock">สินค้าหมด</small></div></div></RouterLink></div></section>
    <section class="store-story" id="story"><div class="story-sticker">GOOD<br />MOOD<br /><span>ONLY</span></div><div><p class="store-kicker">our little story</p><h2>ของที่ดี<br />ทำให้รู้สึกดี</h2><p>เราเลือกสินค้าที่ใช้งานได้จริงและทำให้ทุกวันมีสีสันขึ้นอีกนิด</p></div></section>
    <footer class="store-footer"><RouterLink to="/store" class="store-logo"><span class="store-logo-mark"><ShoppingBag :size="18" /></span><span>JEFFB <span class="store-logo-dot">STORE</span></span></RouterLink><span>made for good days · JEFFB STORE © 2026</span></footer>
  </main>
</template>


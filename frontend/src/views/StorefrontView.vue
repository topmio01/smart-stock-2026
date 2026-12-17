<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import StoreHeader from '../components/StoreHeader.vue'
import { ArrowRight, Heart, ShoppingBag, Sparkles, Truck } from '@lucide/vue'
import { api } from '../services/api'
import type { ApiEnvelope, StoreProduct } from '../types/api'

const products = ref<StoreProduct[]>([])
const search = ref('')
const loading = ref(true)
const route = useRoute()
// Searches started from the shared header on another page arrive as ?q=.
watch(() => route.query.q, (q) => { if (typeof q === 'string') search.value = q }, { immediate: true })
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

// Cards fall back to the colour tile when a product has no photo or it fails to load.
const brokenImages = ref<Set<string>>(new Set())
function markBroken(url: string) { brokenImages.value = new Set([...brokenImages.value, url]) }
</script>

<template>
  <main class="storefront">
    <StoreHeader v-model:search="search" />
    <section class="store-hero" id="new"><div class="store-hero-copy"><p class="store-kicker"><Sparkles :size="15" /> made for good days</p><h1>เติมสีสัน<br /><em>ให้ทุกวัน</em>ของคุณ</h1><p class="store-hero-text">สินค้าคุณภาพดีที่คัดสรรมาให้ใช้ได้จริงและเติมความสุขให้ทุกวัน</p><a class="store-primary-button" href="#shop">เลือกชมสินค้า <ArrowRight :size="17" /></a><div class="store-hero-note"><Truck :size="16" /><span>จัดส่ง EMS ทั่วประเทศ<br /><small>ค่าส่ง 40 บาทต่อออเดอร์</small></span></div></div><div class="store-hero-art"><div class="sun-orb"></div><div class="hero-card hero-card-back"></div><div class="hero-card hero-card-front"><span>good<br />things</span><strong>01</strong></div></div></section>
    <section class="store-section store-products-section" id="shop"><div class="store-section-heading"><div><p class="store-kicker">carefully selected</p><h2>สินค้าที่กำลัง<br /><span>เป็นที่ชื่นชอบ</span></h2></div><span class="store-filter-link">{{ products.length }} รายการ</span></div><div v-if="loading" class="store-loading">กำลังโหลดสินค้าจริงจากระบบ…</div><div v-else-if="!filteredProducts.length" class="store-loading">ไม่พบสินค้าที่ค้นหา</div><div v-else class="store-product-grid"><RouterLink v-for="(product, index) in filteredProducts" :key="product.id" :to="{ name: 'store-product', params: { slug: product.sku } }" class="store-product-card"><div class="product-visual" :class="product.imageUrl && !brokenImages.has(product.imageUrl) ? 'has-photo' : tone(index)"><img v-if="product.imageUrl && !brokenImages.has(product.imageUrl)" class="product-photo" :src="product.imageUrl" :alt="product.name" loading="lazy" decoding="async" @error="markBroken(product.imageUrl)" /><div v-else class="product-object"><span></span></div><span class="product-heart" aria-hidden="true"><Heart :size="16" /></span><span v-if="Number(product.availableStock) > 0 && Number(product.availableStock) <= 5" class="product-low">ใกล้หมด</span></div><div class="product-info"><small>{{ product.categoryName || 'JEFFB STORE' }}</small><h3>{{ product.name }}</h3><div class="product-price"><strong>{{ money(product.sellingPrice) }}</strong><small v-if="Number(product.availableStock) <= 0" class="out-stock">สินค้าหมด</small></div></div></RouterLink></div></section>
    <section class="store-story" id="story"><div class="story-sticker">GOOD<br />MOOD<br /><span>ONLY</span></div><div><p class="store-kicker">our little story</p><h2>ของที่ดี<br />ทำให้รู้สึกดี</h2><p>เราเลือกสินค้าที่ใช้งานได้จริงและทำให้ทุกวันมีสีสันขึ้นอีกนิด</p></div></section>
    <footer class="store-footer"><RouterLink to="/" class="store-logo"><span class="store-logo-mark"><ShoppingBag :size="18" /></span><span>JEFFB <span class="store-logo-dot">STORE</span></span></RouterLink><span>made for good days · JEFFB STORE © 2026</span></footer>
  </main>
</template>

<style scoped>
.product-visual { position: relative; overflow: hidden; }
.product-visual.has-photo { background: #fff; border: 1px solid #ebe6d9; }
.product-photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 8%; transition: transform .35s ease; }
.store-product-card:hover .product-photo { transform: scale(1.05); }
.product-visual .product-heart { z-index: 1; }
.product-low { position: absolute; left: 12px; bottom: 12px; z-index: 1; padding: 4px 10px; border-radius: 999px; background: #fff; color: #b45309; font-size: 11px; font-weight: 700; box-shadow: 0 3px 10px rgba(0,0,0,.08); }
@media (prefers-reduced-motion: reduce) { .product-photo { transition: none; } .store-product-card:hover .product-photo { transform: none; } }
</style>

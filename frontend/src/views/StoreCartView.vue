<script setup lang="ts">
import { money } from '../utils/money'
import { onMounted, ref } from 'vue'
import StoreThumb from '../components/StoreThumb.vue'
import StoreHeader from '../components/StoreHeader.vue'
import BackButton from '../components/BackButton.vue'
import { ArrowRight, Minus, Plus, ShieldCheck, ShoppingBag, Sparkles, Trash2, Truck } from '@lucide/vue'
import { api } from '../services/api'
import type { ApiEnvelope, StoreProduct } from '../types/api'
import { SHIPPING_FEE, useStoreCart } from '../stores/storeCart'
const cart = useStoreCart()


// Empty bag: suggest a few in-stock products so the customer has somewhere to go next.
const suggestions = ref<StoreProduct[]>([])
const suggestionsLoading = ref(false)
const tones = ['product-sun', 'product-sky', 'product-coral', 'product-mint']
onMounted(async () => {
  if (cart.items.length) return
  suggestionsLoading.value = true
  try {
    const response = await api.get<ApiEnvelope<StoreProduct[]>>('/store/products')
    suggestions.value = response.data.data.filter((product) => Number(product.availableStock) > 0).slice(0, 4)
  } catch { suggestions.value = [] } finally { suggestionsLoading.value = false }
})
</script>
<template>
  <main class="storefront store-cart-page"><StoreHeader :show-search="false" />
  <div class="page-backbar"><BackButton fallback="/" /><RouterLink to="/#shop" class="page-backbar-link">เลือกซื้อสินค้าต่อ <ArrowRight :size="15" /></RouterLink></div>
  <div class="store-cart-wrap"><p class="store-kicker">your shopping bag</p><h1>ถุงสินค้าของคุณ</h1><div v-if="!cart.items.length" class="empty-bag">
    <section class="empty-bag-hero">
      <div class="empty-bag-art" aria-hidden="true"><span class="empty-bag-ring"></span><span class="empty-bag-icon"><ShoppingBag :size="44" /></span><span class="empty-bag-spark"><Sparkles :size="18" /></span></div>
      <h2>ถุงของคุณยังว่างอยู่</h2>
      <p>ลองเลือกไอเทมที่ชอบ แล้วกดเพิ่มลงถุงได้เลย</p>
      <div class="empty-bag-actions">
        <RouterLink to="/#shop" class="store-primary-button">เลือกชมสินค้า <ArrowRight :size="16" /></RouterLink>
        <RouterLink to="/customer/account" class="empty-bag-secondary">ดูคำสั่งซื้อของฉัน</RouterLink>
      </div>
      <ul class="empty-bag-perks">
        <li><Truck :size="16" /> ส่ง EMS ทั่วไทย {{ SHIPPING_FEE }} บาท</li>
        <li><ShieldCheck :size="16" /> โอนแล้วแนบสลิป ทีมงานตรวจให้</li>
      </ul>
    </section>
    <section v-if="suggestionsLoading || suggestions.length" class="empty-bag-suggest" aria-label="สินค้าแนะนำ">
      <div class="empty-bag-suggest-head"><h3>สินค้าแนะนำสำหรับคุณ</h3><RouterLink to="/#shop">ดูทั้งหมด <ArrowRight :size="14" /></RouterLink></div>
      <div class="empty-bag-grid">
        <template v-if="suggestionsLoading"><div v-for="n in 4" :key="n" class="empty-bag-skel"></div></template>
        <RouterLink v-for="(product, index) in suggestions" v-else :key="product.id" :to="{ name: 'store-product', params: { slug: product.sku } }" class="empty-bag-card">
          <StoreThumb :src="product.imageUrl" :alt="product.name" :tone="tones[index % tones.length]" :size="132" class="empty-bag-thumb" />
          <small>{{ product.categoryName || 'JEFFB STORE' }}</small>
          <strong>{{ product.name }}</strong>
          <span>{{ money(product.sellingPrice) }}</span>
        </RouterLink>
      </div>
    </section>
  </div>
  <div v-else class="cart-layout"><section class="cart-items"><article v-for="item in cart.items" :key="cart.cartKey(item)" class="cart-item"><RouterLink :to="{ name: 'store-product', params: { slug: item.slug } }" class="cart-item-thumb" :aria-label="item.name"><StoreThumb :src="item.imageUrl" :alt="item.name" :tone="item.tone" :size="104" /></RouterLink><div class="cart-item-copy"><small>JEFFB STORE</small><h2>{{ item.name }}</h2><small v-if="item.color || item.size">ตัวเลือก: {{ item.color }}{{ item.color && item.size ? ' / ' : '' }}{{ item.size }}</small><strong>{{ money(item.price) }}</strong><div class="cart-item-controls"><div class="quantity-control"><button @click="cart.update(cart.cartKey(item), item.quantity - 1)"><Minus :size="14" /></button><span>{{ item.quantity }}</span><button @click="cart.update(cart.cartKey(item), item.quantity + 1)"><Plus :size="14" /></button></div><button class="cart-remove" @click="cart.remove(cart.cartKey(item))"><Trash2 :size="14" /> ลบ</button></div></div></article></section>
  <aside class="cart-summary"><h2>สรุปคำสั่งซื้อ</h2><div><span>ยอดสินค้า</span><strong>{{ money(cart.subtotal) }}</strong></div><div><span class="shipping-label"><Truck :size="14" /> EMS</span><strong>{{ money(cart.shipping) }}</strong></div><hr /><div class="cart-total"><span>ยอดรวม</span><strong>{{ money(cart.total) }}</strong></div><RouterLink to="/store/checkout" class="detail-add-button cart-checkout-button">ดำเนินการจัดส่ง <ArrowRight :size="16" /></RouterLink><small class="cart-secure-note">จัดส่ง EMS ทั่วประเทศ ค่าส่ง 40 บาทต่อออเดอร์</small></aside></div></div></main>
</template>

<style scoped>
.empty-bag { display: grid; gap: 40px; margin-top: 12px; }
.empty-bag-hero { display: grid; justify-items: center; text-align: center; padding: 48px 24px 40px; border-radius: 28px; background: linear-gradient(180deg, #fff6d0 0%, #fffaf0 100%); border: 1px solid var(--store-line, #f1e3b3); }
.empty-bag-art { position: relative; width: 132px; height: 132px; display: grid; place-items: center; margin-bottom: 18px; }
.empty-bag-ring { position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle, #ffe28a 0%, #ffe28a 55%, transparent 56%); animation: empty-bag-pulse 2.8s ease-in-out infinite; }
.empty-bag-icon { position: relative; display: grid; place-items: center; width: 92px; height: 92px; border-radius: 28px; background: var(--store-ink, #332600); color: var(--store-accent, #f5b400); box-shadow: 0 14px 30px rgba(51, 38, 0, .22); transform: rotate(-6deg); }
.empty-bag-spark { position: absolute; top: 8px; right: 6px; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; background: #fff; color: var(--store-accent, #f5b400); box-shadow: 0 4px 12px rgba(0, 0, 0, .08); }
.empty-bag-hero h2 { margin: 0; font-size: clamp(22px, 3vw, 28px); font-weight: 800; color: var(--store-ink, #332600); }
.empty-bag-hero > p { margin: 8px 0 24px; max-width: 360px; font-size: 15px; color: var(--store-muted, #8a7642); }
.empty-bag-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
.empty-bag-secondary { display: inline-flex; align-items: center; min-height: 50px; padding: 0 22px; border: 1.5px solid var(--store-ink, #332600); border-radius: var(--store-radius, 12px); color: var(--store-ink, #332600); font-size: 15px; font-weight: 700; text-decoration: none; transition: background .15s, color .15s; }
.empty-bag-secondary:hover { background: var(--store-ink, #332600); color: var(--store-on-ink, #fff6cc); }
.empty-bag-perks { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px 20px; margin: 26px 0 0; padding: 0; list-style: none; font-size: 13px; color: var(--store-muted, #8a7642); }
.empty-bag-perks li { display: inline-flex; align-items: center; gap: 6px; }
.empty-bag-perks :deep(svg) { color: var(--store-accent, #f5b400); }
.empty-bag-suggest-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
.empty-bag-suggest-head h3 { margin: 0; font-size: 18px; font-weight: 800; color: var(--store-ink, #332600); }
.empty-bag-suggest-head a { display: inline-flex; align-items: center; gap: 4px; color: var(--store-ink, #332600); font-size: 14px; font-weight: 700; text-decoration: none; }
.empty-bag-suggest-head a:hover { color: var(--store-muted, #8a7642); }
.empty-bag-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.empty-bag-card { display: grid; gap: 4px; padding: 10px 10px 14px; border-radius: 18px; background: #fff; border: 1px solid #f6eccc; color: var(--store-ink, #332600); text-decoration: none; transition: transform .2s, box-shadow .2s; }
.empty-bag-card:hover { transform: translateY(-3px); box-shadow: 0 14px 30px rgba(51, 38, 0, .1); }
.empty-bag-card :deep(.empty-bag-thumb) { width: 100% !important; height: auto !important; aspect-ratio: 1 / 1; border-radius: 12px; margin-bottom: 8px; }
.empty-bag-card small { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--store-muted, #8a7642); }
.empty-bag-card strong { font-size: 14px; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 2.7em; }
.empty-bag-card span { font-size: 16px; font-weight: 800; }
.empty-bag-skel { aspect-ratio: 3 / 4; border-radius: 18px; background: linear-gradient(90deg, #f6f0de 25%, #fbf7ec 50%, #f6f0de 75%); background-size: 200% 100%; animation: empty-bag-shimmer 1.2s infinite; }
@keyframes empty-bag-pulse { 0%, 100% { transform: scale(1); opacity: .9; } 50% { transform: scale(1.06); opacity: 1; } }
@keyframes empty-bag-shimmer { to { background-position: -200% 0; } }
@media (max-width: 900px) { .empty-bag-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 520px) { .empty-bag-hero { padding: 36px 18px 30px; border-radius: 22px; } .empty-bag-actions { flex-direction: column; width: 100%; } .empty-bag-actions > * { justify-content: center; } }
@media (prefers-reduced-motion: reduce) { .empty-bag-ring, .empty-bag-skel { animation: none; } .empty-bag-card, .empty-bag-card:hover { transition: none; transform: none; } }
.page-backbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; max-width: 1180px; margin: 0 auto; padding: 16px 24px 0; }
.page-backbar-link { display: inline-flex; align-items: center; gap: 6px; color: #332600; font-weight: 700; text-decoration: none; } .page-backbar-link:hover { color: #8a7642; }
@media (max-width: 520px) { .page-backbar { padding: 12px 16px 0; } }
</style>

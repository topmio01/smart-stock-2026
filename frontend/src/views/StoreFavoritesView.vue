<script setup lang="ts">
import { money } from '../utils/money'
import { computed, onMounted, ref } from 'vue'
import { ArrowRight, Heart, Plus, ShoppingBag, Trash2 } from '@lucide/vue'
import { api } from '../services/api'
import type { ApiEnvelope, StoreProduct } from '../types/api'
import StoreHeader from '../components/StoreHeader.vue'
import ProductOptionSheet from '../components/ProductOptionSheet.vue'
import { useFavoritesStore } from '../stores/favorites'
import { useCustomerAuthStore } from '../stores/customerAuth'
import { useStoreCart } from '../stores/storeCart'
import { flyToCart } from '../utils/flyToCart'

const favorites = useFavoritesStore()
const auth = useCustomerAuthStore()
const cart = useStoreCart()
const products = ref<StoreProduct[]>([])
const loading = ref(true)
const sheetProduct = ref<StoreProduct | null>(null)
const tones = ['product-sun', 'product-sky', 'product-coral', 'product-mint']


// Show favourites in the order they were liked; fall back to the grid order.
const items = computed(() => {
  const order = [...favorites.ids]
  return products.value.filter((product) => favorites.has(product.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
})
const inStock = (product: StoreProduct) => Number(product.availableStock) > 0
const isSimple = (product: StoreProduct) => (product.variants ?? []).length <= 1
const options = (product: StoreProduct) => {
  const colors = new Set((product.variants ?? []).map((v) => v.color).filter(Boolean)).size
  const sizes = new Set((product.variants ?? []).map((v) => v.size).filter(Boolean)).size
  return [colors && `${colors} สี`, sizes && `${sizes} Size`].filter(Boolean).join(' · ')
}

function addToCart(product: StoreProduct, index: number, event: MouseEvent) {
  if (!isSimple(product)) { sheetProduct.value = product; return }
  const variant = (product.variants ?? []).find((v) => Number(v.availableStock ?? 0) > 0) ?? product.variants?.[0]
  if (!variant) return
  const price = Number(variant.sellingPrice ?? product.sellingPrice)
  cart.add({ slug: product.sku, variantId: variant.variantId ?? variant.id, name: product.name, price, priceLabel: money(price), tone: tones[index % 4]!, color: variant.color ?? undefined, size: variant.size ?? undefined, imageUrl: product.imageUrl ?? null }, 1)
  flyToCart((event.currentTarget as HTMLElement).closest('.fav-card')?.querySelector('.fav-media') ?? null, product.imageUrl ?? null)
}

onMounted(async () => {
  try {
    await favorites.sync()
    products.value = (await api.get<ApiEnvelope<StoreProduct[]>>('/store/products')).data.data
  } catch { products.value = [] } finally { loading.value = false }
})
</script>

<template>
  <main class="storefront fav-page">
    <StoreHeader :show-search="false" />
    <div class="fav-wrap">
      <header class="fav-head">
        <div><p class="store-kicker">your favourites</p><h1>สินค้าที่ชื่นชอบ</h1><p class="fav-sub">{{ loading ? 'กำลังโหลด…' : `${items.length} รายการ` }}</p></div>
        <RouterLink v-if="items.length" to="/#shop" class="fav-link">เลือกซื้อสินค้าเพิ่ม <ArrowRight :size="15" /></RouterLink>
      </header>
      <p v-if="!auth.isAuthenticated && !loading" class="fav-note"><Heart :size="14" /> รายการนี้เก็บไว้ในเครื่องนี้เท่านั้น <RouterLink :to="{ name: 'customer-login', query: { redirect: '/favorites' } }">เข้าสู่ระบบ</RouterLink> เพื่อบันทึกไว้ในบัญชีและเปิดดูได้ทุกเครื่อง</p>

      <section v-if="loading" class="fav-grid"><div v-for="n in 4" :key="n" class="fav-skel"></div></section>

      <section v-else-if="items.length" class="fav-grid">
        <article v-for="(product, index) in items" :key="product.id" class="fav-card" :class="{ out: !inStock(product) }">
          <RouterLink :to="{ name: 'store-product', params: { slug: product.sku } }" class="fav-media" :class="product.imageUrl ? 'has-photo' : tones[index % 4]">
            <img v-if="product.imageUrl" :src="product.imageUrl" :alt="product.name" loading="lazy" />
            <ShoppingBag v-else :size="34" />
            <span v-if="!inStock(product)" class="fav-out">สินค้าหมด</span>
          </RouterLink>
          <button type="button" class="fav-remove" :aria-label="`เอา ${product.name} ออกจากรายการโปรด`" title="เอาออกจากรายการโปรด" @click="favorites.toggle(product.id)"><Heart :size="16" /></button>
          <div class="fav-info">
            <small>{{ product.categoryName || 'JEFFB STORE' }}</small>
            <RouterLink :to="{ name: 'store-product', params: { slug: product.sku } }" class="fav-name">{{ product.name }}</RouterLink>
            <span v-if="options(product)" class="fav-opts">{{ options(product) }}</span>
            <strong>{{ money(product.sellingPrice) }}</strong>
            <div class="fav-actions">
              <button type="button" class="fav-add" :disabled="!inStock(product)" @click="addToCart(product, index, $event)"><Plus :size="15" /> {{ !inStock(product) ? 'สินค้าหมด' : isSimple(product) ? 'เพิ่มลงตะกร้า' : 'เลือกตัวเลือก' }}</button>
              <button type="button" class="fav-trash" aria-label="ลบ" @click="favorites.toggle(product.id)"><Trash2 :size="15" /></button>
            </div>
          </div>
        </article>
      </section>

      <section v-else class="fav-empty">
        <div class="fav-empty-art" aria-hidden="true"><span class="fav-empty-ring"></span><span class="fav-empty-icon"><Heart :size="40" /></span></div>
        <h2>ยังไม่มีสินค้าที่ชื่นชอบ</h2>
        <p>กดรูปหัวใจ ♡ บนสินค้าที่ถูกใจ แล้วกลับมาดูได้ที่นี่</p>
        <RouterLink to="/#shop" class="store-primary-button">เลือกชมสินค้า <ArrowRight :size="16" /></RouterLink>
      </section>
    </div>
    <ProductOptionSheet :product="sheetProduct" :open="!!sheetProduct" mode="cart" @close="sheetProduct = null" />
  </main>
</template>

<style scoped>
.fav-wrap { max-width: 1180px; margin: 0 auto; padding: 24px 24px 56px; }
.fav-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
.fav-head h1 { margin: 4px 0 2px; font-size: clamp(24px, 3vw, 32px); font-weight: 800; color: var(--store-ink, #332600); }
.fav-sub { margin: 0; color: var(--store-muted, #8a7642); }
.fav-link { display: inline-flex; align-items: center; gap: 6px; color: var(--store-ink, #332600); font-weight: 700; text-decoration: none; }
.fav-note { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 18px; padding: 10px 14px; border-radius: 12px; background: #fff8dc; color: #7a5600; font-size: 13px; }
.fav-note a { color: var(--store-ink, #332600); font-weight: 700; }
.fav-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 18px; }
.fav-card { position: relative; display: flex; flex-direction: column; overflow: hidden; border-radius: 18px; border: 1px solid #f1e8cd; background: #fff; transition: box-shadow .2s, transform .2s; }
.fav-card:hover { transform: translateY(-3px); box-shadow: 0 16px 34px rgba(51, 38, 0, .1); }
.fav-media { position: relative; display: grid; place-items: center; aspect-ratio: 1 / 1; color: rgba(51, 38, 0, .55); }
.fav-media.has-photo { background: #fdfbf5; border-bottom: 1px solid #f4ecd6; }
.fav-media img { width: 100%; height: 100%; object-fit: contain; padding: 10%; }
.fav-card.out .fav-media img { filter: grayscale(.6); opacity: .7; }
.fav-out { position: absolute; inset: auto 10px 10px; padding: 6px; border-radius: 10px; background: rgba(255, 255, 255, .9); color: #b91c1c; font-size: 12px; font-weight: 800; text-align: center; }
.product-sun { background: linear-gradient(150deg, #ffe58a, #ffc93c); } .product-sky { background: linear-gradient(150deg, #cfe8ff, #8cc4ff); }
.product-coral { background: linear-gradient(150deg, #ffd3c4, #ff9b7d); } .product-mint { background: linear-gradient(150deg, #d4f5e4, #8edcb4); }
.fav-remove { position: absolute; top: 10px; right: 10px; display: grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 50%; background: rgba(255, 255, 255, .94); color: #e11d48; cursor: pointer; box-shadow: 0 3px 10px rgba(0, 0, 0, .08); }
.fav-remove :deep(svg) { fill: currentColor; } .fav-remove:hover { transform: scale(1.08); }
.fav-info { display: flex; flex-direction: column; gap: 4px; flex: 1; padding: 14px; }
.fav-info small { font-size: 11px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #a08a4c; }
.fav-name { font-size: 15px; font-weight: 700; line-height: 1.4; color: var(--store-ink, #332600); text-decoration: none; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 2.8em; }
.fav-opts { font-size: 12px; color: #8a7642; }
.fav-info > strong { font-size: 18px; font-weight: 800; color: var(--store-ink, #332600); }
.fav-actions { display: flex; gap: 8px; margin-top: auto; padding-top: 8px; }
.fav-add { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 40px; border: 1px solid #f5b400; border-radius: 10px; background: #fff8dc; color: #7a5600; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.fav-add:hover:not(:disabled) { background: #fff1bf; } .fav-add:disabled { background: #f1eee6; border-color: #e6e0cf; color: #a39673; cursor: not-allowed; }
.fav-trash { display: grid; place-items: center; width: 40px; height: 40px; border: 1px solid #efe6cc; border-radius: 10px; background: #fff; color: #8a7642; cursor: pointer; }
.fav-trash:hover { color: #b91c1c; border-color: #fecaca; background: #fff5f5; }
.fav-skel { aspect-ratio: 3 / 4; border-radius: 18px; background: linear-gradient(90deg, #f6f0de 25%, #fbf7ec 50%, #f6f0de 75%); background-size: 200% 100%; animation: fav-shimmer 1.2s infinite; }
@keyframes fav-shimmer { to { background-position: -200% 0; } }
.fav-empty { display: grid; justify-items: center; gap: 6px; padding: 56px 20px; text-align: center; border-radius: 28px; background: linear-gradient(180deg, #fff6d0 0%, #fffaf0 100%); border: 1px solid #f1e3b3; }
.fav-empty-art { position: relative; width: 120px; height: 120px; display: grid; place-items: center; margin-bottom: 10px; }
.fav-empty-ring { position: absolute; inset: 0; border-radius: 50%; background: radial-gradient(circle, #ffd5de 0%, #ffd5de 55%, transparent 56%); animation: fav-pulse 2.8s ease-in-out infinite; }
.fav-empty-icon { position: relative; display: grid; place-items: center; width: 84px; height: 84px; border-radius: 26px; background: #332600; color: #fb7185; box-shadow: 0 12px 26px rgba(51, 38, 0, .22); transform: rotate(-6deg); }
.fav-empty h2 { margin: 0; font-size: 24px; font-weight: 800; color: #332600; } .fav-empty p { margin: 0 0 16px; color: #8a7642; }
@keyframes fav-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.06); } }
@media (max-width: 520px) { .fav-wrap { padding: 16px 14px 40px; } .fav-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; } .fav-info { padding: 10px; } .fav-name { font-size: 13px; } .fav-add span, .fav-add { font-size: 12px; } }
@media (prefers-reduced-motion: reduce) { .fav-skel, .fav-empty-ring { animation: none; } .fav-card:hover { transform: none; } }
</style>

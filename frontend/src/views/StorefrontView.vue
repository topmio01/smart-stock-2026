<script setup lang="ts">
import { money } from '../utils/money'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import StoreHeader from '../components/StoreHeader.vue'
import { useStoreCart } from '../stores/storeCart'
import { useFavoritesStore } from '../stores/favorites'
import { flyToCart } from '../utils/flyToCart'
import ProductOptionSheet from '../components/ProductOptionSheet.vue'
import { ArrowRight, Check, Heart, Plus, ShoppingBag, Sparkles, Truck } from '@lucide/vue'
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

onMounted(async () => {
  try { const response = await api.get<ApiEnvelope<StoreProduct[]>>('/store/products'); products.value = response.data.data }
  finally { loading.value = false }
})

// Cards fall back to the colour tile when a product has no photo or it fails to load.
const brokenImages = ref<Set<string>>(new Set())
function markBroken(url: string) { brokenImages.value = new Set([...brokenImages.value, url]) }

// Quick add from the product grid. Products with one variant go straight into the cart
// (with the fly-to-cart animation); products with colours or sizes open the product page
// so the customer can choose, like Shopee's grid.
const cart = useStoreCart()
const router = useRouter()
const justAdded = ref<number | null>(null)
// Products with colours or sizes open the option sheet instead of the product page.
const sheetProduct = ref<StoreProduct | null>(null)
const sheetTone = ref('product-sun')
const sellableVariants = (product: StoreProduct) => (product.variants ?? []).filter((variant) => Number(variant.availableStock ?? 0) > 0)
const isSimple = (product: StoreProduct) => (product.variants ?? []).length <= 1
const quickAddLabel = (product: StoreProduct) => isSimple(product) ? `เพิ่ม ${product.name} ลงตะกร้า` : `เลือกตัวเลือกแล้วเพิ่ม ${product.name} ลงตะกร้า`
function quickAdd(product: StoreProduct, index: number, event: MouseEvent) {
  if (!isSimple(product)) { sheetProduct.value = product; sheetTone.value = tone(index); return }
  const variant = sellableVariants(product)[0] ?? product.variants?.[0]
  if (!variant) { void router.push({ name: 'store-product', params: { slug: product.sku } }); return }
  const price = Number(variant.sellingPrice ?? product.sellingPrice)
  cart.add({ slug: product.sku, variantId: variant.variantId ?? variant.id, name: product.name, price, priceLabel: money(String(price)), tone: tone(index), color: variant.color ?? undefined, size: variant.size ?? undefined, imageUrl: product.imageUrl ?? null }, 1)
  const card = (event.currentTarget as HTMLElement | null)?.closest('.store-product-card')
  flyToCart(card?.querySelector('.product-photo, .product-visual') ?? null, product.imageUrl ?? null)
  justAdded.value = product.id
  window.setTimeout(() => { if (justAdded.value === product.id) justAdded.value = null }, 1500)
}

// Card helpers: option summary text, "from" price, a hover photo, likes and a "new" badge.
// Hearts use the shared wishlist (saved to the account when logged in).
const favorites = useFavoritesStore()
const liked = computed(() => favorites.ids)
function toggleLike(id: number) { void favorites.toggle(id) }
onMounted(() => { void favorites.sync() })
const swatches = (product: StoreProduct) => [...new Set((product.variants ?? []).map((v) => v.color).filter((c): c is string => !!c))]
const sizesOf = (product: StoreProduct) => [...new Set((product.variants ?? []).map((v) => v.size).filter((x): x is string => !!x))]
const optionsTitle = (product: StoreProduct) => [swatches(product).length ? `สี: ${swatches(product).join(', ')}` : '', sizesOf(product).length ? `Size: ${sizesOf(product).join(', ')}` : ''].filter(Boolean).join(' · ')
const prices = (product: StoreProduct) => (product.variants?.length ? product.variants.map((v) => Number(v.sellingPrice ?? product.sellingPrice)) : [Number(product.sellingPrice)])
const minPrice = (product: StoreProduct) => Math.min(...prices(product))
const hasPriceRange = (product: StoreProduct) => new Set(prices(product)).size > 1
const secondImage = (product: StoreProduct) => (product.images ?? []).filter((img) => img.url !== product.imageUrl && !brokenImages.value.has(img.url))[0]?.url ?? null
// The API returns newest first; mark the first few as new.
const isNew = (index: number) => index < 4 && !search.value
</script>

<template>
  <main class="storefront">
    <StoreHeader v-model:search="search" />
    <section class="store-hero" id="new"><div class="store-hero-copy"><p class="store-kicker"><Sparkles :size="15" /> made for good days</p><h1>เติมสีสัน<br /><em>ให้ทุกวัน</em>ของคุณ</h1><p class="store-hero-text">สินค้าคุณภาพดีที่คัดสรรมาให้ใช้ได้จริงและเติมความสุขให้ทุกวัน</p><a class="store-primary-button" href="#shop">เลือกชมสินค้า <ArrowRight :size="17" /></a><div class="store-hero-note"><Truck :size="16" /><span>จัดส่ง EMS ทั่วประเทศ<br /><small>ค่าส่ง 40 บาทต่อออเดอร์</small></span></div></div><div class="store-hero-art"><div class="sun-orb"></div><div class="hero-card hero-card-back"></div><div class="hero-card hero-card-front"><span>good<br />things</span><strong>01</strong></div></div></section>
    <section class="store-section store-products-section" id="shop"><div class="store-section-heading"><div><p class="store-kicker">carefully selected</p><h2>สินค้าที่กำลัง<br /><span>เป็นที่ชื่นชอบ</span></h2></div><span class="store-filter-link">{{ products.length }} รายการ</span></div><div v-if="loading" class="store-loading">กำลังโหลดสินค้าจริงจากระบบ…</div><div v-else-if="!filteredProducts.length" class="store-loading">ไม่พบสินค้าที่ค้นหา</div><div v-else class="store-product-grid"><RouterLink v-for="(product, index) in filteredProducts" :key="product.id" :to="{ name: 'store-product', params: { slug: product.sku } }" class="store-product-card pc" :class="{ 'pc-out': Number(product.availableStock) <= 0 }">
          <div class="product-visual pc-media" :class="product.imageUrl && !brokenImages.has(product.imageUrl) ? 'has-photo' : tone(index)">
            <img v-if="product.imageUrl && !brokenImages.has(product.imageUrl)" class="product-photo" :src="product.imageUrl" :alt="product.name" loading="lazy" decoding="async" @error="markBroken(product.imageUrl)" />
            <img v-if="secondImage(product)" class="pc-photo-alt" :src="secondImage(product)!" alt="" loading="lazy" decoding="async" aria-hidden="true" />
            <div v-if="!product.imageUrl || brokenImages.has(product.imageUrl)" class="product-object"><span></span></div>
            <div class="pc-badges">
              <span v-if="isNew(index)" class="pc-badge pc-badge-new">ใหม่</span>
              <span v-if="Number(product.availableStock) > 0 && Number(product.availableStock) <= 5" class="pc-badge pc-badge-low">เหลือ {{ Number(product.availableStock) }} ชิ้น</span>
            </div>
            <button type="button" class="pc-like" :class="{ liked: liked.has(product.id) }" :aria-pressed="liked.has(product.id)" aria-label="บันทึกเป็นรายการโปรด" @click.prevent.stop="toggleLike(product.id)"><Heart :size="16" /></button>
            <span v-if="Number(product.availableStock) <= 0" class="pc-soldout">สินค้าหมด</span>
            <button v-else type="button" class="pc-quick" :class="{ done: justAdded === product.id }" :aria-label="quickAddLabel(product)" @click.prevent.stop="quickAdd(product, index, $event)">
              <Check v-if="justAdded === product.id" :size="16" /><ShoppingBag v-else :size="16" />
              <span>{{ justAdded === product.id ? 'เพิ่มแล้ว' : isSimple(product) ? 'เพิ่มลงตะกร้า' : 'เลือกตัวเลือก' }}</span>
            </button>
          </div>
          <div class="product-info pc-info">
            <small class="pc-cat">{{ product.categoryName || 'JEFFB STORE' }}</small>
            <h3 class="pc-name">{{ product.name }}</h3>
            <p v-if="swatches(product).length || sizesOf(product).length" class="pc-options" :title="optionsTitle(product)">
              <span v-if="swatches(product).length">{{ swatches(product).length }} สี<template v-if="swatches(product).length <= 3">: {{ swatches(product).join(', ') }}</template></span>
              <span v-if="sizesOf(product).length">{{ sizesOf(product).length }} Size</span>
            </p>
            <div class="pc-foot">
              <span class="pc-price"><small v-if="hasPriceRange(product)">เริ่ม</small><strong>{{ money(String(minPrice(product))) }}</strong></span>
              <button v-if="Number(product.availableStock) > 0" type="button" class="product-quick-add pc-plus" :class="{ done: justAdded === product.id }" :aria-label="quickAddLabel(product)" @click.prevent.stop="quickAdd(product, index, $event)"><Check v-if="justAdded === product.id" :size="16" /><Plus v-else :size="16" /></button>
            </div>
          </div>
        </RouterLink></div></section>
    <section class="store-story" id="story"><div class="story-sticker">GOOD<br />MOOD<br /><span>ONLY</span></div><div><p class="store-kicker">our little story</p><h2>ของที่ดี<br />ทำให้รู้สึกดี</h2><p>เราเลือกสินค้าที่ใช้งานได้จริงและทำให้ทุกวันมีสีสันขึ้นอีกนิด</p></div></section>
    <footer class="store-footer"><RouterLink to="/" class="store-logo"><span class="store-logo-mark"><ShoppingBag :size="18" /></span><span>JEFFB <span class="store-logo-dot">STORE</span></span></RouterLink><span>made for good days · JEFFB STORE © 2026</span></footer>
    <ProductOptionSheet :product="sheetProduct" :open="!!sheetProduct" :tone="sheetTone" mode="cart" @close="sheetProduct = null" />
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
.product-price { position: relative; padding-right: 44px; min-height: 36px; }
.product-quick-add { position: absolute; right: 0; top: 50%; transform: translateY(-50%); display: grid; place-items: center; width: 36px; height: 36px; border: 0; border-radius: 50%; background: #332600; color: #f5b400; cursor: pointer; box-shadow: 0 4px 12px rgba(51, 38, 0, .22); transition: transform .15s, background .2s; }
.product-quick-add:hover { transform: translateY(-50%) scale(1.08); background: #4a3800; }
.product-quick-add:active { transform: translateY(-50%) scale(.94); }
.product-quick-add:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(245, 180, 0, .5); }
.product-quick-add.done { background: #15803d; color: #fff; }
.product-price .out-stock { margin-left: auto; }
@media (prefers-reduced-motion: reduce) { .product-quick-add, .product-quick-add:hover { transition: none; transform: translateY(-50%); } }

/* Product card */
.pc { position: relative; display: flex; flex-direction: column; padding: 0 !important; overflow: hidden; border-radius: 18px !important; background: #fff; border: 1px solid #f1e8cd !important; }
.pc:hover { border-color: #ead9a4 !important; }
.pc-media { position: relative; height: auto !important; aspect-ratio: 1 / 1; border-radius: 0 !important; overflow: hidden; }
.pc-media.has-photo { border: 0 !important; border-bottom: 1px solid #f4ecd6 !important; background: #fdfbf5 !important; }
.pc-media .product-photo { padding: 10% !important; transition: transform .45s cubic-bezier(.2, .7, .2, 1), opacity .3s ease; }
.pc-photo-alt { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 10%; opacity: 0; transition: opacity .35s ease, transform .45s cubic-bezier(.2, .7, .2, 1); transform: scale(1.04); }
.pc:hover .pc-photo-alt { opacity: 1; transform: scale(1); }
.pc:hover .pc-media .product-photo { transform: scale(1.06); }
.pc:hover .pc-photo-alt ~ * { z-index: 2; }
.pc-media:has(.pc-photo-alt) .product-photo { will-change: opacity; }
.pc:hover .pc-media:has(.pc-photo-alt) .product-photo { opacity: 0; }

.pc-badges { position: absolute; top: 10px; left: 10px; z-index: 2; display: grid; gap: 6px; justify-items: start; }
.pc-badge { padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 800; letter-spacing: .02em; box-shadow: 0 3px 10px rgba(0, 0, 0, .08); }
.pc-badge-new { background: #332600; color: #f5b400; }
.pc-badge-low { background: #fff; color: #b45309; }

.pc-like { position: absolute; top: 10px; right: 10px; z-index: 2; display: grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 50%; background: rgba(255, 255, 255, .94); color: #332600; cursor: pointer; box-shadow: 0 3px 10px rgba(0, 0, 0, .08); transition: transform .15s, color .15s; }
.pc-like:hover { transform: scale(1.08); } .pc-like.liked { color: #e11d48; } .pc-like.liked :deep(svg) { fill: currentColor; }
.pc .product-heart { display: none; }

.pc-quick { position: absolute; left: 10px; right: 10px; bottom: 10px; z-index: 2; display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 42px; border: 0; border-radius: 12px; background: rgba(51, 38, 0, .94); color: #fff6cc; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; backdrop-filter: blur(4px); opacity: 0; transform: translateY(10px); transition: opacity .2s, transform .2s, background .2s; }
.pc-quick :deep(svg) { color: #f5b400; }
.pc:hover .pc-quick, .pc-quick:focus-visible, .pc-quick.done { opacity: 1; transform: translateY(0); }
.pc-quick:hover { background: #4a3800; } .pc-quick.done { background: #15803d; color: #fff; } .pc-quick.done :deep(svg) { color: #fff; }
.pc-quick:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(245, 180, 0, .5); }
.pc-soldout { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; background: rgba(255, 255, 255, .55); color: #7f1d1d; font-weight: 800; letter-spacing: .04em; }
.pc-out .product-photo { filter: grayscale(.6); opacity: .7; }

.pc-info { display: flex; flex-direction: column; gap: 6px; flex: 1; padding: 14px 14px 14px !important; }
.pc-cat { font-size: 11px !important; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: #a08a4c !important; }
.pc-name { margin: 0 !important; font-size: 15px !important; font-weight: 700 !important; line-height: 1.4 !important; color: #332600; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 2.8em; }
.pc-options { display: flex; flex-wrap: wrap; gap: 4px 10px; margin: 0; font-size: 12px; color: #8a7642; line-height: 1.4; overflow: hidden; max-height: 1.4em; }
.pc-options span + span::before { content: '·'; margin-right: 10px; color: #c9b98a; }
.pc-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: auto; padding-top: 4px; }
.pc-price { display: inline-flex; align-items: baseline; gap: 4px; color: #332600; }
.pc-price small { font-size: 12px; color: #8a7642; } .pc-price strong { font-size: 18px; font-weight: 800; }
.pc-plus { position: static !important; transform: none !important; width: 34px !important; height: 34px !important; }
.pc .product-price { display: none; }

/* Desktop shows the slide-up button on hover; touch screens keep the round + button */
@media (hover: hover) { .pc-plus { display: none !important; } }
@media (hover: none) { .pc-quick { display: none; } }
@media (max-width: 520px) {
  .pc { border-radius: 14px !important; } .pc-info { padding: 10px !important; gap: 4px; }
  .pc-name { font-size: 13px !important; } .pc-price strong { font-size: 16px; }
  .pc-badge { padding: 3px 8px; font-size: 10px; } .pc-like { width: 30px; height: 30px; }
}
@media (prefers-reduced-motion: reduce) { .pc-media .product-photo, .pc-photo-alt, .pc-quick, .pc-like { transition: none; } .pc:hover .pc-media .product-photo { transform: none; } }
</style>

<script setup lang="ts">
import { lineTotal, money, moneyRange } from '../utils/money'
import { computed, onMounted, ref, watch } from 'vue'
import { ArrowLeft, Check, ChevronRight, Heart, Minus, PackageCheck, Plus, RotateCcw, ShieldCheck, ShoppingBag, ShoppingCart, Truck } from '@lucide/vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../services/api'
import type { ApiEnvelope, ProductVariant, StoreProduct } from '../types/api'
import { flyToCart } from '../utils/flyToCart'
import ProductOptionSheet from '../components/ProductOptionSheet.vue'
import { useFavoritesStore } from '../stores/favorites'
import { MAX_LINE_QUANTITY, SHIPPING_FEE, useStoreCart } from '../stores/storeCart'

const route = useRoute(); const router = useRouter(); const cart = useStoreCart()
const product = ref<StoreProduct | null>(null); const loading = ref(true); const notFound = ref(false)
const quantity = ref(1);  const added = ref(false)
const selectedColor = ref<string | null>(null); const selectedSize = ref<string | null>(null)
const activeTab = ref<'detail' | 'shipping'>('detail')
const activeImage = ref(0); const failedImages = ref<Set<string>>(new Set())
// Picking a colour shows that colour's photos first, then photos shared by all colours.
// Photos tagged with a different colour are hidden. Without a colour, show everything.
const images = computed(() => {
  const all = (product.value?.images ?? []).filter((image) => !failedImages.value.has(image.url))
  const color = selectedColor.value
  if (!color) return all
  const matched = all.filter((image) => image.color === color)
  const shared = all.filter((image) => !image.color)
  const result = [...matched, ...shared]
  return result.length ? result : all
})
const currentImage = computed(() => images.value[Math.min(activeImage.value, images.value.length - 1)] ?? null)
function markFailed(url: string) { failedImages.value = new Set([...failedImages.value, url]); activeImage.value = 0 }
function stepImage(delta: number) { if (images.value.length > 1) activeImage.value = (activeImage.value + delta + images.value.length) % images.value.length }

// Heart on the product page uses the shared wishlist.
const favorites = useFavoritesStore()
const liked = computed(() => !!product.value && favorites.has(product.value.id))
onMounted(() => { void favorites.sync() })
const tone = computed(() => ['tone-sun', 'tone-sky', 'tone-coral', 'tone-mint'][Number(product.value?.id || 0) % 4])

const variants = computed<ProductVariant[]>(() => product.value?.variants ?? [])
const stockOf = (variant: ProductVariant) => Math.max(0, Math.floor(Number(variant.availableStock ?? 0)))

// Colors and sizes are chosen separately, then matched to one variant.
const colors = computed(() => [...new Set(variants.value.map((v) => v.color).filter((c): c is string => !!c))])
const sizes = computed(() => [...new Set(variants.value.map((v) => v.size).filter((s): s is string => !!s))])
const hasOptions = computed(() => colors.value.length > 0 || sizes.value.length > 0)
const optionAvailable = (color: string | null, size: string | null) => variants.value.some((v) => (color === null || v.color === color) && (size === null || v.size === size) && stockOf(v) > 0)

const selectedVariant = computed<ProductVariant | null>(() => {
  if (!variants.value.length) return null
  if (!hasOptions.value) return variants.value[0] ?? null
  if (colors.value.length && !selectedColor.value) return null
  if (sizes.value.length && !selectedSize.value) return null
  return variants.value.find((v) => (v.color ?? null) === (colors.value.length ? selectedColor.value : null) && (v.size ?? null) === (sizes.value.length ? selectedSize.value : null)) ?? null
})
const stock = computed(() => selectedVariant.value ? stockOf(selectedVariant.value) : Math.max(0, Math.floor(Number(product.value?.availableStock ?? 0))))
const maxQuantity = computed(() => Math.max(1, Math.min(stock.value, MAX_LINE_QUANTITY)))
const price = computed(() => selectedVariant.value?.sellingPrice ?? product.value?.sellingPrice ?? '0')
const priceRange = computed(() => {
  const prices = variants.value.map((v) => Number(v.sellingPrice ?? product.value?.sellingPrice ?? 0))
  if (prices.length < 2 || new Set(prices.map((p) => Math.round(p * 100))).size < 2) return null
  return moneyRange(prices)
})
const stockState = computed(() => stock.value <= 0 ? { label: 'สินค้าหมด', cls: 'is-out' } : stock.value <= 5 ? { label: `เหลือเพียง ${stock.value} ชิ้น`, cls: 'is-low' } : { label: 'มีสินค้าพร้อมส่ง', cls: 'is-in' })
const needsSelection = computed(() => hasOptions.value && !selectedVariant.value)
const canBuy = computed(() => !!selectedVariant.value && stock.value > 0)
const buttonLabel = computed(() => needsSelection.value ? 'กรุณาเลือกตัวเลือก' : stock.value <= 0 ? 'สินค้าหมด' : added.value ? 'เพิ่มลงตะกร้าแล้ว' : 'เพิ่มลงตะกร้า')

watch(maxQuantity, (max) => { if (quantity.value > max) quantity.value = max })
watch([selectedColor, selectedSize], () => { quantity.value = 1; added.value = false; tried.value = false })
watch(selectedColor, () => { activeImage.value = 0 })

function pickColor(color: string) { selectedColor.value = selectedColor.value === color ? null : color; if (selectedSize.value && !optionAvailable(selectedColor.value, selectedSize.value)) selectedSize.value = null }
function pickSize(size: string) { if (!optionAvailable(selectedColor.value, size)) return; selectedSize.value = selectedSize.value === size ? null : size }

const tried = ref(false)
const flyKey = ref(0)
function clampQuantity() { quantity.value = Math.min(maxQuantity.value, Math.max(1, Math.floor(Number(quantity.value) || 1))) }
// Like Shopee: pressing a buy button before choosing options highlights the options
// instead of doing nothing. Buy now adds the item and goes straight to the cart.
function onAdd(buyNow: boolean) {
  if (needsSelection.value) {
    tried.value = true
    document.querySelector('.pd-option')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    return
  }
  clampQuantity()
  addToCart(buyNow)
  if (!buyNow) flyKey.value += 1
}
// Mobile bottom sheet: the shared Shopee-style picker used on the home page too.
const sheetOpen = ref(false)
const sheetMode = ref<'cart' | 'buy'>('cart')
function openSheet(mode: 'cart' | 'buy') { sheetMode.value = mode; sheetOpen.value = true }
// Keep the page in step with what was chosen in the sheet.
function onSheetAdded(value: { color: string | null; size: string | null }) {
  selectedColor.value = value.color; selectedSize.value = value.size
  if (sheetMode.value === 'cart') { added.value = true; window.setTimeout(() => { added.value = false }, 1800) }
}
function addToCart(goToCart = false) {
  if (!product.value || !selectedVariant.value || !canBuy.value) return
  cart.add({ slug: product.value.sku, variantId: selectedVariant.value.variantId ?? selectedVariant.value.id, name: product.value.name, price: Number(price.value), priceLabel: money(price.value), tone: tone.value, color: selectedVariant.value.color ?? undefined, size: selectedVariant.value.size ?? undefined, imageUrl: images.value[0]?.url ?? null }, quantity.value)
  if (goToCart) { void router.push('/store/cart'); return }
  // Fly from the main photo (or the colour tile) to the header bag.
  flyToCart(document.querySelector('.pd-photo') ?? document.querySelector('.pd-visual'), images.value[0]?.url ?? null)
  added.value = true
  window.setTimeout(() => { added.value = false }, 1800)
}

onMounted(async () => {
  try {
    const response = await api.get<ApiEnvelope<StoreProduct>>(`/store/products/${encodeURIComponent(String(route.params.slug))}`)
    product.value = response.data.data
    // Preselect when there is only one choice, so the buyer does not have to.
    if (colors.value.length === 1) selectedColor.value = colors.value[0] ?? null
    if (sizes.value.length === 1) selectedSize.value = sizes.value[0] ?? null
    document.title = `${product.value.name} · JEFFB STORE`
  } catch { notFound.value = true } finally { loading.value = false }
})
</script>

<template>
  <main class="storefront pd-page">
    <div class="store-announcement"><Truck :size="14" /> จัดส่ง EMS ทั่วประเทศ · ค่าส่ง {{ SHIPPING_FEE }} บาทต่อออเดอร์</div>
    <header class="store-header">
      <RouterLink to="/" class="store-logo"><span class="store-logo-mark"><ShoppingBag :size="21" /></span><span>JEFFB <span class="store-logo-dot">STORE</span></span></RouterLink>
      <nav class="store-nav"><RouterLink to="/#shop">สินค้า</RouterLink><RouterLink to="/#story">เรื่องราวของเรา</RouterLink></nav>
      <div class="store-actions"><RouterLink to="/store/cart" class="store-bag" aria-label="ตะกร้าสินค้า"><ShoppingBag :size="19" /><span>{{ cart.itemCount }}</span></RouterLink></div>
    </header>

    <div v-if="loading" class="pd-wrap pd-grid" aria-busy="true">
      <div class="pd-skel pd-skel-visual"></div>
      <div><div class="pd-skel" style="width: 30%; height: 14px"></div><div class="pd-skel" style="width: 80%; height: 36px; margin-top: 14px"></div><div class="pd-skel" style="width: 40%; height: 30px; margin-top: 18px"></div><div class="pd-skel" style="height: 90px; margin-top: 24px"></div></div>
    </div>

    <div v-else-if="notFound || !product" class="pd-empty">
      <PackageCheck :size="40" /><h2>ไม่พบสินค้านี้</h2><p>สินค้าอาจหมดหรือถูกนำออกจากร้านแล้ว</p>
      <RouterLink to="/" class="store-primary-button"><ArrowLeft :size="16" /> กลับไปหน้าร้าน</RouterLink>
    </div>

    <div v-else class="pd-wrap">
      <nav class="pd-crumbs" aria-label="breadcrumb"><RouterLink to="/">หน้าแรก</RouterLink><ChevronRight :size="13" /><RouterLink to="/#shop">{{ product.categoryName || 'สินค้า' }}</RouterLink><ChevronRight :size="13" /><span>{{ product.name }}</span></nav>

      <section class="pd-grid">
        <div class="pd-gallery">
          <div class="pd-visual" :class="currentImage ? 'has-photo' : tone">
            <template v-if="currentImage">
              <img :key="currentImage.url" class="pd-photo" :src="currentImage.url" :alt="`${product.name} รูปที่ ${activeImage + 1}`" decoding="async" @error="markFailed(currentImage.url)" />
              <template v-if="images.length > 1">
                <button type="button" class="pd-nav pd-nav-prev" aria-label="รูปก่อนหน้า" @click="stepImage(-1)"><ChevronRight :size="18" style="transform: rotate(180deg)" /></button>
                <button type="button" class="pd-nav pd-nav-next" aria-label="รูปถัดไป" @click="stepImage(1)"><ChevronRight :size="18" /></button>
                <span class="pd-count">{{ activeImage + 1 }} / {{ images.length }}</span>
              </template>
            </template>
            <template v-else>
              <span class="pd-shape pd-shape-a"></span><span class="pd-shape pd-shape-b"></span>
              <span class="pd-visual-label">JEFFB<br />STORE</span>
            </template>
            <span v-if="stock > 0 && stock <= 5" class="pd-ribbon">ใกล้หมด</span>
            <span v-else-if="stock <= 0" class="pd-ribbon pd-ribbon-out">หมด</span>
          </div>
          <div v-if="images.length > 1" class="pd-thumbs" role="tablist" aria-label="รูปสินค้า">
            <button v-for="(image, index) in images" :key="image.url" type="button" class="pd-thumb" :class="{ active: index === activeImage }" :aria-selected="index === activeImage" :aria-label="`ดูรูปที่ ${index + 1}`" @click="activeImage = index"><img :src="image.url" alt="" loading="lazy" @error="markFailed(image.url)" /></button>
          </div>
        </div>

        <div class="pd-info">
          <p class="pd-kicker">{{ product.categoryName || 'JEFFB STORE' }}</p>
          <h1 class="pd-title">{{ product.name }}</h1>
          <p class="pd-sku">SKU {{ selectedVariant?.sku || product.sku }}</p>

          <div class="pd-price-row">
            <strong class="pd-price">{{ selectedVariant || !priceRange ? money(price) : priceRange }}</strong>
            <span class="pd-stock" :class="stockState.cls"><span class="pd-dot"></span>{{ selectedVariant || !hasOptions ? stockState.label : 'เลือกตัวเลือกเพื่อดูสต็อก' }}</span>
          </div>

          <div v-if="colors.length" class="pd-option" :class="{ 'pd-option-warn': tried && colors.length && !selectedColor }">
            <div class="pd-option-head"><strong>สี</strong><span>{{ selectedColor || 'ยังไม่ได้เลือก' }}</span></div>
            <div class="pd-chips">
              <button v-for="color in colors" :key="color" type="button" class="pd-chip" :class="{ active: selectedColor === color, muted: !optionAvailable(color, selectedSize) }" :aria-pressed="selectedColor === color" @click="pickColor(color)">{{ color }}</button>
            </div>
          </div>

          <div v-if="sizes.length" class="pd-option" :class="{ 'pd-option-warn': tried && sizes.length && !selectedSize }">
            <div class="pd-option-head"><strong>Size</strong><span>{{ selectedSize || 'ยังไม่ได้เลือก' }}</span></div>
            <div class="pd-chips">
              <button v-for="size in sizes" :key="size" type="button" class="pd-chip pd-chip-size" :class="{ active: selectedSize === size }" :disabled="!optionAvailable(selectedColor, size)" :aria-pressed="selectedSize === size" @click="pickSize(size)">{{ size }}</button>
            </div>
          </div>

          <div class="pd-qty-row">
            <span class="pd-qty-label">จำนวน</span>
            <div class="pd-qty" :class="{ disabled: !canBuy }">
              <button type="button" aria-label="ลดจำนวน" :disabled="!canBuy || quantity <= 1" @click="quantity--"><Minus :size="15" /></button>
              <input v-model.number="quantity" type="number" inputmode="numeric" min="1" :max="maxQuantity" aria-label="จำนวน" :disabled="!canBuy" @blur="clampQuantity" />
              <button type="button" aria-label="เพิ่มจำนวน" :disabled="!canBuy || quantity >= maxQuantity" @click="quantity++"><Plus :size="15" /></button>
            </div>
            <span class="pd-qty-stock">{{ selectedVariant || !hasOptions ? (stock > 0 ? `มีสินค้าทั้งหมด ${stock} ชิ้น` : 'สินค้าหมด') : '' }}</span>
          </div>
          <p v-if="needsSelection && tried" class="pd-pick-warn" role="alert">กรุณาเลือกตัวเลือกสินค้าก่อน</p>

          <!-- Shopee-style pair: outlined "add to cart" + solid "buy now" -->
          <div class="pd-cta">
            <button type="button" class="pd-cta-cart" :class="{ done: added }" :disabled="!needsSelection && !canBuy" @click="onAdd(false)">
              <Check v-if="added" :size="18" /><ShoppingCart v-else :size="18" />
              <span>{{ added ? 'เพิ่มลงตะกร้าแล้ว' : 'เพิ่มไปยังรถเข็น' }}</span>
            </button>
            <button type="button" class="pd-cta-buy" :disabled="!needsSelection && !canBuy" @click="onAdd(true)">
              {{ !needsSelection && stock <= 0 ? 'สินค้าหมด' : 'ซื้อสินค้า' }}
            </button>
            <button type="button" class="pd-like" :class="{ liked }" :aria-pressed="liked" aria-label="บันทึกเป็นรายการโปรด" @click="product && favorites.toggle(product.id)"><Heart :size="18" /></button>
          </div>
          <p v-if="canBuy && quantity >= maxQuantity" class="pd-hint">สั่งได้สูงสุด {{ maxQuantity }} ชิ้นต่อรายการ</p>

          <div class="pd-perks">
            <div><Truck :size="18" /><span><strong>ส่ง EMS ทั่วไทย</strong><small>ค่าส่ง {{ SHIPPING_FEE }} บาทต่อออเดอร์</small></span></div>
            <div><ShieldCheck :size="18" /><span><strong>ชำระเงินปลอดภัย</strong><small>โอนแล้วแนบสลิป ทีมงานตรวจสอบให้</small></span></div>
            <div><RotateCcw :size="18" /><span><strong>สต็อกตรงจริง</strong><small>จำนวนอัปเดตจากระบบคลังทันที</small></span></div>
          </div>
        </div>
      </section>

      <section class="pd-tabs">
        <div class="pd-tab-list" role="tablist">
          <button type="button" role="tab" :aria-selected="activeTab === 'detail'" :class="{ active: activeTab === 'detail' }" @click="activeTab = 'detail'">รายละเอียดสินค้า</button>
          <button type="button" role="tab" :aria-selected="activeTab === 'shipping'" :class="{ active: activeTab === 'shipping' }" @click="activeTab = 'shipping'">การจัดส่งและชำระเงิน</button>
        </div>
        <div v-if="activeTab === 'detail'" class="pd-tab-body" role="tabpanel">
          <p class="pd-desc">{{ product.description || 'สินค้าคุณภาพดี คัดสรรมาให้ใช้งานได้จริงในทุกวัน' }}</p>
          <dl class="pd-specs">
            <div><dt>หมวดหมู่</dt><dd>{{ product.categoryName || '-' }}</dd></div>
            <div><dt>รหัสสินค้า</dt><dd>{{ product.sku }}</dd></div>
            <div v-if="colors.length"><dt>สีที่มี</dt><dd>{{ colors.join(', ') }}</dd></div>
            <div v-if="sizes.length"><dt>Sizeที่มี</dt><dd>{{ sizes.join(', ') }}</dd></div>
          </dl>
        </div>
        <div v-else class="pd-tab-body" role="tabpanel">
          <ol class="pd-steps">
            <li><strong>สั่งซื้อ</strong><span>เพิ่มสินค้าลงตะกร้า แล้วกรอกที่อยู่จัดส่ง</span></li>
            <li><strong>โอนเงินและแนบสลิป</strong><span>ยอดโอนต้องตรงกับยอดคำสั่งซื้อ</span></li>
            <li><strong>ตรวจสอบและแพ็ก</strong><span>ทีมงานยืนยันการชำระเงินแล้วเตรียมสินค้า</span></li>
            <li><strong>จัดส่ง EMS</strong><span>ได้เลขพัสดุในหน้าบัญชีของคุณ</span></li>
          </ol>
        </div>
      </section>
    </div>

    <div v-if="product && !loading" class="pd-sticky">
      <button type="button" class="pd-sticky-cart" :disabled="!hasOptions && !canBuy" @click="openSheet('cart')"><Check v-if="added" :size="18" /><ShoppingCart v-else :size="18" /><small>{{ added ? 'เพิ่มแล้ว' : 'เพิ่มไปยังรถเข็น' }}</small></button>
      <button type="button" class="pd-sticky-buy" :disabled="!hasOptions && !canBuy" @click="openSheet('buy')"><span>{{ !needsSelection && stock <= 0 ? 'สินค้าหมด' : 'ซื้อสินค้า' }}</span><small v-if="canBuy">{{ money(lineTotal(price, quantity)) }}</small></button>
    </div>
  
    <ProductOptionSheet :product="product" :open="sheetOpen" :tone="tone" :mode="sheetMode" :initial-color="selectedColor" :initial-size="selectedSize" @added="onSheetAdded" @close="sheetOpen = false" />
  </main>
</template>

<style scoped>
.pd-page { --pd-ink: #1d1b16; --pd-muted: #6f6a5f; --pd-line: #ebe6d9; --pd-accent: #f5b400; --pd-accent-ink: #3a2c00; --pd-soft: #fbf8f0; padding-bottom: 96px; }
.pd-wrap { max-width: 1180px; margin: 0 auto; padding: 20px 24px 40px; }
.pd-crumbs { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--pd-muted); margin-bottom: 20px; flex-wrap: wrap; }
.pd-crumbs a { color: var(--pd-muted); text-decoration: none; } .pd-crumbs a:hover { color: var(--pd-ink); }
.pd-crumbs span { color: var(--pd-ink); font-weight: 600; max-width: 320px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pd-grid { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); gap: 48px; align-items: start; }

.pd-gallery { position: sticky; top: 24px; }
.pd-visual { position: relative; aspect-ratio: 1 / 1; border-radius: 28px; overflow: hidden; display: grid; place-items: center; }
.tone-sun { background: linear-gradient(150deg, #ffe58a, #ffc93c); } .tone-sky { background: linear-gradient(150deg, #cfe8ff, #8cc4ff); }
.tone-coral { background: linear-gradient(150deg, #ffd3c4, #ff9b7d); } .tone-mint { background: linear-gradient(150deg, #d4f5e4, #8edcb4); }
.pd-shape { position: absolute; border-radius: 50%; background: rgba(255, 255, 255, .35); }
.pd-shape-a { width: 58%; height: 58%; top: 12%; left: 10%; } .pd-shape-b { width: 26%; height: 26%; bottom: 12%; right: 12%; background: rgba(255, 255, 255, .55); }
.pd-visual-label { position: relative; font-size: clamp(32px, 5vw, 56px); font-weight: 900; line-height: .95; letter-spacing: -.02em; color: rgba(29, 27, 22, .82); text-align: center; }
.pd-ribbon { position: absolute; top: 18px; left: 18px; padding: 6px 12px; border-radius: 999px; background: #fff; color: #b45309; font-size: 12px; font-weight: 700; box-shadow: 0 4px 14px rgba(0, 0, 0, .08); }
.pd-ribbon-out { color: #b91c1c; }
.pd-visual.has-photo { background: #fff; border: 1px solid var(--pd-line); }
.pd-photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 4%; animation: pd-fade .25s ease; }
@keyframes pd-fade { from { opacity: 0; } to { opacity: 1; } }
.pd-nav { position: absolute; top: 50%; transform: translateY(-50%); width: 40px; height: 40px; border-radius: 50%; border: 0; background: rgba(255,255,255,.92); box-shadow: 0 4px 14px rgba(0,0,0,.12); display: grid; place-items: center; cursor: pointer; color: var(--pd-ink); opacity: 0; transition: opacity .15s; }
.pd-visual:hover .pd-nav, .pd-nav:focus-visible { opacity: 1; }
.pd-nav-prev { left: 14px; } .pd-nav-next { right: 14px; }
.pd-count { position: absolute; bottom: 14px; right: 14px; padding: 4px 10px; border-radius: 999px; background: rgba(29,27,22,.72); color: #fff; font-size: 12px; font-weight: 600; }
.pd-thumbs { display: flex; gap: 10px; margin-top: 12px; overflow-x: auto; padding-bottom: 4px; }
.pd-thumb { flex: 0 0 72px; height: 72px; padding: 0; border-radius: 14px; border: 2px solid transparent; background: #fff; overflow: hidden; cursor: pointer; outline: 1px solid var(--pd-line); }
.pd-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pd-thumb.active { border-color: var(--pd-ink); outline-color: transparent; }
@media (hover: none) { .pd-nav { opacity: 1; } }

.pd-kicker { margin: 0; font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: var(--pd-muted); font-weight: 700; }
.pd-title { margin: 8px 0 4px; font-size: clamp(26px, 3.2vw, 38px); line-height: 1.15; color: var(--pd-ink); font-weight: 800; }
.pd-sku { margin: 0; font-size: 13px; color: var(--pd-muted); }
.pd-price-row { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin: 20px 0 8px; padding-bottom: 22px; border-bottom: 1px solid var(--pd-line); }
.pd-price { font-size: 32px; font-weight: 800; color: var(--pd-ink); }
.pd-stock { display: inline-flex; align-items: center; gap: 7px; padding: 5px 12px; border-radius: 999px; font-size: 13px; font-weight: 600; background: #f1efe8; color: var(--pd-muted); }
.pd-dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
.pd-stock.is-in { background: #e7f7ee; color: #15803d; } .pd-stock.is-low { background: #fff4dc; color: #b45309; } .pd-stock.is-out { background: #fdecec; color: #b91c1c; }

.pd-option { margin-top: 22px; }
.pd-option-head { display: flex; justify-content: space-between; font-size: 14px; margin-bottom: 10px; color: var(--pd-ink); } .pd-option-head span { color: var(--pd-muted); }
.pd-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.pd-chip { min-height: 42px; padding: 0 18px; border-radius: 12px; border: 1.5px solid var(--pd-line); background: #fff; color: var(--pd-ink); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; transition: border-color .15s, background .15s, transform .1s; }
.pd-chip-size { min-width: 54px; padding: 0 12px; }
.pd-chip:hover:not(:disabled) { border-color: var(--pd-ink); } .pd-chip:active:not(:disabled) { transform: scale(.97); }
.pd-chip.active { border-color: var(--pd-ink); background: var(--pd-ink); color: #fff; }
.pd-chip.muted:not(.active) { color: #a8a294; border-style: dashed; }
.pd-chip:disabled { color: #c3bdb0; background: repeating-linear-gradient(135deg, #fff, #fff 6px, #f5f2ea 6px, #f5f2ea 7px); cursor: not-allowed; text-decoration: line-through; }

.pd-buy { display: flex; gap: 10px; margin-top: 28px; }
.pd-qty { display: flex; align-items: center; border: 1.5px solid var(--pd-line); border-radius: 14px; overflow: hidden; background: #fff; }
.pd-qty button { width: 44px; height: 52px; border: 0; background: none; cursor: pointer; display: grid; place-items: center; color: var(--pd-ink); }
.pd-qty button:disabled { color: #cfc9bc; cursor: not-allowed; } .pd-qty span { min-width: 32px; text-align: center; font-weight: 700; }
.pd-add { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 52px; border: 0; border-radius: 14px; background: var(--pd-accent); color: var(--pd-accent-ink); font: inherit; font-weight: 800; font-size: 15px; cursor: pointer; transition: filter .15s, transform .1s, background .2s; }
.pd-add:hover:not(:disabled) { filter: brightness(.96); } .pd-add:active:not(:disabled) { transform: scale(.98); }
.pd-add.done { background: #16a34a; color: #fff; } .pd-add:disabled { background: #ece8de; color: #9a9486; cursor: not-allowed; }
.pd-like { width: 52px; height: 52px; border-radius: 14px; border: 1.5px solid var(--pd-line); background: #fff; display: grid; place-items: center; cursor: pointer; color: var(--pd-ink); }
.pd-like.liked { color: #e11d48; border-color: #fecdd3; background: #fff1f2; } .pd-like.liked :deep(svg) { fill: currentColor; }
.pd-buy-now { width: 100%; height: 50px; margin-top: 10px; border-radius: 14px; border: 1.5px solid var(--pd-ink); background: #fff; color: var(--pd-ink); font: inherit; font-weight: 700; cursor: pointer; }
.pd-buy-now:hover { background: var(--pd-ink); color: #fff; }
.pd-hint { margin: 8px 0 0; font-size: 12px; color: var(--pd-muted); }

.pd-perks { margin-top: 26px; display: grid; gap: 2px; border: 1px solid var(--pd-line); border-radius: 16px; overflow: hidden; }
.pd-perks > div { display: flex; gap: 12px; align-items: center; padding: 14px 16px; background: var(--pd-soft); color: var(--pd-ink); }
.pd-perks span { display: grid; } .pd-perks strong { font-size: 14px; } .pd-perks small { font-size: 12px; color: var(--pd-muted); }

.pd-tabs { margin-top: 56px; }
.pd-tab-list { display: flex; gap: 28px; border-bottom: 1px solid var(--pd-line); }
.pd-tab-list button { padding: 0 0 14px; border: 0; background: none; font: inherit; font-size: 15px; font-weight: 700; color: var(--pd-muted); cursor: pointer; border-bottom: 2px solid transparent; margin-bottom: -1px; }
.pd-tab-list button.active { color: var(--pd-ink); border-color: var(--pd-ink); }
.pd-tab-body { padding: 24px 0; display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 40px; }
.pd-desc { margin: 0; line-height: 1.8; color: #3d3a33; white-space: pre-line; }
.pd-specs { margin: 0; border: 1px solid var(--pd-line); border-radius: 14px; overflow: hidden; }
.pd-specs div { display: flex; justify-content: space-between; gap: 16px; padding: 12px 16px; font-size: 14px; } .pd-specs div + div { border-top: 1px solid var(--pd-line); }
.pd-specs dt { color: var(--pd-muted); } .pd-specs dd { margin: 0; font-weight: 600; text-align: right; color: var(--pd-ink); }
.pd-steps { grid-column: 1 / -1; margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; counter-reset: step; }
.pd-steps li { counter-increment: step; padding: 18px; border-radius: 16px; background: var(--pd-soft); display: grid; gap: 4px; }
.pd-steps li::before { content: counter(step); width: 28px; height: 28px; border-radius: 50%; background: var(--pd-accent); color: var(--pd-accent-ink); font-weight: 800; display: grid; place-items: center; margin-bottom: 6px; }
.pd-steps strong { color: var(--pd-ink); } .pd-steps span { font-size: 13px; color: var(--pd-muted); }

.pd-empty { max-width: 420px; margin: 80px auto; text-align: center; display: grid; justify-items: center; gap: 10px; color: var(--pd-muted); }
.pd-empty h2 { margin: 6px 0 0; color: var(--pd-ink); } .pd-empty p { margin: 0 0 10px; }
.pd-skel { border-radius: 10px; background: linear-gradient(90deg, #f1eee6 25%, #f8f6f0 50%, #f1eee6 75%); background-size: 200% 100%; animation: pd-shimmer 1.2s infinite; }
.pd-skel-visual { aspect-ratio: 1 / 1; border-radius: 28px; }
@keyframes pd-shimmer { to { background-position: -200% 0; } }

.pd-sticky { display: none; }
@media (max-width: 900px) {
  .pd-grid { grid-template-columns: 1fr; gap: 24px; } .pd-gallery { position: static; }
  .pd-visual { aspect-ratio: 4 / 3; border-radius: 22px; }
  .pd-tab-body { grid-template-columns: 1fr; gap: 20px; } .pd-steps { grid-template-columns: repeat(2, 1fr); }
  .pd-sticky { display: flex; position: fixed; left: 0; right: 0; bottom: 0; z-index: 20; gap: 12px; align-items: center; padding: 12px 16px calc(12px + env(safe-area-inset-bottom)); background: rgba(255, 255, 255, .96); backdrop-filter: blur(8px); border-top: 1px solid var(--pd-line); }
  .pd-sticky > div { display: grid; min-width: 0; } .pd-sticky small { font-size: 12px; color: var(--pd-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pd-sticky strong { font-size: 18px; color: var(--pd-ink); } .pd-sticky .pd-add { height: 46px; }
}
@media (max-width: 520px) { .pd-wrap { padding: 14px 16px 32px; } .pd-buy .pd-add { display: none; } .pd-buy { justify-content: space-between; } .pd-steps { grid-template-columns: 1fr; } }
@media (prefers-reduced-motion: reduce) { .pd-skel { animation: none; } .pd-add, .pd-chip { transition: none; } }

/* Shopee-style quantity row and CTA pair */
.pd-qty-row { display: flex; align-items: center; gap: 16px; margin-top: 26px; flex-wrap: wrap; }
.pd-qty-label { min-width: 52px; font-size: 14px; color: var(--pd-muted); }
.pd-qty-row .pd-qty { border-radius: 4px; border-width: 1px; }
.pd-qty-row .pd-qty button { width: 34px; height: 34px; }
.pd-qty-row .pd-qty input { width: 52px; height: 34px; border: 0; border-left: 1px solid var(--pd-line); border-right: 1px solid var(--pd-line); text-align: center; font: inherit; font-weight: 700; color: var(--pd-ink); background: #fff; -moz-appearance: textfield; }
.pd-qty-row .pd-qty input::-webkit-outer-spin-button, .pd-qty-row .pd-qty input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
.pd-qty-row .pd-qty input:focus { outline: none; background: #fffbeb; }
.pd-qty-stock { font-size: 13px; color: var(--pd-muted); }
.pd-pick-warn { margin: 10px 0 0; font-size: 13px; color: #d0011b; }
.pd-option-warn { margin-left: -10px; margin-right: -10px; padding: 10px; border-radius: 8px; background: #fff5f5; outline: 1px solid #ffd2d2; transition: background .2s; }
.pd-cta { display: flex; gap: 12px; margin-top: 22px; }
.pd-cta-cart, .pd-cta-buy { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 48px; padding: 0 22px; border-radius: 4px; font: inherit; font-size: 15px; cursor: pointer; transition: background .15s, border-color .15s, transform .1s, box-shadow .15s; }
.pd-cta-cart { flex: 1 1 0; border: 1px solid var(--pd-accent); background: #fff8dc; color: #7a5600; font-weight: 600; }
.pd-cta-cart:hover:not(:disabled) { background: #fff1bf; }
.pd-cta-cart.done { border-color: #16a34a; background: #effaf2; color: #15803d; }
.pd-cta-buy { flex: 1 1 0; border: 0; background: var(--pd-ink); color: #fff6cc; font-weight: 700; box-shadow: 0 1px 1px rgba(0, 0, 0, .09); }
.pd-cta-buy:hover:not(:disabled) { background: #4a3800; }
.pd-cta-cart:active:not(:disabled), .pd-cta-buy:active:not(:disabled) { transform: scale(.98); }
.pd-cta-cart:focus-visible, .pd-cta-buy:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(245, 180, 0, .45); }
.pd-cta-cart:disabled, .pd-cta-buy:disabled { cursor: not-allowed; background: #f1eee6; border-color: #e6e0cf; color: #a39673; box-shadow: none; }
.pd-cta .pd-like { width: 48px; height: 48px; border-radius: 4px; }

/* Mobile bottom bar like the Shopee app: cart icon | add to cart | buy now */
@media (max-width: 900px) {
  .pd-sticky { padding: 0 !important; gap: 0 !important; align-items: stretch !important; height: calc(56px + env(safe-area-inset-bottom)); padding-bottom: env(safe-area-inset-bottom) !important; }
  .pd-sticky-icon { position: relative; display: grid; place-items: center; width: 64px; color: var(--pd-ink); border-right: 1px solid var(--pd-line); text-decoration: none; }
  .pd-sticky-icon span { position: absolute; top: 7px; right: 12px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 999px; background: var(--pd-ink); color: var(--pd-accent); font-size: 10px; font-weight: 800; display: grid; place-items: center; }
  .pd-sticky-cart, .pd-sticky-buy { flex: 1; display: grid; place-items: center; align-content: center; gap: 1px; border: 0; font: inherit; cursor: pointer; }
  .pd-sticky-cart { background: #fff8dc; color: #7a5600; } .pd-sticky-cart small { font-size: 11px; font-weight: 600; }
  .pd-sticky-buy { background: var(--pd-ink); color: #fff6cc; } .pd-sticky-buy span { font-size: 15px; font-weight: 700; } .pd-sticky-buy small { font-size: 11px; opacity: .85; }
  .pd-sticky-cart:disabled, .pd-sticky-buy:disabled { background: #f1eee6; color: #a39673; cursor: not-allowed; }
  .pd-cta { display: none; }
}
@media (max-width: 520px) { .pd-qty-row { gap: 10px; } }
@media (prefers-reduced-motion: reduce) { .pd-cta-cart, .pd-cta-buy { transition: none; } }

</style>

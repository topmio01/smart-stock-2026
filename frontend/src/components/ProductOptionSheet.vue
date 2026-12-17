<script setup lang="ts">
import { lineTotal, money } from '../utils/money'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Minus, Plus, ShoppingBag, X } from '@lucide/vue'
import type { ProductVariant, StoreProduct } from '../types/api'
import { MAX_LINE_QUANTITY, useStoreCart } from '../stores/storeCart'
import { flyToCart } from '../utils/flyToCart'

// Option picker used from the product grid (Shopee-style). Bottom sheet on mobile,
// centred dialog on desktop. "cart" adds and stays; "buy" adds and opens the cart.
const props = defineProps<{ product: StoreProduct | null; open: boolean; tone?: string; mode?: 'cart' | 'buy'; initialColor?: string | null; initialSize?: string | null }>()
const emit = defineEmits<{ (event: 'close'): void; (event: 'added', value: { color: string | null; size: string | null }): void }>()
const cart = useStoreCart()
const router = useRouter()

const color = ref<string | null>(null)
const size = ref<string | null>(null)
const quantity = ref(1)
const tried = ref(false)

const variants = computed<ProductVariant[]>(() => props.product?.variants ?? [])
const stockOf = (variant: ProductVariant) => Math.max(0, Math.floor(Number(variant.availableStock ?? 0)))
const colors = computed(() => [...new Set(variants.value.map((v) => v.color).filter((c): c is string => !!c))])
const sizes = computed(() => [...new Set(variants.value.map((v) => v.size).filter((s): s is string => !!s))])
const available = (c: string | null, s: string | null) => variants.value.some((v) => (c === null || v.color === c) && (s === null || v.size === s) && stockOf(v) > 0)
const selected = computed(() => {
  if (colors.value.length && !color.value) return null
  if (sizes.value.length && !size.value) return null
  return variants.value.find((v) => (v.color ?? null) === (colors.value.length ? color.value : null) && (v.size ?? null) === (sizes.value.length ? size.value : null)) ?? null
})
const stock = computed(() => selected.value ? stockOf(selected.value) : 0)
const maxQuantity = computed(() => Math.max(1, Math.min(stock.value || 1, MAX_LINE_QUANTITY)))
const price = computed(() => Number(selected.value?.sellingPrice ?? props.product?.sellingPrice ?? 0))
const priceRange = computed(() => {
  const list = variants.value.map((v) => Number(v.sellingPrice ?? props.product?.sellingPrice ?? 0))
  if (!list.length) return null
  const min = Math.min(...list); const max = Math.max(...list)
  return min === max ? null : `${money(min)} – ${money(max)}`
})
// Prefer a photo tagged with the chosen colour, then an untagged one.
const image = computed(() => {
  const list = props.product?.images ?? []
  return (color.value ? list.find((img) => img.color === color.value) : undefined) ?? list.find((img) => !img.color) ?? list[0] ?? null
})
const missing = computed(() => !selected.value)


// Starts from the caller's current choice (e.g. the product page), else auto-picks a single option.
function reset() {
  color.value = props.initialColor && colors.value.includes(props.initialColor) ? props.initialColor : colors.value.length === 1 ? colors.value[0]! : null
  size.value = props.initialSize && sizes.value.includes(props.initialSize) && available(color.value, props.initialSize) ? props.initialSize : sizes.value.length === 1 ? sizes.value[0]! : null
  quantity.value = 1; tried.value = false
}
watch(() => [props.open, props.product?.id], () => { if (props.open) reset() })
watch([color, size], () => { quantity.value = 1 })
watch(maxQuantity, (max) => { if (quantity.value > max) quantity.value = max })
watch(() => props.open, (open) => { document.body.style.overflow = open ? 'hidden' : '' })
function onKey(event: KeyboardEvent) { if (event.key === 'Escape' && props.open) emit('close') }
window.addEventListener('keydown', onKey)
onBeforeUnmount(() => { window.removeEventListener('keydown', onKey); document.body.style.overflow = '' })

function pickColor(value: string) { color.value = color.value === value ? null : value; if (size.value && !available(color.value, size.value)) size.value = null }
function pickSize(value: string) { if (available(color.value, value)) size.value = size.value === value ? null : value }
function clamp() { quantity.value = Math.min(maxQuantity.value, Math.max(1, Math.floor(Number(quantity.value) || 1))) }

function confirm() {
  if (!props.product) return
  if (missing.value) { tried.value = true; return }
  if (!stock.value) return
  clamp()
  const variant = selected.value!
  const buy = props.mode === 'buy'
  const thumb = document.querySelector('.pos-thumb')
  const rect = thumb?.getBoundingClientRect()
  cart.add({ slug: props.product.sku, variantId: variant.variantId ?? variant.id, name: props.product.name, price: price.value, priceLabel: money(price.value), tone: props.tone ?? 'product-sun', color: variant.color ?? undefined, size: variant.size ?? undefined, imageUrl: image.value?.url ?? null }, quantity.value)
  emit('added', { color: variant.color ?? null, size: variant.size ?? null })
  emit('close')
  if (buy) { void router.push('/store/cart'); return }
  // The sheet is closing, so fly from a stand-in at the thumbnail's last position.
  if (rect) {
    const anchor = document.createElement('div')
    Object.assign(anchor.style, { position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, pointerEvents: 'none' })
    document.body.appendChild(anchor)
    window.setTimeout(() => { flyToCart(anchor, image.value?.url ?? null); anchor.remove() }, 120)
  } else flyToCart(null)
}
</script>

<template>
  <Transition name="pos">
    <div v-if="open && product" class="pos-backdrop" @click.self="emit('close')">
      <section class="pos-sheet" role="dialog" aria-modal="true" :aria-label="`เลือกตัวเลือก ${product.name}`">
        <header class="pos-head">
          <span class="pos-thumb" :class="!image && (tone || 'product-sun')"><img v-if="image" :src="image.url" :alt="product.name" /><ShoppingBag v-else :size="28" /></span>
          <div class="pos-info">
            <strong class="pos-name">{{ product.name }}</strong>
            <strong class="pos-price">{{ selected || !priceRange ? money(price) : priceRange }}</strong>
            <small>{{ selected ? (stock > 0 ? `คลัง: ${stock}` : 'สินค้าหมด') : 'กรุณาเลือกตัวเลือก' }}</small>
          </div>
          <button type="button" class="pos-close" aria-label="ปิด" @click="emit('close')"><X :size="20" /></button>
        </header>
        <div class="pos-body">
          <div v-if="colors.length" class="pos-group" :class="{ warn: tried && !color }">
            <p>สี</p>
            <div class="pos-chips"><button v-for="c in colors" :key="c" type="button" class="pos-chip" :class="{ active: color === c, muted: !available(c, size) }" @click="pickColor(c)">{{ c }}</button></div>
          </div>
          <div v-if="sizes.length" class="pos-group" :class="{ warn: tried && !size }">
            <p>Size</p>
            <div class="pos-chips"><button v-for="s in sizes" :key="s" type="button" class="pos-chip" :class="{ active: size === s }" :disabled="!available(color, s)" @click="pickSize(s)">{{ s }}</button></div>
          </div>
          <div class="pos-qty-row">
            <p>จำนวน</p>
            <div class="pos-qty">
              <button type="button" aria-label="ลดจำนวน" :disabled="!stock || quantity <= 1" @click="quantity--"><Minus :size="15" /></button>
              <input v-model.number="quantity" type="number" inputmode="numeric" min="1" :max="maxQuantity" aria-label="จำนวน" :disabled="!stock" @blur="clamp" />
              <button type="button" aria-label="เพิ่มจำนวน" :disabled="!stock || quantity >= maxQuantity" @click="quantity++"><Plus :size="15" /></button>
            </div>
          </div>
          <p v-if="tried && missing" class="pos-warn" role="alert">กรุณาเลือกตัวเลือกสินค้าให้ครบ</p>
          <RouterLink :to="{ name: 'store-product', params: { slug: product.sku } }" class="pos-more" @click="emit('close')">ดูรายละเอียดสินค้า ›</RouterLink>
        </div>
        <footer class="pos-foot">
          <button type="button" :class="mode === 'buy' ? 'pos-buy' : 'pos-cart'" :disabled="!missing && !stock" @click="confirm">
            {{ !missing && !stock ? 'สินค้าหมด' : mode === 'buy' ? `ซื้อสินค้า · ${money(lineTotal(price, quantity))}` : 'เพิ่มไปยังรถเข็น' }}
          </button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.pos-backdrop { position: fixed; inset: 0; z-index: 60; display: flex; align-items: flex-end; background: rgba(0, 0, 0, .45); }
.pos-sheet { width: 100%; max-height: 84vh; display: flex; flex-direction: column; background: #fff; border-radius: 16px 16px 0 0; box-shadow: 0 -8px 30px rgba(0, 0, 0, .15); padding-bottom: env(safe-area-inset-bottom); color: #332600; }
.pos-head { position: relative; display: flex; gap: 12px; align-items: flex-end; padding: 14px 16px 12px; border-bottom: 1px solid #efe6cc; }
.pos-thumb { flex: 0 0 auto; display: grid; place-items: center; width: 96px; height: 96px; margin-top: -40px; border-radius: 8px; overflow: hidden; background: #fff; border: 1px solid #efe6cc; color: #8a7642; box-shadow: 0 4px 14px rgba(0, 0, 0, .1); }
.pos-thumb img { width: 100%; height: 100%; object-fit: contain; }
.product-sun { background: linear-gradient(150deg, #ffe58a, #ffc93c); } .product-sky { background: linear-gradient(150deg, #cfe8ff, #8cc4ff); }
.product-coral { background: linear-gradient(150deg, #ffd3c4, #ff9b7d); } .product-mint { background: linear-gradient(150deg, #d4f5e4, #8edcb4); }
.pos-info { display: grid; gap: 2px; min-width: 0; flex: 1; padding-right: 30px; }
.pos-name { font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pos-price { font-size: 20px; font-weight: 800; color: #b45309; } .pos-info small { font-size: 13px; color: #8a7642; }
.pos-close { position: absolute; top: 10px; right: 10px; display: grid; place-items: center; width: 34px; height: 34px; border: 0; border-radius: 50%; background: transparent; color: #8a7642; cursor: pointer; }
.pos-close:hover { background: #fff8dc; }
.pos-body { overflow-y: auto; padding: 4px 16px 10px; }
.pos-group, .pos-qty-row { padding: 12px 0; border-bottom: 1px solid #f4efe1; }
.pos-group p, .pos-qty-row p { margin: 0 0 10px; font-size: 14px; }
.pos-group.warn { margin: 0 -16px; padding: 12px 16px; background: #fff5f5; }
.pos-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.pos-chip { min-height: 36px; padding: 0 14px; border: 1px solid #e6dcc0; border-radius: 4px; background: #fff; font: inherit; font-size: 14px; color: #332600; cursor: pointer; }
.pos-chip:hover:not(:disabled) { border-color: #f5b400; }
.pos-chip.active { background: #fff8dc; border-color: #f5b400; color: #7a5600; font-weight: 700; }
.pos-chip.muted:not(.active) { color: #a8a294; border-style: dashed; }
.pos-chip:disabled { color: #c3bdb0; background: #faf8f2; text-decoration: line-through; cursor: not-allowed; }
.pos-qty-row { display: flex; align-items: center; justify-content: space-between; border-bottom: 0; } .pos-qty-row p { margin: 0; }
.pos-qty { display: inline-flex; border: 1px solid #e6dcc0; border-radius: 4px; overflow: hidden; }
.pos-qty button { width: 34px; height: 34px; border: 0; background: #fff; display: grid; place-items: center; color: #332600; cursor: pointer; } .pos-qty button:disabled { color: #cfc9bc; cursor: not-allowed; }
.pos-qty input { width: 48px; height: 34px; border: 0; border-left: 1px solid #e6dcc0; border-right: 1px solid #e6dcc0; text-align: center; font: inherit; font-weight: 700; color: #332600; -moz-appearance: textfield; }
.pos-qty input::-webkit-inner-spin-button, .pos-qty input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.pos-warn { margin: 8px 0 0; font-size: 13px; color: #d0011b; }
.pos-more { display: inline-block; margin-top: 10px; font-size: 13px; color: #8a7642; text-decoration: none; } .pos-more:hover { color: #332600; }
.pos-foot { padding: 10px 16px 12px; border-top: 1px solid #efe6cc; }
.pos-cart, .pos-buy { width: 100%; min-height: 46px; border-radius: 4px; font: inherit; font-size: 15px; font-weight: 700; cursor: pointer; }
.pos-cart { border: 1px solid #f5b400; background: #fff8dc; color: #7a5600; } .pos-cart:hover:not(:disabled) { background: #fff1bf; }
.pos-buy { border: 0; background: #332600; color: #fff6cc; } .pos-buy:hover:not(:disabled) { background: #4a3800; }
.pos-cart:disabled, .pos-buy:disabled { background: #f1eee6; border-color: #e6e0cf; color: #a39673; cursor: not-allowed; }
.pos-enter-active, .pos-leave-active { transition: background .25s ease; }
.pos-enter-active .pos-sheet, .pos-leave-active .pos-sheet { transition: transform .25s ease, opacity .25s ease; }
.pos-enter-from, .pos-leave-to { background: rgba(0, 0, 0, 0); }
.pos-enter-from .pos-sheet, .pos-leave-to .pos-sheet { transform: translateY(100%); }
@media (min-width: 701px) {
  .pos-backdrop { align-items: center; justify-content: center; }
  .pos-sheet { width: 460px; border-radius: 16px; }
  .pos-enter-from .pos-sheet, .pos-leave-to .pos-sheet { transform: translateY(16px) scale(.98); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) { .pos-enter-active, .pos-leave-active, .pos-enter-active .pos-sheet, .pos-leave-active .pos-sheet { transition: none; } }
</style>

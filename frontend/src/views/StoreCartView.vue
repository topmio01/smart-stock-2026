<script setup lang="ts">
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2, Truck } from '@lucide/vue'
import { useStoreCart } from '../stores/storeCart'
const cart = useStoreCart()
const money = (value: number) => `฿${value.toLocaleString('th-TH')}`
</script>
<template>
  <main class="storefront store-cart-page"><header class="store-header"><RouterLink to="/store" class="store-logo"><span class="store-logo-mark"><ShoppingBag :size="21" /></span><span>JEFFB <span class="store-logo-dot">STORE</span></span></RouterLink><RouterLink to="/store" class="store-back-link">เลือกซื้อสินค้าต่อ <ArrowRight :size="15" /></RouterLink></header>
  <div class="store-cart-wrap"><p class="store-kicker">your shopping bag</p><h1>ถุงสินค้าของคุณ</h1><div v-if="!cart.items.length" class="store-empty-cart"><ShoppingBag :size="38" /><h2>ยังไม่มีสินค้าในถุง</h2><p>เลือกไอเทมที่ชอบแล้วกลับมาอีกครั้งนะ</p><RouterLink to="/store#shop" class="store-primary-button">เลือกชมสินค้า <ArrowRight :size="16" /></RouterLink></div>
  <div v-else class="cart-layout"><section class="cart-items"><article v-for="item in cart.items" :key="item.slug + (item.color || '') + (item.size || '')" class="cart-item"><div class="cart-item-visual" :class="item.tone"><span></span></div><div class="cart-item-copy"><small>JEFFB STORE</small><h2>{{ item.name }}</h2><small v-if="item.color || item.size">ตัวเลือก: {{ item.color }}{{ item.color && item.size ? ' / ' : '' }}{{ item.size }}</small><strong>{{ money(item.price) }}</strong><div class="cart-item-controls"><div class="quantity-control"><button @click="cart.update(item.slug, item.quantity - 1, item.color, item.size)"><Minus :size="14" /></button><span>{{ item.quantity }}</span><button @click="cart.update(item.slug, item.quantity + 1, item.color, item.size)"><Plus :size="14" /></button></div><button class="cart-remove" @click="cart.remove(item.slug, item.color, item.size)"><Trash2 :size="14" /> ลบ</button></div></div></article></section>
  <aside class="cart-summary"><h2>สรุปคำสั่งซื้อ</h2><div><span>ยอดสินค้า</span><strong>{{ money(cart.subtotal) }}</strong></div><div><span class="shipping-label"><Truck :size="14" /> EMS</span><strong>{{ money(cart.shipping) }}</strong></div><hr /><div class="cart-total"><span>ยอดรวม</span><strong>{{ money(cart.total) }}</strong></div><RouterLink to="/store/checkout" class="detail-add-button cart-checkout-button">ดำเนินการจัดส่ง <ArrowRight :size="16" /></RouterLink><small class="cart-secure-note">จัดส่ง EMS ทั่วประเทศ ค่าส่ง 40 บาทต่อออเดอร์</small></aside></div></div></main>
</template>


<script setup lang="ts">
import { ref, watch } from 'vue'
// Small product thumbnail used by cart, checkout and order confirmation.
// Falls back to the colour tile when there is no photo or it fails to load.
const props = defineProps<{ src?: string | null; alt: string; tone?: string; size?: number }>()
const failed = ref(false)
watch(() => props.src, () => { failed.value = false })
</script>

<template>
  <span class="store-thumb" :class="src && !failed ? 'has-photo' : (tone || 'product-sun')" :style="{ width: `${size ?? 88}px`, height: `${size ?? 88}px` }">
    <img v-if="src && !failed" :src="src" :alt="alt" loading="lazy" decoding="async" @error="failed = true" />
    <span v-else class="store-thumb-mark" aria-hidden="true"></span>
  </span>
</template>

<style scoped>
.store-thumb { position: relative; flex: 0 0 auto; display: grid; place-items: center; border-radius: 16px; overflow: hidden; }
.store-thumb.has-photo { background: #fff; border: 1px solid #ebe6d9; }
.store-thumb img { width: 100%; height: 100%; object-fit: contain; padding: 8%; }
.store-thumb-mark { width: 42%; height: 42%; border-radius: 50%; background: rgba(255, 255, 255, .55); }
.product-sun, .tone-sun { background: linear-gradient(150deg, #ffe58a, #ffc93c); }
.product-sky, .tone-sky { background: linear-gradient(150deg, #cfe8ff, #8cc4ff); }
.product-coral, .tone-coral { background: linear-gradient(150deg, #ffd3c4, #ff9b7d); }
.product-mint, .tone-mint { background: linear-gradient(150deg, #d4f5e4, #8edcb4); }
</style>

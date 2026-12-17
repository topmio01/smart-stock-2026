<script setup lang="ts">
import { computed } from 'vue'
import { code128 } from '../utils/barcode'

// One barcode as crisp SVG (prints sharp at any DPI). Bars are in barcode "modules".
const props = withDefaults(defineProps<{ value: string; height?: number; showText?: boolean }>(), { height: 40, showText: true })
const encoded = computed(() => { try { return code128(props.value) } catch { return null } })
</script>

<template>
  <figure class="barcode">
    <svg v-if="encoded" :viewBox="`0 0 ${encoded.width} ${height}`" preserveAspectRatio="none" role="img" :aria-label="`barcode ${value}`" shape-rendering="crispEdges">
      <rect v-for="(bar, index) in encoded.bars" :key="index" :x="bar.x" y="0" :width="bar.width" :height="height" fill="#000" />
    </svg>
    <figcaption v-if="showText">{{ value }}</figcaption>
  </figure>
</template>

<style scoped>
.barcode { margin: 0; display: grid; gap: 1mm; }
.barcode svg { display: block; width: 100%; height: 100%; }
.barcode figcaption { text-align: center; font: 700 9pt/1 ui-monospace, Menlo, Consolas, monospace; letter-spacing: .06em; }
</style>

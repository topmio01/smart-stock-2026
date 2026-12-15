import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { Product } from '../types/api'

export interface ScannedLine { productId: number; sku: string; name: string; trackingType: Product['trackingType']; quantity: string }

export const useScannerStore = defineStore('scanner', () => {
  const lines = ref<ScannedLine[]>([])
  const count = computed(() => lines.value.reduce((total, line) => total + Number(line.quantity), 0))

  function add(product: Product) {
    if (product.trackingType === 'SERIAL') {
      const exists = lines.value.some((line) => line.productId === product.id)
      if (!exists) lines.value.push({ productId: product.id, sku: product.sku, name: product.name, trackingType: product.trackingType, quantity: '1' })
      return
    }
    const line = lines.value.find((item) => item.productId === product.id)
    if (line) line.quantity = String(Number(line.quantity) + 1)
    else lines.value.push({ productId: product.id, sku: product.sku, name: product.name, trackingType: product.trackingType, quantity: '1' })
  }

  function remove(productId: number) { lines.value = lines.value.filter((line) => line.productId !== productId) }
  function clear() { lines.value = [] }

  return { lines, count, add, remove, clear }
})

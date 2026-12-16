<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { message } from 'ant-design-vue'
import { Eye, PackageCheck, RefreshCw } from '@lucide/vue'
import { api, apiMessage } from '../services/api'
import type { ApiEnvelope, Order, OrderStatus, PaginationMeta } from '../types/api'

const orders = ref<Order[]>([]); const loading = ref(false); const selected = ref<Order | null>(null); const detailOpen = ref(false)
const filters = reactive({ q: '', status: '' }); const meta = ref<PaginationMeta>({ page: 1, pageSize: 20, totalItems: 0, totalPages: 0 }); const saving = ref(false)
const statuses: Array<{ value: OrderStatus; label: string }> = [{ value: 'PENDING', label: 'รอดำเนินการ' }, { value: 'CONFIRMED', label: 'ยืนยันแล้ว' }, { value: 'PACKING', label: 'กำลังแพ็ก' }, { value: 'SHIPPED', label: 'จัดส่งแล้ว' }, { value: 'DELIVERED', label: 'ส่งสำเร็จ' }, { value: 'CANCELLED', label: 'ยกเลิก' }]
const statusLabel = (value: string) => statuses.find((item) => item.value === value)?.label || value
const money = (value: string | number) => `฿${Number(value).toLocaleString('th-TH')}`
const date = (value: string) => new Date(value).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
async function load(page = 1) { loading.value = true; try { const response = await api.get<ApiEnvelope<Order[]>>('/orders', { params: { page, pageSize: 20, q: filters.q || undefined, status: filters.status || undefined } }); orders.value = response.data.data; meta.value = response.data.meta! } catch (error) { message.error(apiMessage(error, 'โหลดรายการออเดอร์ไม่สำเร็จ')) } finally { loading.value = false } }
async function openDetail(order: Order) { try { const response = await api.get<ApiEnvelope<Order>>(`/orders/${order.id}`); selected.value = response.data.data; detailOpen.value = true } catch (error) { message.error(apiMessage(error, 'โหลดรายละเอียดไม่สำเร็จ')) } }
async function saveStatus() { if (!selected.value) return; saving.value = true; try { await api.patch(`/orders/${selected.value.id}/status`, { status: selected.value.status, trackingNo: selected.value.trackingNo, remark: selected.value.remark }); message.success('บันทึกสถานะออเดอร์แล้ว'); detailOpen.value = false; await load(meta.value.page) } catch (error) { message.error(apiMessage(error, 'บันทึกสถานะไม่สำเร็จ')) } finally { saving.value = false } }
onMounted(() => { void load() })
</script>

<template>
  <div class="page-shell orders-page">
    <div class="page-heading"><div><p class="eyebrow">JEFFB STORE</p><h1>จัดการ Order</h1><p>ตรวจสอบคำสั่งซื้อ ข้อมูลจัดส่ง และอัปเดตสถานะการดำเนินงาน</p></div><a-button @click="load(meta.page)" :loading="loading"><RefreshCw :size="15" /> รีเฟรช</a-button></div>
    <a-card class="surface-card orders-card" :bordered="false">
      <div class="orders-toolbar"><a-input-search v-model:value="filters.q" placeholder="ค้นหาเลขออเดอร์ ชื่อลูกค้า หรือเบอร์โทร" allow-clear @search="load(1)" /><a-select v-model:value="filters.status" allow-clear placeholder="ทุกสถานะ" @change="load(1)"><a-select-option v-for="item in statuses" :key="item.value" :value="item.value">{{ item.label }}</a-select-option></a-select></div>
      <a-table :data-source="orders" :loading="loading" :pagination="{ current: meta.page, pageSize: meta.pageSize, total: meta.totalItems, showSizeChanger: false }" row-key="id" @change="(pagination: any) => load(pagination.current)">
        <a-table-column key="orderNo" title="Order" data-index="orderNo"><template #default="{ record }"><strong>{{ record.orderNo }}</strong><small class="table-subtext">{{ date(record.createdAt) }}</small></template></a-table-column>
        <a-table-column key="customer" title="ลูกค้า"><template #default="{ record }"><span>{{ record.customerName }}</span><small class="table-subtext">{{ record.customerPhone }}</small></template></a-table-column>
        <a-table-column key="status" title="สถานะ"><template #default="{ record }"><a-tag :color="record.status === 'CANCELLED' ? 'red' : record.status === 'DELIVERED' ? 'green' : 'gold'">{{ statusLabel(record.status) }}</a-tag></template></a-table-column>
        <a-table-column key="total" title="ยอดรวม" align="right"><template #default="{ record }"><strong>{{ money(record.total) }}</strong><small class="table-subtext">EMS {{ money(record.shippingFee) }}</small></template></a-table-column>
        <a-table-column key="action" title="จัดการ" align="right"><template #default="{ record }"><a-button type="link" @click="openDetail(record)"><Eye :size="15" /> ดูรายละเอียด</a-button></template></a-table-column>
      </a-table>
    </a-card>
    <a-drawer v-model:open="detailOpen" title="รายละเอียดคำสั่งซื้อ" width="520">
      <template v-if="selected?.paymentSlipData">
        <div class="order-payment-slip"><h3>สลิปการโอนเงิน</h3><a-tag color="orange">{{ selected.paymentStatus === 'VERIFYING' ? 'รอตรวจสอบ' : selected.paymentStatus }}</a-tag><p>ยอดโอน {{ money(selected.paymentAmount || 0) }}</p><img :src="selected.paymentSlipData" alt="สลิปการโอนเงิน" /></div>
      </template>
      <template v-if="selected"><div class="order-detail-head"><div><p class="eyebrow">ORDER</p><h2>{{ selected.orderNo }}</h2></div><a-tag color="gold">{{ statusLabel(selected.status) }}</a-tag></div><a-descriptions :column="1" bordered size="small"><a-descriptions-item label="ลูกค้า">{{ selected.customerName }}</a-descriptions-item><a-descriptions-item label="โทรศัพท์">{{ selected.customerPhone }}</a-descriptions-item><a-descriptions-item label="ที่อยู่จัดส่ง">{{ selected.shippingAddress }}<br />รหัสไปรษณีย์ {{ selected.postalCode }}</a-descriptions-item></a-descriptions><a-divider /><h3>รายการสินค้า</h3><div v-for="item in selected.items" :key="`${item.variantId ?? item.sku}-${item.color ?? ''}-${item.size ?? ''}`" class="order-line"><span><strong>{{ item.productName }} × {{ item.quantity }}</strong><small v-if="item.color || item.size">ตัวเลือก: {{ [item.color, item.size].filter(Boolean).join(' / ') }}</small><small>SKU: {{ item.sku }}</small></span><strong>{{ money(item.lineTotal) }}</strong></div><div class="order-total"><span>ยอดรวม</span><strong>{{ money(selected.total) }}</strong></div><a-form layout="vertical" class="order-status-form"><a-form-item label="อัปเดตสถานะ"><a-select v-model:value="selected.status"><a-select-option v-for="item in statuses" :key="item.value" :value="item.value">{{ item.label }}</a-select-option></a-select></a-form-item><a-form-item label="เลขพัสดุ"><a-input v-model:value="selected.trackingNo" placeholder="กรอกเมื่อจัดส่งแล้ว" /></a-form-item><a-form-item label="หมายเหตุ"><a-textarea v-model:value="selected.remark" :rows="3" /></a-form-item></a-form></template>
      <template #footer><a-button @click="detailOpen = false">ปิด</a-button><a-button type="primary" :loading="saving" @click="saveStatus"><PackageCheck :size="15" /> บันทึกการเปลี่ยนแปลง</a-button></template>
    </a-drawer>
  </div>
</template>

import { api } from './api'
import type {
  ApiEnvelope,
  DashboardSeriesItem,
  DashboardSummary,
  NotificationItem,
  PageResult,
  Product,
  ProductInput,
  ProductImage,
  ProductWarehouseBalance,
  MasterRecord,
  MasterResource,
  StockDocument,
  StockMovement,
  Warehouse,
  WarehouseLocation,
} from '../types/api'

export interface ProductQuery {
  q?: string
  categoryId?: number
  brandId?: number
  status?: 'ACTIVE' | 'INACTIVE'
  page?: number
  limit?: number
  sortBy?: string
  sortOrder?: 'ASC' | 'DESC'
}

export interface DocumentQuery {
  page?: number
  limit?: number
  status?: string
  warehouseId?: string
  from?: string
  to?: string
  productId?: number
}

function pageResult<T>(envelope: ApiEnvelope<T[]>) {
  const meta = envelope.meta ?? { page: 1, pageSize: envelope.data.length, totalItems: envelope.data.length, totalPages: 1 }
  return { items: envelope.data, meta: { page: meta.page, limit: meta.pageSize, total: meta.totalItems, totalPages: meta.totalPages } } satisfies PageResult<T>
}

export const dashboardApi = {
  async summary(params: { from?: string; to?: string; warehouseId?: string; categoryId?: number } = {}) {
    const response = await api.get<ApiEnvelope<DashboardSummary>>('/dashboard/summary', { params: dashboardQuery(params) })
    return response.data.data
  },
  async series(params: { from?: string; to?: string; warehouseId?: string; categoryId?: number; groupBy?: 'day' | 'month' } = {}) {
    const response = await api.get<ApiEnvelope<DashboardSeriesItem[]>>('/dashboard/series', { params: dashboardQuery(params) })
    return response.data.data
  },
}

function dashboardQuery<T extends { from?: string; to?: string }>(params: T): T {
  const to = params.to ? new Date(`${params.to}T00:00:00Z`) : undefined
  to?.setUTCDate(to.getUTCDate() + 1)
  return {
    ...params,
    from: params.from ? `${params.from}T00:00:00+07:00` : undefined,
    to: to ? `${to.toISOString().slice(0, 10)}T00:00:00+07:00` : undefined,
  }
}

export const productsApi = {
  async list(params: ProductQuery = {}) {
    const { limit, ...query } = params
    const response = await api.get<ApiEnvelope<Product[]>>('/products', { params: { ...query, pageSize: limit ?? 20 } })
    return pageResult(response.data)
  },
  async get(id: number) {
    const response = await api.get<ApiEnvelope<Product>>(`/products/${id}`)
    return response.data.data
  },
  async create(input: ProductInput) {
    const response = await api.post<ApiEnvelope<Product>>('/products', input)
    return response.data.data
  },
  async update(id: number, input: Partial<ProductInput>) {
    const response = await api.patch<ApiEnvelope<Product>>(`/products/${id}`, input)
    return response.data.data
  },
  async remove(id: number) {
    await api.delete(`/products/${id}`)
  },
  async uploadImage(id: number, file: File) {
    const body = new FormData()
    body.append('image', file)
    const response = await api.post<ApiEnvelope<ProductImage>>(`/products/${id}/images`, body, { headers: { 'Content-Type': 'multipart/form-data' } })
    return response.data.data
  },
  async imageBlob(id: number, imageId: string) {
    const response = await api.get<Blob>(`/products/${id}/images/${imageId}/download`, { responseType: 'blob' })
    return URL.createObjectURL(response.data)
  },
  async reorderImages(id: number, imageIds: string[]) {
    const response = await api.put<ApiEnvelope<ProductImage[]>>(`/products/${id}/images/order`, { imageIds })
    return response.data.data
  },
  async setPrimaryImage(id: number, imageId: string) {
    const response = await api.post<ApiEnvelope<ProductImage[]>>(`/products/${id}/images/${imageId}/primary`)
    return response.data.data
  },
  async setImageColor(id: number, imageId: string, color: string | null) {
    const response = await api.patch<ApiEnvelope<ProductImage>>(`/products/${id}/images/${imageId}`, { color })
    return response.data.data
  },
  async removeImage(id: number, imageId: string) {
    await api.delete(`/products/${id}/images/${imageId}`)
  },
  async byBarcode(barcode: string) {
    const response = await api.get<ApiEnvelope<Product>>(`/products/barcode/${encodeURIComponent(barcode)}`)
    return response.data.data
  },
}

export const warehousesApi = {
  async list() {
    const response = await api.get<ApiEnvelope<Warehouse[]>>('/warehouses')
    return response.data.data
  },
}

export const masterDataApi = {
  async list(resource: MasterResource, params: { q?: string; status?: 'ACTIVE' | 'INACTIVE'; page?: number; pageSize?: number; sort?: string } = {}) {
    const response = await api.get<ApiEnvelope<MasterRecord[]>>(`/${resource}`, { params: { pageSize: 100, ...params } })
    return response.data.data
  },
  async page(resource: MasterResource, params: { q?: string; status?: 'ACTIVE' | 'INACTIVE'; page?: number; pageSize?: number; sort?: string } = {}) {
    const response = await api.get<ApiEnvelope<MasterRecord[]>>(`/${resource}`, { params })
    return pageResult(response.data)
  },
  async create(resource: MasterResource, body: Partial<MasterRecord>) {
    const response = await api.post<ApiEnvelope<MasterRecord>>(`/${resource}`, body)
    return response.data.data
  },
  async update(resource: MasterResource, id: string, body: Partial<MasterRecord>) {
    const response = await api.patch<ApiEnvelope<MasterRecord>>(`/${resource}/${id}`, body)
    return response.data.data
  },
  async remove(resource: MasterResource, id: string) {
    await api.delete(`/${resource}/${id}`)
  },
  async listLocations(warehouseId: string) {
    const response = await api.get<ApiEnvelope<WarehouseLocation[]>>(`/warehouses/${warehouseId}/locations`)
    return response.data.data
  },
  async createLocation(warehouseId: string, body: Partial<WarehouseLocation>) {
    const response = await api.post<ApiEnvelope<WarehouseLocation>>(`/warehouses/${warehouseId}/locations`, body)
    return response.data.data
  },
  async updateLocation(id: string, body: Partial<WarehouseLocation>) {
    const response = await api.patch<ApiEnvelope<WarehouseLocation>>(`/locations/${id}`, body)
    return response.data.data
  },
  async removeLocation(id: string) {
    await api.delete(`/locations/${id}`)
  },
}

export const inventoryApi = {
  async balances(params: { productId?: number; warehouseId?: string; page?: number; limit?: number } = {}) {
    const response = await api.get<ApiEnvelope<ProductWarehouseBalance[]>>('/inventory/balances', { params })
    return pageResult(response.data)
  },
  async movements(params: DocumentQuery = {}) {
    const response = await api.get<ApiEnvelope<StockMovement[]>>('/inventory/movements', { params })
    return pageResult(response.data)
  },
  async lowStock(params: DocumentQuery = {}) {
    const response = await api.get<ApiEnvelope<Product[]>>('/inventory/low-stock', { params })
    return pageResult(response.data)
  },
  async notifications(params: { read?: boolean; severity?: NotificationItem['level']; page?: number } = {}) {
    const response = await api.get<ApiEnvelope<NotificationItem[]>>('/notifications', { params })
    return response.data.data
  },
}

export type DocumentType = 'stock-in' | 'stock-out' | 'transfers' | 'stock-counts'

export const documentsApi = {
  async list(type: DocumentType, params: DocumentQuery = {}) {
    const { limit, ...query } = params
    const response = await api.get<ApiEnvelope<StockDocument[]>>(`/${type}`, { params: { ...query, pageSize: limit ?? 20 } })
    return pageResult(response.data)
  },
  async create(type: DocumentType, body: Record<string, unknown>) {
    const idempotencyKey = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const response = await api.post<ApiEnvelope<StockDocument>>(`/${type}`, body, { headers: { 'Idempotency-Key': idempotencyKey } })
    return response.data.data
  },
  async get(type: DocumentType, id: number) {
    const response = await api.get<ApiEnvelope<StockDocument>>(`/${type}/${id}`)
    return response.data.data
  },
  async transition(type: DocumentType, id: number, action: 'submit' | 'approve' | 'reject' | 'cancel' | 'dispatch' | 'receive', body?: { version?: number; reason?: string }) {
    const idempotencyKey = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const response = await api.post<ApiEnvelope<StockDocument>>(`/${type}/${id}/${action}`, body, { headers: { 'Idempotency-Key': idempotencyKey } })
    return response.data.data
  },
}

export const reportsApi = {
  async list(type: ReportType, params: ReportQuery = {}) {
    const response = await api.get<ApiEnvelope<Array<Record<string, unknown>>>>(`/reports/${type}`, { params: reportQuery(params) })
    return pageResult(response.data)
  },
  async exportFile(type: ReportType, params: ReportQuery, format: 'csv') {
    const response = await api.get<Blob>(`/reports/${type}`, { params: { ...reportQuery(params), format }, responseType: 'blob' })
    return response.data
  },
}

function reportQuery<T extends ReportQuery>(params: T): T {
  return {
    ...params,
    from: params.from ? `${params.from}T00:00:00+07:00` : undefined,
    to: params.to ? `${params.to}T23:59:59.999+07:00` : undefined,
  }
}

export type ReportType = 'stock-balance' | 'stock-movement' | 'stock-in' | 'stock-out' | 'stock-transfer' | 'stock-adjustment' | 'low-stock' | 'out-of-stock' | 'inventory-valuation' | 'inventory-aging' | 'expired-products' | 'serials' | 'suppliers'
export interface ReportQuery {
  from?: string
  to?: string
  warehouseId?: string
  categoryId?: number
  productId?: number
  supplierId?: number
  page?: number
  pageSize?: number
}

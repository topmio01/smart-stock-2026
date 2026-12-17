export interface ApiEnvelope<T> {
  data: T
  meta?: PaginationMeta
  requestId?: string
}

export interface ApiErrorEnvelope {
  error: { code: string; message: string; details?: unknown }
  requestId?: string
}

export interface PaginationMeta {
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
  sort?: string
}

export interface PageResultMeta {
  page: number
  limit: number
  total: number
  totalPages: number
}

export interface PageResult<T> {
  items: T[]
  meta: PageResultMeta
}

export type AppLocale = 'th' | 'en'
export type AppTheme = 'light' | 'dark'

export interface WarehouseAccess {
  id: string
  code: string
  name: string
}

export interface User {
  id: string
  email: string
  fullName: string
  status: string
  roles: string[]
}

export interface AuthIdentity {
  id: string
  displayName: string
  email: string
  status: string
  roles: string[]
  permissions?: string[]
  warehouseIds?: string[]
}

export interface AuthSnapshot {
  id: string
  displayName: string
  email: string
  status: string
  roles: string[]
  permissions: string[]
  warehouseIds: string[]
}

export interface CustomerOrderSummary {
  orderNo: string
  status: string
  customerName: string
  subtotal: string
  shippingFee: string
  total: string
  paymentStatus: string
  trackingNo: string | null
  createdAt: string
  previewItems?: Array<{ imageUrl: string | null; productName: string }>
  itemCount?: number
  lineCount?: number
}

export interface CustomerOrderDetail extends CustomerOrderSummary {
  customerPhone: string
  shippingAddress: string
  provinceCode: string
  districtCode: string
  subdistrictCode: string
  postalCode: string
  paymentAmount: string | null
  paymentTransferredAt: string | null
  paymentSlipData: string | null
  items: Array<{ sku: string; productName: string; color: string | null; size: string | null; quantity: string; unitPrice: string; lineTotal: string; imageUrl?: string | null }>
}

export interface LoginResponse {
  accessToken: string
  expiresAt?: string
  user: AuthIdentity
}

export interface RefreshResponse {
  accessToken: string
  expiresAt?: string
  user?: AuthIdentity
}

export interface Product {
  id: number
  sku: string
  barcode: string | null
  name: string
  description: string | null
  categoryId: number | null
  categoryName?: string | null
  brandId: number | null
  brandName?: string | null
  supplierId: number | null
  supplierIds?: number[]
  suppliers?: Array<{ id: number | string; companyName: string }>
  supplierName?: string | null
  unit: string
  costPrice: string
  sellingPrice: string
  minimumStock: string
  maximumStock: string | null
  reorderPoint: string
  trackingType: 'NORMAL' | 'LOT' | 'SERIAL'
  options?: ProductOptions | null
  variants?: ProductVariant[]
  status: 'ACTIVE' | 'INACTIVE'
  images?: ProductImage[]
  onHand?: string
  createdAt: string
  updatedAt: string
}
export interface ProductOptions { colors?: string[]; sizes?: string[] }
export interface ProductVariant { variantId?: number | string; id?: number | string; sku: string; color?: string | null; size?: string | null; costPrice?: string | null; sellingPrice?: string | null; availableStock?: string; status?: 'ACTIVE' | 'INACTIVE' }

export interface ProductImage {
  id: string
  originalName: string
  mimeType: string
  sizeBytes: number
  isPrimary: boolean
  sortOrder?: number
  color?: string | null
  createdAt?: string
  url: string
}

export interface ProductInput {
  sku: string
  barcode?: string | null
  name: string
  description?: string | null
  categoryId?: number | null
  brandId?: number | null
  supplierId?: number | null
  supplierIds?: number[]
  unit: string
  costPrice: string
  sellingPrice: string
  minimumStock: string
  maximumStock?: string | null
  reorderPoint: string
  trackingType: Product['trackingType']
  status: Product['status']
  options?: ProductOptions | null
  variants?: Array<{ sku: string; color?: string | null; size?: string | null; costPrice?: string | null; sellingPrice?: string | null }>
}

export interface Warehouse {
  id: string
  code: string
  name: string
  address?: string | null
  contactPerson?: string | null
  phoneNumber?: string | null
  status: 'ACTIVE' | 'INACTIVE'
}

export type MasterResource = 'categories' | 'brands' | 'suppliers' | 'units' | 'warehouses'

export interface MasterRecord {
  id: string
  code: string
  name: string
  companyName?: string | null
  abbreviation?: string | null
  baseFactor?: string | null
  decimalPlaces?: number | null
  logoKey?: string | null
  taxId?: string | null
  creditTermDays?: number | null
  remark?: string | null
  description?: string | null
  status?: 'ACTIVE' | 'INACTIVE'
  parentId?: number | null
  contactPerson?: string | null
  phone?: string | null
  email?: string | null
  address?: string | null
}

export interface WarehouseLocation {
  id: string
  warehouseId: string
  code: string
  zone?: string | null
  rack?: string | null
  shelf?: string | null
  bin?: string | null
  status: 'ACTIVE' | 'INACTIVE'
}

export interface DashboardSummary {
  from: string
  to: string
  totals: { onHand: string; reserved: string; available: string; inventoryValue: string; lowStockProducts: number; outOfStockProducts: number }
  movementSummary: { stockIn: string; stockOut: string; movementCount: number }
  warehouses: Array<{ warehouseId: string; code: string; name: string; onHand: string; inventoryValue: string }>
}

export interface DashboardSeriesItem { period: string; stockIn: string; stockOut: string; movementCount: number }

export interface StockMovement {
  id: number
  documentNumber: string
  productName: string
  sku: string
  warehouseName: string
  movementType: string
  quantity: string
  balanceBefore: string
  balanceAfter: string
  transactionDate: string
  remark?: string | null
}

export interface ProductWarehouseBalance {
  warehouseId: string
  warehouseName: string
  locationName?: string | null
  quantity: string
  reservedQuantity?: string
  availableQuantity?: string
}

export type DocumentStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'IN_TRANSIT' | 'RECEIVED'

export interface StockDocumentLine {
  id?: number
  productId: number
  sku?: string
  productName?: string
  quantity: string
  unitCost?: string
  lotNumber?: string
  serialNumber?: string
  expirationDate?: string | null
}

export interface StockDocument {
  id: number
  documentNumber: string
  warehouseId?: number
  warehouseName?: string
  sourceWarehouseId?: number
  sourceWarehouseName?: string
  destinationWarehouseId?: number
  destinationWarehouseName?: string
  supplierId?: number | null
  supplierName?: string | null
  status: DocumentStatus
  version?: number
  transactionDate: string
  createdBy?: string
  approvedBy?: string | null
  lines?: StockDocumentLine[]
  items?: StockDocumentLine[]
  remark?: string | null
}

export interface NotificationItem {
  id: string
  userId: string
  category: string
  title: string
  message: string
  level: 'INFO' | 'WARNING' | 'CRITICAL'
  readAt: string | null
  createdAt: string
}

export type OrderStatus = 'PENDING' | 'CONFIRMED' | 'PACKING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED'
export interface OrderItem { variantId?: number | string | null; sku: string; productName: string; color?: string | null; size?: string | null; quantity: string; unitPrice: string; lineTotal: string; imageUrl?: string | null }
export interface Order { id: number; orderNo: string; status: OrderStatus; customerName: string; customerPhone: string; shippingAddress?: string; provinceCode?: string; districtCode?: string; subdistrictCode?: string; postalCode?: string; subtotal: string; shippingFee: string; total: string; trackingNo?: string | null; remark?: string | null; paymentStatus?: 'PENDING' | 'VERIFYING' | 'PAID' | 'REJECTED'; paymentAmount?: string | null; paymentTransferredAt?: string | null; paymentSlipData?: string | null; paymentRejectReason?: string | null; createdAt: string; updatedAt?: string; items?: OrderItem[]; previewItems?: Array<{ imageUrl: string | null; productName: string }>; itemCount?: number; lineCount?: number }
export interface StoreProduct { id: number; sku: string; barcode?: string | null; name: string; description?: string | null; options?: ProductOptions | null; sellingPrice: string; categoryName?: string | null; availableStock: string; status: 'ACTIVE'; variants?: ProductVariant[]; images?: Array<{ id: number; url: string; color?: string | null }>; imageUrl?: string | null }

import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import AppLayout from '../layouts/AppLayout.vue'
import LoginView from '../views/LoginView.vue'
import DashboardView from '../views/DashboardView.vue'
import ProductsView from '../views/ProductsView.vue'
import MasterDataView from '../views/MasterDataView.vue'
import DocumentsView from '../views/DocumentsView.vue'
import ReportsView from '../views/ReportsView.vue'
import ScannerView from '../views/ScannerView.vue'
import AccessDeniedView from '../views/AccessDeniedView.vue'
import NotFoundView from '../views/NotFoundView.vue'
import UsersView from '../views/UsersView.vue'
import SettingsView from '../views/SettingsView.vue'
import RolePermissionsView from '../views/RolePermissionsView.vue'
import StorefrontView from '../views/StorefrontView.vue'
import StoreProductDetailView from '../views/StoreProductDetailView.vue'
import StoreCartView from '../views/StoreCartView.vue'
import StoreCheckoutView from '../views/StoreCheckoutView.vue'
import StoreOrderConfirmationView from '../views/StoreOrderConfirmationView.vue'
import OrdersView from '../views/OrdersView.vue'
import CustomerLoginView from '../views/CustomerLoginView.vue'
import CustomerRegisterView from '../views/CustomerRegisterView.vue'
import { useCustomerAuthStore } from '../stores/customerAuth'
import CustomerAccountView from '../views/CustomerAccountView.vue'
import ShippingLabelView from '../views/ShippingLabelView.vue'
import PaymentAccountsView from '../views/PaymentAccountsView.vue'
import StoreFavoritesView from '../views/StoreFavoritesView.vue'

const routes: RouteRecordRaw[] = [
  { path: '/', name: 'store', component: StorefrontView, meta: { public: true, title: 'store' } },
  { path: '/store', name: 'admin-home', redirect: { name: 'dashboard' } },
  { path: '/store/products/:slug', name: 'store-product', component: StoreProductDetailView, meta: { public: true, title: 'store' } },
  { path: '/favorites', name: 'store-favorites', component: StoreFavoritesView, meta: { public: true, title: 'store' } },
  { path: '/store/cart', name: 'store-cart', component: StoreCartView, meta: { public: true, title: 'store' } },
  { path: '/store/checkout', name: 'store-checkout', component: StoreCheckoutView, meta: { public: true, customerAuth: true, title: 'store' } },
  { path: '/store/order/:orderNo', name: 'store-order-confirmation', component: StoreOrderConfirmationView, meta: { public: true, customerAuth: true, title: 'store' } },
  { path: '/customer/login', name: 'customer-login', component: CustomerLoginView, meta: { public: true, title: 'store' } },
  { path: '/customer/register', name: 'customer-register', component: CustomerRegisterView, meta: { public: true, title: 'store' } },
  { path: '/customer/account', name: 'customer-account', component: CustomerAccountView, meta: { public: true, customerAuth: true, title: 'store' } },
  { path: '/login', name: 'login', component: LoginView, meta: { public: true, title: 'loginTitle' } },
  // Print views sit outside AppLayout so only the label is printed. Static path before :id.
  { path: '/orders/label', name: 'order-labels', component: ShippingLabelView, meta: { permission: 'orders.read', title: 'orders' } },
  { path: '/orders/:id/label', name: 'order-label', component: ShippingLabelView, meta: { permission: 'orders.read', title: 'orders' } },
  { path: '/403', name: 'forbidden', component: AccessDeniedView, meta: { public: true, title: 'forbidden' } },
  {
    path: '/', component: AppLayout, meta: { title: 'dashboard' }, children: [
      { path: 'dashboard', name: 'dashboard', component: DashboardView, meta: { permission: 'dashboard.read', title: 'dashboard' } },
      { path: 'products', name: 'products', component: ProductsView, meta: { permission: 'products.read', title: 'products' } },
      { path: 'categories', name: 'categories', component: MasterDataView, props: { resource: 'categories' }, meta: { permission: 'categories.read', title: 'categories' } },
      { path: 'brands', name: 'brands', component: MasterDataView, props: { resource: 'brands' }, meta: { permission: 'brands.read', title: 'brands' } },
      { path: 'suppliers', name: 'suppliers', component: MasterDataView, props: { resource: 'suppliers' }, meta: { permission: 'suppliers.read', title: 'suppliers' } },
      { path: 'units', name: 'units', component: MasterDataView, props: { resource: 'units' }, meta: { permission: 'units.read', title: 'unit' } },
      { path: 'warehouses', name: 'warehouses', component: MasterDataView, props: { resource: 'warehouses' }, meta: { permission: 'warehouses.read', title: 'warehouses' } },
      { path: 'stock-in', name: 'stock-in', component: DocumentsView, props: { documentType: 'stock-in' }, meta: { permission: 'stock-in.read', title: 'stockIn' } },
      { path: 'stock-out', name: 'stock-out', component: DocumentsView, props: { documentType: 'stock-out' }, meta: { permission: 'stock-out.read', title: 'stockOut' } },
      { path: 'transfers', name: 'transfers', component: DocumentsView, props: { documentType: 'transfers' }, meta: { permission: 'transfers.read', title: 'transfers' } },
      { path: 'stock-count', name: 'stock-count', component: DocumentsView, props: { documentType: 'stock-counts' }, meta: { permission: 'stock-count.read', title: 'stockCount' } },
      { path: 'movements', name: 'movements', component: DocumentsView, props: { documentType: 'movements' }, meta: { permission: 'inventory.read', title: 'movements' } },
      { path: 'reports', name: 'reports', component: ReportsView, meta: { permission: 'reports.read', title: 'reports' } },
      { path: 'orders', name: 'orders', component: OrdersView, meta: { permission: 'orders.read', title: 'orders' } },
      { path: 'payment-accounts', name: 'payment-accounts', component: PaymentAccountsView, meta: { permission: 'payment-accounts.read', title: 'paymentAccounts' } },
      { path: 'scanner', name: 'scanner', component: ScannerView, meta: { permission: 'products.read', title: 'scanBarcode' } },
      { path: 'users', name: 'users', component: UsersView, meta: { permission: 'users.read', title: 'users' } },
      { path: 'users/new', name: 'user-create', component: UsersView, meta: { permission: 'users.manage', title: 'addUser' } },
      { path: 'roles/permissions', name: 'role-permissions', component: RolePermissionsView, meta: { permission: 'users.manage', title: 'rolePermissions' } },
      { path: 'role-permissions', name: 'role-permissions-alias', component: RolePermissionsView, meta: { permission: 'users.manage', title: 'rolePermissions' } },
      { path: 'settings', name: 'settings', component: SettingsView, meta: { permission: 'settings.read', title: 'settings' } },
    ],
  },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: NotFoundView, meta: { public: true, title: 'pageNotFound' } },
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
  // Lets header links like /#shop scroll to that section, including after a page change.
  scrollBehavior(to, _from, saved) {
    if (saved) return saved
    if (to.hash) return { el: to.hash, top: 90, behavior: 'smooth' }
    return { top: 0 }
  },
})

router.beforeEach(async (to) => {
  if (to.meta.public) {
    if (to.meta.customerAuth) {
      const customer = useCustomerAuthStore()
      await customer.initialize()
      if (!customer.isAuthenticated) return { name: 'customer-login', query: { redirect: to.fullPath } }
    }
    if (to.name === 'login') {
      const auth = useAuthStore()
      await auth.initialize()
      if (auth.isAuthenticated) return { name: 'dashboard' }
    }
    return true
  }

  const auth = useAuthStore()
  await auth.initialize()
  if (!auth.isAuthenticated) return { name: 'login', query: { redirect: to.fullPath } }
  const permission = to.meta.permission
  if (permission && !auth.hasPermission(permission)) return { name: 'forbidden' }
  return true
})

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter, RouterLink, RouterView } from 'vue-router'
import type { Component } from 'vue'
import {
  Bell, Boxes, ChartColumn, ChevronLeft, ChevronRight, ClipboardList, Command,
  FileInput, FileOutput, History, LayoutDashboard, LogOut, Menu, Moon, Package,
  ScanLine, Search, Settings2, Sun, Truck, Users, Warehouse as WarehouseIcon, X,
} from '@lucide/vue'
import { message } from 'ant-design-vue'
import StatePanel from '../components/StatePanel.vue'
import { useAuthStore } from '../stores/auth'
import { useNotificationsStore } from '../stores/notifications'
import { useUiStore } from '../stores/ui'
import { apiMessage } from '../services/api'
import { useI18n, type TranslationKey } from '../utils/i18n'

interface NavItem { name: string; label: TranslationKey; permission: string; icon: Component }
interface NavGroup { label: TranslationKey; links: NavItem[] }

const auth = useAuthStore()
const notifications = useNotificationsStore()
const ui = useUiStore()
const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const searchText = ref('')
const notificationOpen = ref(false)

const groups = computed<NavGroup[]>(() => [
  { label: 'dashboard', links: [{ name: 'dashboard', label: 'dashboard', permission: 'dashboard.read', icon: LayoutDashboard }] },
  { label: 'catalog', links: [
    { name: 'products', label: 'products', permission: 'products.read', icon: Package },
    { name: 'categories', label: 'categories', permission: 'categories.read', icon: Boxes },
    { name: 'brands', label: 'brands', permission: 'brands.read', icon: Command },
    { name: 'suppliers', label: 'suppliers', permission: 'suppliers.read', icon: Truck },
    { name: 'units', label: 'unit', permission: 'units.read', icon: Boxes },
    { name: 'warehouses', label: 'warehouses', permission: 'warehouses.read', icon: WarehouseIcon },
  ] },
  { label: 'inventory', links: [
    { name: 'stock-in', label: 'stockIn', permission: 'stock-in.read', icon: FileInput },
    { name: 'stock-out', label: 'stockOut', permission: 'stock-out.read', icon: FileOutput },
    { name: 'transfers', label: 'transfers', permission: 'transfers.read', icon: Truck },
    { name: 'stock-count', label: 'stockCount', permission: 'stock-count.read', icon: ClipboardList },
    { name: 'movements', label: 'movements', permission: 'inventory.read', icon: History },
    { name: 'scanner', label: 'scanBarcode', permission: 'products.read', icon: ScanLine },
  ] },
  { label: 'reports', links: [{ name: 'reports', label: 'reports', permission: 'reports.read', icon: ChartColumn }] },
  { label: 'administration', links: [
    { name: 'users', label: 'users', permission: 'users.read', icon: Users },
    { name: 'settings', label: 'settings', permission: 'settings.read', icon: Settings2 },
  ] },
])
const visibleGroups = computed(() => groups.value.map((group) => ({ ...group, links: group.links.filter((item) => auth.hasPermission(item.permission)) })).filter((group) => group.links.length))
const activeTitle = computed(() => String(route.meta.title || 'dashboard') as TranslationKey)
const initials = computed(() => auth.user?.fullName.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase() || 'SS')

function navigateSearch() {
  const q = searchText.value.trim()
  if (!q) return
  void router.push({ name: 'products', query: { q } })
  ui.mobileNavOpen = false
}

async function signOut() {
  try {
    await auth.logout()
    await router.replace({ name: 'login' })
  } catch (cause) {
    message.error(apiMessage(cause, t('errorTitle')))
  }
}

function showNotificationError() {
  if (notifications.error) message.error(notifications.unavailable ? t('featureNotAvailableDescription') : notifications.error)
}

onMounted(() => { void notifications.load() })
watch([notifications.readFilter, notifications.severityFilter], () => { void notifications.load() })
watch(() => ui.isDark, (dark) => document.documentElement.classList.toggle('dark', dark), { immediate: true })
</script>

<template>
  <a-layout class="app-frame" :class="{ 'sidebar-collapsed': ui.sidebarCollapsed }">
    <a-layout-sider :collapsed="ui.sidebarCollapsed" :width="252" :collapsed-width="76" class="app-sidebar" :trigger="null">
      <div class="brand-lockup"><span class="brand-mark"><Boxes :size="21" /></span><div v-if="!ui.sidebarCollapsed" class="brand-copy"><strong>{{ t('brand') }}</strong><small>{{ t('brandSubtitle') }}</small></div><a-button class="sidebar-close mobile-only" type="text" :aria-label="t('hide')" @click="ui.mobileNavOpen = false"><X :size="18" /></a-button></div>
      <div class="warehouse-context" v-if="!ui.sidebarCollapsed"><span class="context-avatar"><WarehouseIcon :size="17" /></span><span><b>{{ auth.warehouses.length === 1 ? auth.warehouses[0].name : t('allWarehouses') }}</b><small>{{ auth.warehouses.length }} {{ t('warehouseCount') }}</small></span><ChevronRight :size="15" /></div>
      <nav class="side-navigation" :aria-label="t('brand')">
        <div v-for="group in visibleGroups" :key="group.label" class="nav-group">
          <div v-if="!ui.sidebarCollapsed" class="nav-group-label">{{ t(group.label) }}</div>
          <RouterLink v-for="item in group.links" :key="item.name" :to="{ name: item.name }" class="nav-link" :class="{ active: route.name === item.name }" :title="ui.sidebarCollapsed ? t(item.label) : undefined" @click="ui.mobileNavOpen = false">
            <component :is="item.icon" :size="18" :stroke-width="1.8" /><span v-if="!ui.sidebarCollapsed">{{ t(item.label) }}</span>
          </RouterLink>
        </div>
      </nav>
      <div class="sidebar-bottom">
        <a-button class="collapse-button desktop-only" type="text" :aria-label="ui.sidebarCollapsed ? t('sidebarExpand') : t('sidebarCollapse')" @click="ui.sidebarCollapsed = !ui.sidebarCollapsed"><ChevronRight v-if="ui.sidebarCollapsed" :size="17" /><ChevronLeft v-else :size="17" /><span v-if="!ui.sidebarCollapsed">{{ t('sidebarCollapse') }}</span></a-button>
        <div class="sidebar-profile"><a-avatar class="profile-avatar">{{ initials }}</a-avatar><div v-if="!ui.sidebarCollapsed" class="profile-info"><strong>{{ auth.user?.fullName }}</strong><small>{{ auth.user?.roles[0] || t('profile') }}</small></div><a-button v-if="!ui.sidebarCollapsed" type="text" :aria-label="t('logout')" @click="signOut"><LogOut :size="17" /></a-button></div>
      </div>
    </a-layout-sider>
    <div v-if="ui.mobileNavOpen" class="mobile-scrim" @click="ui.mobileNavOpen = false"></div>
    <a-layout class="main-layout">
      <a-layout-header class="topbar">
        <div class="topbar-leading"><a-button class="mobile-only" type="text" :aria-label="t('sidebarExpand')" @click="ui.mobileNavOpen = !ui.mobileNavOpen"><Menu :size="20" /></a-button><div class="breadcrumb"><span>{{ t('brand') }}</span><span>/</span><strong>{{ t(activeTitle) }}</strong></div></div>
        <div class="topbar-tools">
          <a-input-search v-model:value="searchText" class="global-search" :placeholder="t('search')" @search="navigateSearch" @press-enter="navigateSearch"><template #prefix><Search :size="16" /></template></a-input-search>
          <a-popover v-model:open="notificationOpen" trigger="click" placement="bottomRight" overlay-class-name="notification-popover">
            <template #content><div class="notification-panel"><div class="notification-heading"><strong>{{ t('notifications') }}</strong><span>{{ notifications.unreadCount }}</span><a-button size="small" type="link" :disabled="!notifications.unreadCount || notifications.unavailable" @click="notifications.markAllRead">{{ t('markAllRead') }}</a-button></div><div class="notification-filters"><a-select v-model:value="notifications.readFilter" size="small" :aria-label="t('readStatus')"><a-select-option value="all">{{ t('allNotifications') }}</a-select-option><a-select-option value="unread">{{ t('unread') }}</a-select-option><a-select-option value="read">{{ t('read') }}</a-select-option></a-select><a-select v-model:value="notifications.severityFilter" size="small" allow-clear :aria-label="t('severity')"><a-select-option value="INFO">INFO</a-select-option><a-select-option value="WARNING">WARNING</a-select-option><a-select-option value="CRITICAL">CRITICAL</a-select-option></a-select></div><StatePanel v-if="notifications.loading" state="loading" compact /><StatePanel v-else-if="notifications.error" state="error" compact :title="notifications.unavailable ? t('featureNotAvailableTitle') : t('errorTitle')" :description="notifications.unavailable ? t('featureNotAvailableDescription') : notifications.error" @retry="notifications.load" /><div v-else-if="!notifications.items.length" class="notification-empty">{{ t('noNotifications') }}</div><button v-for="item in notifications.items" :key="item.id" class="notification-item" :class="{ unread: !item.readAt }" @click="notifications.markRead(item.id)"><span class="notification-severity" :class="`severity-${item.level.toLowerCase()}`"></span><span><b>{{ item.title }}</b><small>{{ item.message }}</small></span></button></div></template>
            <a-badge :count="notifications.unreadCount" :overflow-count="99"><a-button type="text" :aria-label="t('notifications')" @click="showNotificationError"><Bell :size="19" /></a-button></a-badge>
          </a-popover>
          <a-button type="text" :aria-label="t('theme')" @click="ui.toggleTheme"><Sun v-if="ui.isDark" :size="18" /><Moon v-else :size="18" /></a-button>
          <a-button class="language-toggle" type="text" :aria-label="t('language')" @click="ui.toggleLocale">{{ ui.locale === 'th' ? 'EN' : 'TH' }}</a-button>
          <a-dropdown :trigger="['click']"><a-button class="top-avatar" type="text">{{ initials }}<span class="avatar-name">{{ auth.user?.fullName }}</span></a-button><template #overlay><a-menu><a-menu-item key="profile"><Users :size="15" /> {{ t('profile') }}</a-menu-item><a-menu-divider /><a-menu-item key="logout" @click="signOut"><LogOut :size="15" /> {{ t('logout') }}</a-menu-item></a-menu></template></a-dropdown>
        </div>
      </a-layout-header>
      <a-layout-content class="page-content"><RouterView /></a-layout-content>
    </a-layout>
  </a-layout>
</template>

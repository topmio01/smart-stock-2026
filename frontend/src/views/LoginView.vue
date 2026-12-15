<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowRightOutlined,
  BoxPlotOutlined,
  GlobalOutlined,
  LockOutlined,
  BulbOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
} from '@ant-design/icons-vue'
import { message, type Rule } from 'ant-design-vue'
import { useAuthStore } from '../stores/auth'
import { useUiStore } from '../stores/ui'
import { useI18n } from '../utils/i18n'

const auth = useAuthStore()
const ui = useUiStore()
const route = useRoute()
const router = useRouter()
const { t } = useI18n()

const error = ref('')
const form = reactive({ email: '', password: '' })
const rules: Record<string, Rule[]> = {
  email: [
    { required: true, message: t('validationRequired'), trigger: 'blur' },
    { type: 'email', message: 'Please enter a valid email address.', trigger: ['blur', 'change'] },
  ],
  password: [{ required: true, message: t('validationRequired'), trigger: 'blur' }],
}

async function submit() {
  error.value = ''
  try {
    await auth.login(form.email.trim(), form.password)
    const destination = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/') && !route.query.redirect.startsWith('//')
      ? route.query.redirect
      : { name: 'dashboard' }
    await router.replace(destination)
    message.success(t('loginSuccess'))
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('loginError')
  }
}
</script>

<template>
  <main class="relative flex min-h-screen items-center justify-center overflow-hidden bg-[var(--canvas)] px-4 py-8 sm:px-6">
    <div class="pointer-events-none absolute -left-24 bottom-8 h-56 w-56 rounded-full border border-indigo-100/80" />
    <div class="pointer-events-none absolute -right-28 top-10 h-72 w-72 rounded-full border border-emerald-100/80" />

    <div class="absolute right-4 top-4 z-10 flex items-center gap-1 sm:right-6 sm:top-6">
      <a-tooltip :title="t('language')">
        <a-button type="text" shape="circle" :aria-label="t('language')" @click="ui.toggleLocale">
          <GlobalOutlined />
        </a-button>
      </a-tooltip>
      <a-tooltip :title="t('theme')">
        <a-button type="text" shape="circle" :aria-label="t('theme')" @click="ui.toggleTheme">
          <BulbOutlined />
        </a-button>
      </a-tooltip>
    </div>

    <a-card :bordered="false" class="auth-card relative z-[1] w-full max-w-[440px] overflow-hidden rounded-3xl shadow-[0_24px_80px_rgba(32,47,95,0.12)]">
      <div class="flex flex-col gap-7 p-6 sm:p-10">
        <header class="flex items-center gap-3">
          <a-avatar :size="48" class="!flex !items-center !justify-center !bg-gradient-to-br !from-indigo-400 !to-indigo-600 !text-white !shadow-lg !shadow-indigo-200">
            <template #icon><BoxPlotOutlined /></template>
          </a-avatar>
          <div class="flex min-w-0 flex-col leading-tight">
            <span class="text-base font-bold tracking-wide text-[var(--ink)]">{{ t('brand') }}</span>
            <span class="mt-1 text-xs text-[var(--muted)]">{{ t('brandSubtitle') }}</span>
          </div>
        </header>

        <section class="flex flex-col gap-2">
          <span class="flex items-center gap-1.5 text-[10px] font-bold tracking-[0.14em] text-[var(--primary)]">
            <SafetyCertificateOutlined /> SECURE WORKSPACE
          </span>
          <h1 class="m-0 text-3xl font-bold tracking-tight text-[var(--ink)]">{{ t('loginTitle') }}</h1>
          <p class="m-0 text-sm text-[var(--muted)]">{{ t('loginSubtitle') }}</p>
        </section>

        <a-alert v-if="error" type="error" show-icon closable :message="error" @close="error = ''" />

        <a-form :model="form" :rules="rules" layout="vertical" required-mark="optional" class="auth-form" @finish="submit">
          <a-form-item :label="t('email')" name="email">
            <a-input v-model:value="form.email" size="large" type="email" autocomplete="username" placeholder="name@company.com">
              <template #prefix><UserOutlined /></template>
            </a-input>
          </a-form-item>

          <a-form-item :label="t('password')" name="password">
            <a-input-password v-model:value="form.password" size="large" autocomplete="current-password">
              <template #prefix><LockOutlined /></template>
            </a-input-password>
          </a-form-item>

          <a-button html-type="submit" type="primary" size="large" block :loading="auth.isLoading" class="!mt-2 !h-11 !rounded-xl !font-semibold">
            <template #icon><ArrowRightOutlined v-if="!auth.isLoading" /></template>
            {{ auth.isLoading ? t('signingIn') : t('signIn') }}
          </a-button>
        </a-form>

        <footer class="flex items-center justify-center gap-2 border-t border-[var(--border)] pt-5 text-[11px] text-[var(--muted)]">
          <SafetyCertificateOutlined />
          <span>{{ ui.locale === 'th' ? 'เซสชันปลอดภัย · เขตเวลา Asia/Bangkok' : 'Secure session · Asia/Bangkok timezone' }}</span>
        </footer>
      </div>
    </a-card>
  </main>
</template>

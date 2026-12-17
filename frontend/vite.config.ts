import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  server: {
    // Docker bind mounts on Windows may not forward filesystem events reliably.
    // Polling keeps Vite HMR working without restarting the frontend container.
    watch: {
      usePolling: true,
      interval: 150,
    },
    proxy: {
      '/api/v1': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:3000',
        changeOrigin: true,
        cookieDomainRewrite: '',
      },
    },
  },
})

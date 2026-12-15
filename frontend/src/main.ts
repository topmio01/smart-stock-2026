import { createApp } from 'vue'
import { createPinia } from 'pinia'
import Antd from 'ant-design-vue'
import 'ant-design-vue/dist/reset.css'
import './style.css'
import './role-permissions.css'
import App from './App.vue'
import { router } from './router'

createApp(App).use(createPinia()).use(Antd).use(router).mount('#app')

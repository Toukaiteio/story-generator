import { createApp } from 'vue'
import { createPinia } from 'pinia'
import router from './router'
import App from './App.vue'
import { i18n } from './i18n'
import { initPwa } from './composables/usePwa'

import './assets/styles/main.css'
import './assets/styles/scrollbar.css'
import './assets/styles/transitions.css'

initPwa()

const app = createApp(App)
app.use(createPinia())
app.use(i18n)
app.use(router)
app.mount('#app')

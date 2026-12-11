import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { installLibrary } from './library'
import Shell from './Shell.vue'
import router from './router'
import { applyTheme } from './core/workspace'
import '@fontsource/barlow/400.css'
import '@fontsource/barlow/600.css'
import '@fontsource/ibm-plex-mono/600.css'
import './styles/base.css'
import './styles/layout.css'
import './styles/results.css'
import './styles/inventory.css'

applyTheme()
const app = createApp(Shell).use(createPinia()).use(router)
installLibrary(app)
app.mount('#app')

import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import { errorReporter } from './release/error-reporter'
import { RELEASE_VERSION } from './release/release-meta'
import './styles/global.css'

// 运营概览等工作台页面的全局报错采集：报告带发布版本，先落本地队列再投递。
errorReporter.install()

const app = createApp(App)
app.use(router)
app.mount('#app')

const versionTag = document.querySelector<HTMLElement>('#release-version')
if (versionTag) versionTag.textContent = `发布版本 ${RELEASE_VERSION}`

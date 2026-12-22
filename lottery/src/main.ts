// pinia
import { createPinia } from 'pinia'
// pinia持久化
import piniaPluginPersist from 'pinia-plugin-persist'
import * as THREE from 'three'
import { createApp } from 'vue'
import VueDOMPurifyHTML from 'vue-dompurify-html'
import svgIcon from '@/components/SvgIcon/index.vue'
import i18n from '@/locales/i18n'
// svg全局组件// 路由
import router from '@/router'
import { useGlobalConfig } from '@/store/globalConfig'
import { bootstrapPersistence, repairPrizeRoundData, startPersistenceLoop } from '@/utils/persistence'
import App from './App.vue'
import './style.css'
import './style/markdown.css'
import './style/style.scss'
// 全局svg组件
import 'virtual:svg-icons-register'

// 在应用初始化时尽早设置主题和字体，避免页面加载时的闪烁
function initializeThemeAndFont() {
    try {
        // 从localStorage获取全局配置
        const globalConfigStr = localStorage.getItem('globalConfig')

        if (globalConfigStr) {
            const storageData = JSON.parse(globalConfigStr)
            // 根据persist策略，数据存储在globalConfig属性下
            const globalConfig = storageData.globalConfig || storageData

            // 设置主题
            if (globalConfig.theme?.name) {
                const html = document.documentElement
                html.setAttribute('data-theme', globalConfig.theme.name)
            }

            // 设置字体
            if (globalConfig.theme?.font) {
                // 更新CSS变量
                document.documentElement.style.setProperty('--app-font-family', `"${globalConfig.theme.font}", -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`)
            }
        }
    }
    catch (e) {
        console.warn('Failed to set initial theme and font:', e)
    }
}

async function boot() {
    const isMobileControlPage = window.location.pathname.includes('/lottery/mobile')
    // 手机领奖页同样是独立页面：只通过领奖接口读取中奖名单，不加载整套抽奖配置，也不启动多屏同步自动保存
    const isStandaloneMobilePage = isMobileControlPage || window.location.pathname.includes('/lottery/claim')

    // 手机遥控页/领奖页是独立页面，不加载抽奖配置，也不启动多屏同步刷新
    if (!isStandaloneMobilePage) {
        // 先探测本地 Node 服务；服务端有数据时先恢复到浏览器，再挂载应用
        try {
            await bootstrapPersistence()
            // 统一按中奖名额补齐轮次并重算奖项进度，修复历史进度与名单不一致
            await repairPrizeRoundData()
        }
        catch (e) {
            console.warn('[boot] 初始化数据同步失败', e)
        }
        initializeThemeAndFont()
    }

    const app = createApp(App)
    const pinia = createPinia()
    pinia.use(piniaPluginPersist)

    app.config.globalProperties.$THREE = THREE // 挂载到原型
    app.component('svg-icon', svgIcon)
    app.use(router)
    app.use(VueDOMPurifyHTML)
    app.use(pinia)
    // 兼容旧版持久化数据：补齐音乐默认配置，并把旧版 LOGO 默认位置迁移为左上角
    if (!isStandaloneMobilePage) {
        try {
            useGlobalConfig(pinia).ensureGlobalConfigDefaults()
        }
        catch (e) {
            console.warn('初始化全局配置默认值失败', e)
        }
    }
    app.use(i18n)
    app.mount('#app')

    // 应用挂载后启动自动保存与多屏同步
    if (!isStandaloneMobilePage) {
        startPersistenceLoop()
    }
}

boot()
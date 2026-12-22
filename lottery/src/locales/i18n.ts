// i18n配置：本系统仅保留简体中文
import { createI18n } from 'vue-i18n'
import zhCn from './zhCn'

export type Language = 'zhCn'

export const languageList = [
    {
        key: 'zhCn',
        name: '中文',
        flag: 'zh-cn',
    },
]
export const browserLanguage: Language = 'zhCn'
// 创建i18n
const i18n = createI18n({
    locale: 'zhCn',
    legacy: false,
    messages: {
        zhCn,
    },
})

export default i18n
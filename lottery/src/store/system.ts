import { defineStore } from 'pinia'
export const useSystem = defineStore('system', {
    state() {
        return {
            isMobile: false,
            isChrome: true,
            /** 纯净模式：隐藏抽奖页所有控制按钮，仅保留画面 */
            pureMode: false,
        }
    },
    getters: {
        getIsMobile(state) {
            return state.isMobile
        },
        getIsChrome(state) {
            return state.isChrome
        },
        getPureMode(state) {
            return state.pureMode
        },
    },
    actions: {
        setIsMobile(isMobile: boolean) {
            this.isMobile = isMobile
        },
        setIsChrome(isChrome: boolean) {
            this.isChrome = isChrome
        },
        setPureMode(pureMode: boolean) {
            this.pureMode = pureMode
        },
    },
    persist: {
        enabled: true,
        strategies: [
            {
                storage: localStorage,
                key: 'systemConfig',
                paths: ['pureMode'],
            },
        ],
    },
})
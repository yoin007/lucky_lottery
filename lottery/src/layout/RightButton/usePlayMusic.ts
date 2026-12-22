import type { IMusic } from '@/types/storeType'
import { storeToRefs } from 'pinia'
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import useStore from '@/store'
import { getBackendMode } from '@/utils/backendMode'
import {
    initBackgroundMusic,
    isBgPlaying,
    pauseBackgroundOnLeave,
    preloadEffectMusic,
    stopAllMusic,
    toggleBackgroundMusic,
} from '@/utils/musicPlayer'

export function usePlayMusic() {
    const globalConfig = useStore().globalConfig
    const { getGlobalConfig: cfg } = storeToRefs(globalConfig)
    const route = useRoute()

    const bgMusic = computed<IMusic | null>(() => (cfg.value.bgMusic as IMusic) || null)
    const startMusic = computed<IMusic | null>(() => (cfg.value.startMusic as IMusic) || null)
    const endMusic = computed<IMusic | null>(() => (cfg.value.endMusic as IMusic) || null)

    // 提前加载开始/结束抽奖音效，避免点击时才请求和解码导致延迟
    watch(
        () => [startMusic.value?.url || '', endMusic.value?.url || ''],
        () => {
            preloadEffectMusic(startMusic.value, 'start')
            preloadEffectMusic(endMusic.value, 'end')
        },
        { immediate: true },
    )
    const currentMusic = computed(() => ({
        item: bgMusic.value,
        paused: !isBgPlaying.value,
    }))

    function playMusic(item?: IMusic | null) {
        toggleBackgroundMusic(item || bgMusic.value)
    }

    function nextPlay() {
        // 背景音乐在音乐管理页面指定，抽奖页播放按钮只控制当前背景音乐的播放/暂停
    }

    const isHomePage = () => route.name === 'Home' || route.path === '/lottery/home'

    watch(
        () => [isHomePage(), bgMusic.value?.url || ''],
        ([isHome]) => {
            if (isHome) {
                initBackgroundMusic(bgMusic.value, true)
            }
            else {
                pauseBackgroundOnLeave()
            }
        },
        { immediate: true },
    )

    // 本地服务断开后立即停止浏览器内所有音乐（页面仍开着时音频由浏览器播放，不会随服务退出而自动停止）
    let serviceCheckTimer: any = null
    let serviceWasOnline = true

    async function checkServiceOnline() {
        if (getBackendMode() !== 'server')
            return
        try {
            const resp = await fetch('/api/health', { cache: 'no-store' })
            if (!resp.ok)
                throw new Error('offline')
            serviceWasOnline = true
        }
        catch {
            if (serviceWasOnline) {
                serviceWasOnline = false
                stopAllMusic()
            }
            else {
                stopAllMusic()
            }
        }
    }

    onMounted(() => {
        checkServiceOnline()
        serviceCheckTimer = setInterval(checkServiceOnline, 2000)
    })

    onUnmounted(() => {
        clearInterval(serviceCheckTimer)
        serviceCheckTimer = null
        stopAllMusic()
    })

    return {
        currentMusic,
        playMusic,
        nextPlay,
    }
}
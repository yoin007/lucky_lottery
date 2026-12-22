import type { IMusic } from '@/types/storeType'
import { ref } from 'vue'

export type EffectMusicType = 'start' | 'end'

const bgAudio = new Audio()
bgAudio.loop = true

let bgCurrentUrl = ''
let bgSuspendedByEffect = false
let bgUserPaused = false
let bgRetryHandler: (() => void) | null = null
let effectAudio: HTMLAudioElement | null = null
/** 开始/结束音效预加载池：页面加载后提前解码，点击时直接播放，减少延迟和起播爆音 */
const effectPool = new Map<EffectMusicType, { url: string, audio: HTMLAudioElement }>()

export const isBgPlaying = ref(false)
export const isEffectPlaying = ref(false)
export const effectPlayingType = ref<EffectMusicType | null>(null)

function getUrl(item?: IMusic | null): string {
    if (!item)
        return ''
    return typeof item.url === 'string' ? item.url : ''
}

function removeRetryListener() {
    if (bgRetryHandler) {
        document.removeEventListener('pointerdown', bgRetryHandler)
        bgRetryHandler = null
    }
}

function scheduleRetryOnUserGesture() {
    if (bgRetryHandler)
        return
    bgRetryHandler = () => {
        removeRetryListener()
        if (bgSuspendedByEffect || bgUserPaused || !bgCurrentUrl)
            return
        stopEffectMusic()
        stopPreviewMusic()
        bgAudio.play().then(() => {
            isBgPlaying.value = true
        }).catch(() => {})
    }
    document.addEventListener('pointerdown', bgRetryHandler, { once: true })
}

bgAudio.addEventListener('play', () => {
    isBgPlaying.value = true
})
bgAudio.addEventListener('pause', () => {
    isBgPlaying.value = false
})

function applyBgSource(item?: IMusic | null) {
    const url = getUrl(item)
    if (!url)
        return ''
    if (bgCurrentUrl !== url) {
        bgAudio.pause()
        bgAudio.src = url
        bgAudio.loop = true
        bgAudio.currentTime = 0
        bgCurrentUrl = url
        bgUserPaused = false
        bgSuspendedByEffect = false
    }
    return url
}

/** 抽奖页进入时初始化并尝试自动循环播放背景音乐 */
export async function initBackgroundMusic(item?: IMusic | null, autoPlay = true) {
    const url = applyBgSource(item)
    if (!url || !autoPlay)
        return
    if (bgSuspendedByEffect || bgUserPaused)
        return
    stopEffectMusic()
    stopPreviewMusic()
    try {
        await bgAudio.play()
        isBgPlaying.value = true
        removeRetryListener()
    }
    catch {
        isBgPlaying.value = false
        scheduleRetryOnUserGesture()
    }
}

/** 背景音乐播放/暂停按钮 */
export async function toggleBackgroundMusic(item?: IMusic | null) {
    const url = applyBgSource(item)
    if (!url)
        return
    removeRetryListener()
    if (!bgAudio.paused) {
        bgAudio.pause()
        bgUserPaused = true
        isBgPlaying.value = false
        return
    }
    // 只要播放背景音乐，就停止开始/结束音效以及配置页试听等所有其他音乐
    stopEffectMusic()
    stopPreviewMusic()
    bgUserPaused = false
    bgSuspendedByEffect = false
    try {
        await bgAudio.play()
        isBgPlaying.value = true
    }
    catch {
        isBgPlaying.value = false
    }
}

/** 离开抽奖页时暂停背景音乐，不修改人工暂停状态 */
export function pauseBackgroundOnLeave() {
    removeRetryListener()
    if (!bgAudio.paused) {
        bgAudio.pause()
    }
    isBgPlaying.value = false
}

/** 有开奖/结束音乐播放时暂停背景音乐，只能人工点击播放按钮恢复 */
export function suspendBackgroundForEffect() {
    removeRetryListener()
    bgSuspendedByEffect = true
    if (!bgAudio.paused) {
        bgAudio.pause()
    }
    isBgPlaying.value = false
}

export function stopAllMusic() {
    removeRetryListener()
    if (!bgAudio.paused) {
        bgAudio.pause()
    }
    isBgPlaying.value = false
    bgSuspendedByEffect = true
    stopEffectMusic()
    stopPreviewMusic()
}

export function stopEffectMusic() {
    if (effectAudio) {
        effectAudio.onended = null
        effectAudio.onerror = null
        effectAudio.pause()
        effectAudio.currentTime = 0
        effectAudio = null
    }
    isEffectPlaying.value = false
    effectPlayingType.value = null
}

function getPreloadedEffectAudio(type: EffectMusicType, url: string): HTMLAudioElement {
    const existing = effectPool.get(type)
    if (existing && existing.url === url) {
        return existing.audio
    }
    if (existing && effectAudio === existing.audio) {
        stopEffectMusic()
    }
    if (existing) {
        existing.audio.pause()
        existing.audio.removeAttribute('src')
    }
    const audio = new Audio()
    audio.preload = 'auto'
    audio.loop = false
    audio.volume = 0.95
    audio.src = url
    audio.load()
    effectPool.set(type, { url, audio })
    return audio
}

/** 预加载开始/结束抽奖音乐 */
export function preloadEffectMusic(item: IMusic | null | undefined, type: EffectMusicType) {
    const url = getUrl(item)
    if (!url)
        return
    if (effectAudio && effectPlayingType.value === type)
        return
    getPreloadedEffectAudio(type, url)
}

/** 播放开始/结束音乐：停止其他音乐后只播放一次 */
export async function playEffectMusic(item: IMusic | null | undefined, type: EffectMusicType) {
    suspendBackgroundForEffect()
    stopEffectMusic()
    const url = getUrl(item)
    if (!url)
        return
    const audio = getPreloadedEffectAudio(type, url)
    audio.pause()
    audio.currentTime = 0
    audio.loop = false
    audio.volume = 0.95
    effectAudio = audio
    effectPlayingType.value = type
    const finish = () => {
        if (effectAudio === audio) {
            audio.onended = null
            audio.onerror = null
            effectAudio = null
            isEffectPlaying.value = false
            effectPlayingType.value = null
        }
    }
    audio.onended = finish
    audio.onerror = finish
    try {
        await audio.play()
        if (effectAudio !== audio)
            return
        isEffectPlaying.value = true
    }
    catch {
        finish()
    }
}

/** 供音乐管理页面试听使用 */
let previewAudio: HTMLAudioElement | null = null
export async function previewMusic(item: IMusic | null | undefined) {
    if (previewAudio) {
        previewAudio.pause()
        previewAudio = null
    }
    const url = getUrl(item)
    if (!url)
        return
    const audio = new Audio(url)
    previewAudio = audio
    audio.addEventListener('ended', () => {
        if (previewAudio === audio)
            previewAudio = null
    })
    await audio.play().catch(() => {})
}
export function stopPreviewMusic() {
    if (previewAudio) {
        previewAudio.pause()
        previewAudio = null
    }
}
export function getBackgroundAudioState() {
    return {
        playing: isBgPlaying.value,
        paused: bgAudio.paused,
        currentTime: bgAudio.currentTime,
    }
}
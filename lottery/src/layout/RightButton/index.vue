<script setup lang='ts'>
import { useFullscreen } from '@vueuse/core'
import { Eye, EyeOff, Maximize, Minimize, Music, Pause, Play, Trophy } from 'lucide-vue-next'
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import useStore from '@/store'
import { usePlayMusic } from './usePlayMusic'

const system = useStore().system
const { getPureMode: pureMode } = storeToRefs(system)
const { playMusic, currentMusic } = usePlayMusic()
const { isFullscreen, toggle: toggleScreen } = useFullscreen()
const { t } = useI18n()
const router = useRouter()
const route = useRoute()

const visible = computed(() => !(route.meta && route.meta.isMobile))
const isConfigPage = computed(() => route.path.includes('/config'))
const isDisplayPage = computed(() => !isConfigPage.value)
const isHomePage = computed(() => route.name === 'Home' || route.path === '/lottery/home')
const isWinnersPage = computed(() => route.name === 'Winners' || route.path === '/lottery/winners')
// 仅抽奖页和中奖名单页提供纯净模式切换
const canTogglePure = computed(() => ['Home', 'Winners'].includes(String(route.name)))
// 外接屏地址参数 ?pure=1：本窗口强制纯画面，不污染主屏的纯净模式状态
const queryPure = computed(() => route.query.pure === '1')
const effectivePure = computed(() => pureMode.value || queryPure.value)

function enterHome() {
    router.push('/lottery')
}
function enterWinners() {
    router.push('/lottery/winners')
}
function togglePureMode() {
    if (queryPure.value) {
        const q = { ...route.query }
        delete q.pure
        router.replace({ path: route.path, query: q })
        return
    }
    system.setPureMode(!pureMode.value)
}
const hoverRef = ref<HTMLElement | null>(null)
</script>

<template>
  <div v-if="visible">
    <!-- 纯净模式：只留右上角一个极不显眼的退出热区，鼠标移入才显示 -->
    <div v-if="effectivePure && isDisplayPage" class="pure-exit-wrap" @click="togglePureMode">
      <div class="pure-exit-btn" :title="t('tooltip.pureModeExit') || '退出纯净模式'">
        退出纯净模式
      </div>
    </div>
    <div v-else ref="hoverRef" class="flex flex-col gap-3 right-buttons">
      <div class="tooltip tooltip-left" @click="toggleScreen">
        <div
          class="flex items-center justify-center w-10 h-10 p-0 m-0 cursor-pointer setting-container bg-slate-500/50 rounded-l-xl hover:bg-slate-500/80 hover:text-blue-400/90"
        >
          <Minimize v-if="isFullscreen" />
          <Maximize v-else />
        </div>
      </div>
      <div v-if="isConfigPage" class="tooltip tooltip-left" :data-tip="t('tooltip.toHome')">
        <div
          class="flex items-center justify-center w-10 h-10 p-0 m-0 cursor-pointer setting-container bg-slate-500/50 rounded-l-xl hover:bg-slate-500/80 hover:text-blue-400/90"
          @click="enterHome"
        >
          <svg-icon name="home" />
        </div>
      </div>
      <div
        v-if="canTogglePure"
        class="tooltip tooltip-left"
        :data-tip="pureMode ? '退出纯净模式' : '纯净模式（隐藏所有按钮）'"
      >
        <div
          class="flex items-center justify-center w-10 h-10 p-0 m-0 cursor-pointer setting-container bg-slate-500/50 rounded-l-xl hover:bg-slate-500/80 hover:text-blue-400/90"
          @click="togglePureMode"
        >
          <EyeOff v-if="pureMode" :size="18" />
          <Eye v-else :size="18" />
        </div>
      </div>
      <div
        v-if="isHomePage || isWinnersPage"
        class="tooltip tooltip-left"
        :data-tip="currentMusic.item
          ? (currentMusic.paused
            ? `播放背景音乐：${currentMusic.item.name}（会停止其他音乐）`
            : `暂停背景音乐：${currentMusic.item.name}`)
          : '未设置背景音乐'"
      >
        <div
          class="music-control-btn flex items-center justify-center gap-1.5 h-10 px-3 p-0 m-0 cursor-pointer setting-container bg-slate-500/50 rounded-l-xl hover:bg-slate-500/80 hover:text-blue-400/90"
          :class="{ 'is-playing': !currentMusic.paused, 'is-disabled': !currentMusic.item }"
          @click="playMusic(currentMusic.item)"
        >
          <Music :size="16" />
          <span class="text-xs whitespace-nowrap">背景音乐</span>
          <Pause v-if="!currentMusic.paused" :size="14" />
          <Play v-else :size="14" />
        </div>
      </div>
      <div v-if="isHomePage" class="tooltip tooltip-left" data-tip="查看中奖名单">
        <div
          class="flex items-center justify-center w-10 h-10 p-0 m-0 cursor-pointer setting-container bg-slate-500/50 rounded-l-xl hover:bg-slate-500/80 hover:text-blue-400/90"
          @click="enterWinners"
        >
          <Trophy :size="18" />
        </div>
      </div>
      <div v-if="isWinnersPage" class="tooltip tooltip-left" :data-tip="t('tooltip.toHome') || '返回抽奖页'">
        <div
          class="flex items-center justify-center w-10 h-10 p-0 m-0 cursor-pointer setting-container bg-slate-500/50 rounded-l-xl hover:bg-slate-500/80 hover:text-blue-400/90"
          @click="enterHome"
        >
          <svg-icon name="home" />
        </div>
      </div>
    </div>
  </div>
</template>

<style lang='scss' scoped>
.pure-exit-wrap {
    position: fixed;
    top: 0;
    right: 0;
    width: 90px;
    height: 60px;
    z-index: 9999;
    display: flex;
    align-items: flex-start;
    justify-content: flex-end;
    opacity: 0;
    transition: opacity 0.25s;
    cursor: pointer;

    &:hover {
        opacity: 1;
    }

    .pure-exit-btn {
        margin: 10px;
        padding: 4px 10px;
        font-size: 12px;
        color: #fff;
        background: rgba(0, 0, 0, 0.45);
        border-radius: 8px;
        white-space: nowrap;
    }
}
.right-buttons {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 12px;
}
.music-control-btn {
    color: #fff;
    transition: background-color 0.2s, color 0.2s;

    &.is-playing {
        color: #86efac;
    }

    &.is-disabled {
        opacity: 0.55;
        cursor: not-allowed;
    }
}
</style>
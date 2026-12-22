<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import useStore from '@/store'
import { getActiveWinnerSlots } from '@/utils/winnerRecords'

const route = useRoute()
const router = useRouter()
const personConfig = useStore().personConfig
const globalConfig = useStore().globalConfig
const { getAlreadyPersonList: alreadyPersonList } = storeToRefs(personConfig)
const { getGlobalConfig: cfg } = storeToRefs(globalConfig)

const mode = computed(() => (route.query.mode === 'scroll' ? 'scroll' : 'normal'))
const selectedPrizeId = computed(() => (route.query.prizeId ? String(route.query.prizeId) : ''))

const showAvatar = computed(() => !!cfg.value.winnersShowAvatar)
const showUid = computed(() => cfg.value.poolShowUid !== false)
const scrollRef = ref<HTMLElement | null>(null)
const isPaused = ref(false)
let timer: any = null

interface WinnerGroup {
    prizeId: string
    prizeName: string
    users: { uid: string, name: string, avatar: string, zone?: string, department?: string, identity?: string, __slotKey?: string }[]
}

const allGroups = computed<WinnerGroup[]>(() => {
    const map = new Map<string, WinnerGroup>()
    for (const p of alreadyPersonList.value as any[]) {
        // 只展示有效中奖名额，作废名额仍保留在后台记录中但不计入中奖名单和人数
        const slots = getActiveWinnerSlots(p)
        slots.forEach((slot, i) => {
            const key = String(slot.prizeId)
            if (!map.has(key)) {
                map.set(key, { prizeId: key, prizeName: slot.prizeName || '未知奖项', users: [] })
            }
            const user = {
                uid: p.uid || '',
                name: p.name || '',
                avatar: p.avatar || '',
                zone: p.zone,
                department: p.department,
                identity: p.identity,
            }
            const group = map.get(key)!
            const uniqueKey = slot.recordId || `${p.id || p.uid || p.name}-${i}`
            if (!group.users.some((u: any) => u.__slotKey === uniqueKey)) {
                group.users.push({ ...user, __slotKey: uniqueKey } as any)
            }
        })
    }
    return Array.from(map.values())
})

const groups = computed<WinnerGroup[]>(() => {
    if (!selectedPrizeId.value) {
        return allGroups.value
    }
    return allGroups.value.filter(g => g.prizeId === selectedPrizeId.value)
})

const allTotalCount = computed(() => allGroups.value.reduce((sum, g) => sum + g.users.length, 0))

// 大屏滚动
function startScroll() {
    stopScroll()
    if (mode.value !== 'scroll') {
        return
    }
    timer = setInterval(() => {
        if (isPaused.value || !scrollRef.value) {
            return
        }
        const el = scrollRef.value
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
            el.scrollTop = 0
        }
        else {
            el.scrollTop += 1
        }
    }, 30)
}
function stopScroll() {
    if (timer) {
        clearInterval(timer)
        timer = null
    }
}
function togglePause() {
    isPaused.value = !isPaused.value
}
function goHome() {
    router.push('/lottery/home')
}
function selectPrize(id: string) {
    router.replace({ query: { ...route.query, prizeId: id || undefined } })
}

watch(() => [mode.value, selectedPrizeId.value], () => {
    startScroll()
})
onMounted(() => {
    startScroll()
    window.addEventListener('keydown', onKey)
})
onUnmounted(() => {
    stopScroll()
    window.removeEventListener('keydown', onKey)
})
function onKey(e: KeyboardEvent) {
    if (e.key === ' ') {
        e.preventDefault()
        togglePause()
    }
}
</script>

<template>
  <div class="flex flex-col w-screen h-screen overflow-hidden winners-page" :style="{ backgroundColor: cfg.backgroundColor || '#8E1B1B' }">
    <!-- 顶部：标题 + 操作（滚动模式下精简） -->
    <div v-if="mode === 'normal'" class="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-4 md:px-8 md:pb-4 md:pt-6 lg:px-10">
      <div class="min-w-0">
        <h1 class="text-2xl font-extrabold tracking-wider sm:text-3xl lg:text-4xl" :style="{ color: cfg.titleColor || '#FFD54F' }">
          {{ cfg.topTitle }} · 中奖名单
        </h1>
        <p v-if="cfg.subTitle" class="mt-1 text-base sm:text-lg" :style="{ color: cfg.subTitleColor || '#FFF3E0' }">
          {{ cfg.subTitle }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2 md:gap-3">
        <label class="flex items-center gap-2 text-amber-100">
          <span class="text-sm whitespace-nowrap">奖项筛选</span>
          <select
            class="prize-filter-select"
            :value="selectedPrizeId"
            @change="selectPrize(($event.target as HTMLSelectElement).value)"
          >
            <option value="">全部奖项（{{ allTotalCount }}人）</option>
            <option v-for="g in allGroups" :key="g.prizeId" :value="g.prizeId">
              {{ g.prizeName }}（{{ g.users.length }}人）
            </option>
          </select>
        </label>
        <button class="btn btn-sm btn-outline" @click="router.push({ query: { mode: 'scroll', prizeId: selectedPrizeId || undefined } })">
          大屏滚动
        </button>
        <button class="btn btn-sm btn-outline" @click="goHome">
          返回抽奖页
        </button>
      </div>
    </div>
    <div v-else class="fixed top-4 right-4 z-20 opacity-20 transition hover:opacity-90 md:top-6 md:right-10">
      <button class="btn btn-xs btn-outline" @click="togglePause">
        {{ isPaused ? '继续滚动' : '暂停滚动' }}
      </button>
    </div>

    <!-- 名单内容 -->
    <div ref="scrollRef" class="flex-1 min-h-0 px-4 pt-4 pb-8 overflow-y-auto hide-scrollbar winners-scroll md:px-8 md:pb-10 md:pt-6 lg:px-16 lg:py-10">
      <div class="mb-4 text-lg font-bold text-center text-amber-200/90 sm:text-xl md:text-2xl">
        {{ mode === 'scroll' ? `${cfg.topTitle} 中奖名单` : (selectedPrizeId ? groups[0]?.prizeName + ' 中奖名单' : '全部中奖名单') }}
      </div>
      <div v-for="g in groups" :key="g.prizeId" class="mb-8 md:mb-10">
        <div class="flex items-center gap-3 mb-3 md:gap-4 md:mb-5">
          <div class="w-1.5 h-6 rounded bg-amber-400 md:w-2 md:h-8" />
          <h2 class="m-0 text-xl font-bold text-amber-300 sm:text-2xl lg:text-3xl">
            {{ g.prizeName }}
          </h2>
          <span class="text-base text-amber-100/70 md:text-lg">{{ g.users.length }}人</span>
        </div>
        <div v-if="mode === 'scroll'" class="winner-grid">
          <div v-for="(u, i) in g.users" :key="i" class="winner-card">
            <img v-if="showAvatar && u.avatar" :src="u.avatar" class="winner-avatar object-cover rounded-full" alt="">
            <div class="flex flex-col items-center text-center">
              <span v-if="showUid" class="winner-uid text-amber-100/85">{{ u.uid }}</span>
              <span class="winner-name text-white">{{ u.name }}</span>
              <span v-if="cfg.poolShowZone && u.zone" class="text-xs text-amber-100/70 sm:text-sm">{{ u.zone }}</span>
              <span v-if="cfg.poolShowDept && u.department" class="text-xs text-amber-100/70 sm:text-sm">{{ u.department }}</span>
              <span v-if="cfg.poolShowIdentity && u.identity" class="text-xs text-amber-100/70 sm:text-sm">{{ u.identity }}</span>
            </div>
          </div>
        </div>
        <div v-else class="winner-grid">
          <div v-for="(u, i) in g.users" :key="i" class="winner-card">
            <img v-if="showAvatar && u.avatar" :src="u.avatar" class="winner-avatar object-cover rounded-full" alt="">
            <div class="flex flex-col items-center text-center">
              <span v-if="showUid" class="winner-uid text-amber-100/85">{{ u.uid }}</span>
              <span class="winner-name text-white">{{ u.name }}</span>
            </div>
          </div>
        </div>
      </div>
      <div v-if="groups.length === 0" class="py-20 text-center text-2xl text-amber-100/60">
        暂无中奖名单
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.winners-page {
    background-image: radial-gradient(circle at 50% 30%, rgba(255, 255, 255, 0.1) 0%, rgba(0, 0, 0, 0) 45%), radial-gradient(circle at 50% 100%, rgba(0, 0, 0, 0.55) 0%, rgba(0, 0, 0, 0) 60%);
    color: #fff;
}
.winners-scroll {
    scrollbar-width: none;
}
/* 每行最多5人，窗口变窄时自动减少列数 */
.winner-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: clamp(8px, 1vw, 16px);
}
@media (max-width: 1280px) {
    .winner-grid {
        grid-template-columns: repeat(4, minmax(0, 1fr));
    }
}
@media (max-width: 1024px) {
    .winner-grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
}
@media (max-width: 760px) {
    .winner-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}
@media (max-width: 480px) {
    .winner-grid {
        grid-template-columns: 1fr;
    }
}
.winner-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: clamp(6px, 0.7vw, 12px);
    min-width: 0;
    min-height: clamp(120px, 12vw, 200px);
    padding: clamp(12px, 1.4vw, 24px) clamp(10px, 1.2vw, 24px);
    border-radius: clamp(10px, 1vw, 16px);
    background: rgba(30, 8, 8, 0.6);
    border: 1px solid rgba(255, 213, 79, 0.35);
    box-shadow: 0 0 18px rgba(255, 179, 0, 0.15);
}
.winner-avatar {
    width: clamp(36px, 3.6vw, 64px);
    height: clamp(36px, 3.6vw, 64px);
    flex-shrink: 0;
}
.winner-uid {
    max-width: 100%;
    font-size: clamp(18px, 1.8vw, 32px);
    font-weight: 700;
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.winner-name {
    max-width: 100%;
    font-size: clamp(26px, 3.2vw, 56px);
    font-weight: 800;
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.prize-filter-select {
    height: 32px;
    padding: 0 28px 0 10px;
    border: 1px solid rgba(255, 213, 79, 0.55);
    border-radius: 8px;
    background-color: rgba(30, 8, 8, 0.72);
    color: #ffe7a3;
    font-size: 14px;
    outline: none;
    cursor: pointer;
}
.prize-filter-select:focus {
    border-color: #ffd54f;
}
.prize-filter-select option {
    background: #3a0d0d;
    color: #ffe7a3;
}
</style>
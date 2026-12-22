<script setup lang="ts">
import type { MobileAction, MobileLotteryStatus, MobileSnapshot } from '@/utils/mobileControl'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { fetchMobileStatus, sendMobileCommand } from '@/utils/mobileControl'

const snapshot = ref<MobileSnapshot>({
    online: false,
    controllerId: '',
    status: 'init',
    prizeName: '',
    usedCount: 0,
    count: 0,
    canOperate: true,
    ready: false,
    allDone: false,
    updatedAt: 0,
    serverTime: 0,
})

const busy = ref(false)
const pendingTarget = ref<MobileLotteryStatus | null>(null)
const message = ref('')
let sse: EventSource | null = null
let waitTimer: any = null
let pollTimer: any = null
let wakeLock: any = null

const ACTION_LABEL: Record<MobileAction, string> = {
    start: '开始',
    draw: '抽取幸运儿',
    continue: '继续',
}

const currentAction = computed<MobileAction>(() => {
    const st = busy.value && pendingTarget.value ? pendingTarget.value : snapshot.value.status
    if (st === 'running')
        return 'draw'
    if (st === 'end')
        return 'continue'
    return 'start'
})

const buttonLabel = computed(() => ACTION_LABEL[currentAction.value])

const statusHint = computed(() => {
    if (!snapshot.value.online)
        return '等待电脑抽奖页连接…'
    if (!snapshot.value.ready)
        return '抽奖页正在加载…'
    if (snapshot.value.allDone)
        return '当前奖项已抽完，请在后台切换奖项'
    return ''
})

const buttonDisabled = computed(() => {
    return !snapshot.value.online
        || !snapshot.value.ready
        || !snapshot.value.canOperate
        || snapshot.value.allDone
        || busy.value
})

function clearWaitTimer() {
    if (waitTimer) {
        clearTimeout(waitTimer)
        waitTimer = null
    }
}

function finishBusy() {
    busy.value = false
    pendingTarget.value = null
    clearWaitTimer()
}

function applySnapshot(next: MobileSnapshot) {
    if (!next) {
        return
    }
    const prevOnline = snapshot.value.online
    snapshot.value = { ...snapshot.value, ...next }
    if (next.online !== prevOnline) {
        message.value = ''
    }
    if (busy.value) {
        if (next.notice) {
            message.value = next.notice
            finishBusy()
            return
        }
        if (pendingTarget.value && snapshot.value.status === pendingTarget.value && snapshot.value.canOperate && snapshot.value.ready) {
            message.value = ''
            finishBusy()
        }
    }
}

async function refreshStatus() {
    const data = await fetchMobileStatus()
    if (data) {
        applySnapshot(data)
    }
    else {
        snapshot.value.online = false
    }
}

async function onTap() {
    if (busy.value || buttonDisabled.value) {
        return
    }
    const action = currentAction.value
    const target: MobileLotteryStatus = action === 'start' ? 'running' : (action === 'draw' ? 'end' : 'ready')
    message.value = ''
    busy.value = true
    pendingTarget.value = target
    clearWaitTimer()
    let commandId = ''
    try {
        commandId = crypto.randomUUID()
    }
    catch {
        commandId = `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    }
    try {
        navigator.vibrate?.(18)
    }
    catch {}
    const res = await sendMobileCommand(action, commandId)
    if (!res.ok) {
        finishBusy()
        message.value = res.message || '操作失败，请重试'
        await refreshStatus()
        return
    }
    // 防止状态更新丢失：超时后恢复按钮并重新拉取状态
    waitTimer = setTimeout(async () => {
        if (busy.value) {
            finishBusy()
            message.value = '未收到抽奖页响应，请确认电脑上的抽奖页正常运行'
            await refreshStatus()
        }
    }, 12000)
}

function connectSse() {
    if (sse) {
        try {
            sse.close()
        }
        catch {}
    }
    try {
        const phoneId = `phone-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        sse = new EventSource(`/api/events?role=mobile&clientId=${encodeURIComponent(phoneId)}`)
        sse.addEventListener('mobile-status', (ev: any) => {
            try {
                applySnapshot(JSON.parse(ev.data))
            }
            catch {}
        })
        sse.addEventListener('hello', () => {
            refreshStatus()
        })
        sse.onerror = () => {
            // EventSource 会自动重连，轮询兜底
        }
    }
    catch {}
}

async function requestWakeLock() {
    try {
        const nav: any = navigator
        if (nav.wakeLock?.request) {
            wakeLock = await nav.wakeLock.request('screen')
        }
    }
    catch {}
}

function onVisibilityChange() {
    if (document.visibilityState === 'visible') {
        refreshStatus()
        requestWakeLock()
    }
}

onMounted(() => {
    refreshStatus()
    connectSse()
    pollTimer = setInterval(refreshStatus, 4500)
    requestWakeLock()
    document.addEventListener('visibilitychange', onVisibilityChange)
})

onUnmounted(() => {
    clearWaitTimer()
    if (pollTimer) {
        clearInterval(pollTimer)
        pollTimer = null
    }
    if (sse) {
        try {
            sse.close()
        }
        catch {}
        sse = null
    }
    try {
        wakeLock?.release?.()
    }
    catch {}
    wakeLock = null
    document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <div class="mobile-control-page">
    <div class="mobile-control-inner">
      <div class="mobile-control-title">
        幸运抽奖
      </div>

      <div class="mobile-control-info">
        <template v-if="snapshot.online && snapshot.prizeName">
          {{ snapshot.prizeName }} · 已抽{{ snapshot.usedCount }}/{{ snapshot.count }}
        </template>
        <template v-else>
          手机遥控
        </template>
      </div>

      <button
        class="mobile-control-btn"
        :class="[`is-${currentAction}`, { 'is-busy': busy }]"
        :disabled="buttonDisabled"
        @click="onTap"
      >
        <span class="mobile-control-btn-text">{{ buttonLabel }}</span>
        <span v-if="busy" class="mobile-control-wait">同步中</span>
        <span v-else-if="!snapshot.online" class="mobile-control-wait">未连接</span>
      </button>

      <div v-if="statusHint" class="mobile-control-hint">
        {{ statusHint }}
      </div>
      <div v-if="message" class="mobile-control-message">
        {{ message }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.mobile-control-page {
    min-height: 100vh;
    min-height: 100dvh;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    overflow: hidden;
    background:
        radial-gradient(circle at 50% 18%, rgba(255, 193, 7, 0.22) 0%, rgba(255, 193, 7, 0) 34%),
        radial-gradient(circle at 50% 30%, #d32f2f 0%, #8e1414 48%, #3d0808 100%);
    color: #fff3e0;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
}
.mobile-control-inner {
    width: 100%;
    max-width: 420px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
}
.mobile-control-title {
    font-size: 22px;
    font-weight: 700;
    letter-spacing: 4px;
    color: #ffd54f;
    text-shadow: 0 2px 12px rgba(0, 0, 0, 0.35);
}
.mobile-control-info {
    min-height: 24px;
    font-size: 15px;
    color: rgba(255, 243, 224, 0.82);
}
.mobile-control-btn {
    position: relative;
    width: min(76vw, 320px);
    height: min(76vw, 320px);
    border-radius: 50%;
    border: 4px solid rgba(255, 213, 79, 0.85);
    background:
        radial-gradient(circle at 34% 28%, #ffe082 0%, #ffb300 28%, #e53935 68%, #9a1111 100%);
    box-shadow:
        0 0 0 10px rgba(255, 213, 79, 0.12),
        0 0 42px rgba(255, 179, 0, 0.55),
        inset 0 -10px 24px rgba(80, 0, 0, 0.35);
    color: #fffde7;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    cursor: pointer;
    transition: transform 0.12s ease, box-shadow 0.2s ease, opacity 0.2s ease;
    touch-action: manipulation;
}
.mobile-control-btn:active:not(:disabled) {
    transform: scale(0.95);
    box-shadow:
        0 0 0 8px rgba(255, 213, 79, 0.16),
        0 0 26px rgba(255, 179, 0, 0.45),
        inset 0 -6px 18px rgba(80, 0, 0, 0.4);
}
.mobile-control-btn:disabled {
    cursor: default;
    opacity: 0.62;
    filter: saturate(0.7);
}
.mobile-control-btn.is-draw {
    background:
        radial-gradient(circle at 34% 28%, #fff3b0 0%, #ff8f00 26%, #d32f2f 68%, #7f0d0d 100%);
}
.mobile-control-btn.is-continue {
    background:
        radial-gradient(circle at 34% 28%, #fff8e1 0%, #ffca28 26%, #c62828 68%, #7b0e0e 100%);
}
.mobile-control-btn-text {
    font-size: clamp(30px, 9vw, 46px);
    font-weight: 800;
    letter-spacing: 2px;
    text-shadow: 0 3px 10px rgba(80, 0, 0, 0.55);
    line-height: 1.15;
    padding: 0 18px;
}
.mobile-control-wait {
    font-size: 13px;
    letter-spacing: 2px;
    color: rgba(255, 253, 231, 0.85);
}
.mobile-control-hint,
.mobile-control-message {
    min-height: 22px;
    text-align: center;
    font-size: 14px;
    line-height: 1.5;
    padding: 0 8px;
}
.mobile-control-hint {
    color: rgba(255, 243, 224, 0.78);
}
.mobile-control-message {
    color: #ffe082;
    background: rgba(0, 0, 0, 0.28);
    border-radius: 10px;
    padding: 8px 14px;
}
</style>
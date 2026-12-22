<script setup lang="ts">
import type { ClaimItem } from '@/utils/claim'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
    claimLogin,
    claimLogout,
    claimPhotoUrl,
    clearClaimAuth,
    compressImageFileToDataUrl,
    fetchClaimList,
    fetchClaimPasswordStatus,
    submitClaim,
    validateClaimAuth,
} from '@/utils/claim'

// ---------------------------------------------------------------- 领奖授权
const authChecked = ref(false)
const authed = ref(false)
const hasClaimPassword = ref(true)
const pwd = ref('')
const authError = ref('')
const authBusy = ref(false)

async function initAuth() {
    authChecked.value = false
    try {
        const status = await fetchClaimPasswordStatus()
        if (status.ok) {
            hasClaimPassword.value = status.hasPassword
        }
        if (await validateClaimAuth()) {
            authed.value = true
            await refreshList()
        }
        else {
            authed.value = false
        }
    }
    finally {
        authChecked.value = true
    }
}

async function submitPassword() {
    if (authBusy.value) {
        return
    }
    authError.value = ''
    if (!pwd.value) {
        authError.value = '请输入领奖授权密码'
        return
    }
    authBusy.value = true
    try {
        const res = await claimLogin(pwd.value)
        if (!res.ok) {
            authError.value = res.message || '密码错误'
            return
        }
        pwd.value = ''
        authed.value = true
        hasClaimPassword.value = true
        loading.value = true
        await refreshList()
    }
    finally {
        authBusy.value = false
    }
}

async function logoutClaim() {
    await claimLogout()
    authed.value = false
    items.value = []
    pwd.value = ''
    authError.value = ''
    if (pollTimer) {
        clearInterval(pollTimer)
        pollTimer = null
    }
}

function onAuthRequired(message?: string) {
    clearClaimAuth()
    authed.value = false
    items.value = []
    authError.value = message || '授权已失效，请重新输入领奖授权密码'
    loading.value = false
    refreshing.value = false
}

const items = ref<ClaimItem[]>([])
const loading = ref(true)
const refreshing = ref(false)
const errorMsg = ref('')
const prizeFilter = ref('')
const uidKeyword = ref('')
let pollTimer: any = null
let toastTimer: any = null
const toastMsg = ref('')

const prizeOptions = computed(() => {
    const map = new Map<string, { id: string, name: string, total: number, unclaimed: number }>()
    items.value.forEach((item) => {
        if (!map.has(item.prizeId)) {
            map.set(item.prizeId, { id: item.prizeId, name: item.prizeName || '未知奖项', total: 0, unclaimed: 0 })
        }
        const p = map.get(item.prizeId)!
        p.total += 1
        if (!item.claimed) {
            p.unclaimed += 1
        }
    })
    return Array.from(map.values())
})

const claimedCount = computed(() => items.value.filter(item => item.claimed).length)
const unclaimedCount = computed(() => items.value.filter(item => !item.claimed).length)

const filteredItems = computed(() => {
    let list = items.value
    if (prizeFilter.value) {
        list = list.filter(item => item.prizeId === prizeFilter.value)
    }
    const kw = uidKeyword.value.trim().toLowerCase()
    if (kw) {
        list = list.filter(item => String(item.uid || '').toLowerCase().includes(kw))
    }
    return list
})

function showToast(msg: string) {
    toastMsg.value = msg
    if (toastTimer) {
        clearTimeout(toastTimer)
    }
    toastTimer = setTimeout(() => {
        toastMsg.value = ''
    }, 2800)
}

async function refreshList(silent = false) {
    if (!silent) {
        refreshing.value = true
    }
    const res = await fetchClaimList()
    if (res.ok) {
        items.value = res.items
        errorMsg.value = ''
    }
    else if (res.authRequired) {
        onAuthRequired(res.message)
        return
    }
    else if (!silent || items.value.length === 0) {
        errorMsg.value = res.message || '读取中奖名单失败'
    }
    loading.value = false
    refreshing.value = false
}

// ---------------------------------------------------------------- 领取弹窗

const target = ref<ClaimItem | null>(null)
const photoData = ref('')
const photoName = ref('')
const photoLoading = ref(false)
const submitting = ref(false)
const dialogError = ref('')

function openClaim(item: ClaimItem) {
    if (item.claimed) {
        return
    }
    dialogError.value = ''
    photoData.value = ''
    photoName.value = ''
    target.value = item
}

function closeDialog() {
    if (submitting.value) {
        return
    }
    target.value = null
    dialogError.value = ''
}

async function onPhotoChange(ev: Event) {
    const input = ev.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) {
        return
    }
    photoLoading.value = true
    dialogError.value = ''
    try {
        photoData.value = await compressImageFileToDataUrl(file)
        photoName.value = file.name || '领取照片'
    }
    catch (e: any) {
        dialogError.value = e?.message || '图片处理失败，请重新拍照或换一张图片'
    }
    finally {
        photoLoading.value = false
    }
}

function clearPhoto() {
    photoData.value = ''
    photoName.value = ''
}

async function confirmClaim() {
    const item = target.value
    if (!item || submitting.value) {
        return
    }
    submitting.value = true
    dialogError.value = ''
    try {
        const res = await submitClaim(item.recordId, photoData.value || undefined, '手机领奖页')
        if (!res.ok) {
            if (res.authRequired) {
                target.value = null
                onAuthRequired(res.message)
                return
            }
            dialogError.value = res.message || '领取失败，请重试'
            // 若已被他人领取或已作废，刷新列表同步最新状态
            if (res.message && (res.message.includes('已领取') || res.message.includes('作废'))) {
                await refreshList(true)
                if (target.value) {
                    const latest = items.value.find(i => i.recordId === item.recordId)
                    if (latest?.claimed) {
                        target.value = null
                    }
                }
            }
            return
        }
        // 本地立即标记为已领取
        const idx = items.value.findIndex(i => i.recordId === item.recordId)
        if (idx >= 0) {
            items.value[idx] = {
                ...items.value[idx],
                claimed: true,
                claimTime: res.item?.claimTime || items.value[idx].claimTime,
                claimPhoto: res.item?.claimPhoto || '',
            }
        }
        target.value = null
        try {
            navigator.vibrate?.(25)
        }
        catch {}
        showToast(`${item.uid} ${item.name} 领取「${item.prizeName}」成功`)
        refreshList(true)
    }
    catch (e: any) {
        dialogError.value = e?.message || '领取失败，请重试'
    }
    finally {
        submitting.value = false
    }
}

function onVisibilityChange() {
    if (authed.value && document.visibilityState === 'visible') {
        refreshList(true)
    }
}

onMounted(() => {
    initAuth()
    pollTimer = setInterval(() => {
        // 未授权或弹窗打开时不轮询，避免打断输入与填写照片
        if (!authed.value || target.value || document.visibilityState !== 'visible') {
            return
        }
        refreshList(true)
    }, 3500)
    document.addEventListener('visibilitychange', onVisibilityChange)
})

onUnmounted(() => {
    if (pollTimer) {
        clearInterval(pollTimer)
        pollTimer = null
    }
    if (toastTimer) {
        clearTimeout(toastTimer)
        toastTimer = null
    }
    document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<template>
  <div class="claim-page">
    <!-- 授权校验中 -->
    <div v-if="!authChecked" class="claim-empty">
      正在验证领奖授权…
    </div>

    <!-- 领奖授权密码 -->
    <div v-else-if="!authed" class="claim-gate">
      <div class="claim-gate-card">
        <div class="claim-gate-icon">
          🎁
        </div>
        <h1 class="claim-gate-title">
          奖品领取
        </h1>
        <p class="claim-gate-tip">
          {{ hasClaimPassword ? '请输入领奖授权密码后查看中奖名单并领取奖品' : '尚未设置领奖授权密码' }}
        </p>
        <template v-if="hasClaimPassword">
          <input
            v-model="pwd"
            type="password"
            class="claim-gate-input"
            placeholder="领奖授权密码"
            autocomplete="off"
            @keyup.enter="submitPassword"
          >
          <p v-if="authError" class="claim-error claim-gate-error">
            {{ authError }}
          </p>
          <button class="claim-gate-btn" :disabled="authBusy" @click="submitPassword">
            {{ authBusy ? '验证中…' : '进入领奖' }}
          </button>
        </template>
        <p v-else class="claim-gate-notice">
          请联系管理员登录后台，在「密码与安全」中设置领奖授权密码后再扫码领取。
        </p>
      </div>
    </div>

    <template v-else>
      <header class="claim-header">
        <h1 class="claim-title">
          奖品领取
        </h1>
        <p class="claim-subtitle">
          已领取{{ claimedCount }} / 共{{ items.length }}个名额，剩余{{ unclaimedCount }}个待领取
        </p>
        <button class="claim-logout" @click="logoutClaim">
          退出授权
        </button>
      </header>

      <div class="claim-filters">
      <select v-model="prizeFilter" class="claim-select">
        <option value="">
          全部奖项
        </option>
        <option v-for="p in prizeOptions" :key="p.id" :value="p.id">
          {{ p.name }}（待领{{ p.unclaimed }}/{{ p.total }}）
        </option>
      </select>
      <input
        v-model="uidKeyword"
        class="claim-input"
        type="search"
        inputmode="search"
        placeholder="输入编号快速定位"
        autocomplete="off"
      >
    </div>

    <div v-if="loading" class="claim-empty">
      正在加载中奖名单…
    </div>
    <div v-else-if="errorMsg && items.length === 0" class="claim-empty claim-error-text">
      {{ errorMsg }}
      <button class="claim-retry" @click="refreshList()">
        重新加载
      </button>
    </div>
    <div v-else-if="filteredItems.length === 0" class="claim-empty">
      {{ items.length === 0 ? '暂无中奖名单' : '没有匹配的中奖记录' }}
    </div>

    <div v-else class="claim-list">
      <div
        v-for="item in filteredItems"
        :key="item.recordId"
        class="claim-card"
        :class="{ 'is-claimed': item.claimed }"
      >
        <div class="claim-info">
          <div class="claim-name-row">
            <span class="claim-uid">{{ item.uid }}</span>
            <span class="claim-name">{{ item.name }}</span>
          </div>
          <div class="claim-prize">
            {{ item.prizeName }}
            <span v-if="item.roundIndex >= 0" class="claim-round">第{{ item.roundIndex + 1 }}轮</span>
          </div>
          <div v-if="item.claimed" class="claim-time">
            已领取{{ item.claimTime ? ` · ${item.claimTime}` : '' }}
          </div>
          <a
            v-if="item.claimed && item.claimPhoto"
            :href="claimPhotoUrl(item.claimPhoto)"
            target="_blank"
            rel="noopener"
            class="claim-photo-link"
          >
            <img :src="claimPhotoUrl(item.claimPhoto)" class="claim-thumb" alt="领取照片">
            <span>查看领取照片</span>
          </a>
        </div>
        <div class="claim-action">
          <button v-if="!item.claimed" class="claim-btn" @click="openClaim(item)">
            领取奖品
          </button>
          <span v-else class="claim-done">已领取</span>
        </div>
      </div>
    </div>

    <div v-if="refreshing" class="claim-refreshing">
      刷新中…
    </div>

    <!-- 领取确认弹窗 -->
    <div v-if="target" class="claim-mask" @click.self="closeDialog">
      <div class="claim-modal">
        <div class="claim-modal-title">
          确认领取奖品
        </div>
        <div class="claim-modal-person">
          <span class="claim-modal-uid">{{ target.uid }}</span>
          <span class="claim-modal-name">{{ target.name }}</span>
        </div>
        <div class="claim-modal-prize">
          {{ target.prizeName }}<span v-if="target.roundIndex >= 0">（第{{ target.roundIndex + 1 }}轮）</span>
        </div>

        <div class="claim-photo-tip">
          领取照片（非必须）：可直接拍照，也可从相册选择
        </div>
        <div class="claim-photo-actions">
          <label class="claim-photo-btn">
            直接拍照
            <input type="file" accept="image/*" capture="environment" class="claim-file-input" @change="onPhotoChange">
          </label>
          <label class="claim-photo-btn">
            从相册选择
            <input type="file" accept="image/*" class="claim-file-input" @change="onPhotoChange">
          </label>
        </div>
        <div v-if="photoLoading" class="claim-photo-loading">
          图片处理中…
        </div>
        <div v-if="photoData" class="claim-preview-wrap">
          <img :src="photoData" class="claim-preview" alt="领取照片预览">
          <div class="claim-preview-meta">
            <span class="claim-preview-name">{{ photoName }}</span>
            <button class="claim-remove-photo" :disabled="submitting" @click="clearPhoto">
              移除照片
            </button>
          </div>
        </div>
        <div class="claim-warning">
          确认领取后该名额不能作废，请核对姓名与奖项。
        </div>
        <div v-if="dialogError" class="claim-error">
          {{ dialogError }}
        </div>
        <div class="claim-modal-actions">
          <button class="claim-cancel" :disabled="submitting" @click="closeDialog">
            取消
          </button>
          <button class="claim-confirm" :disabled="submitting || photoLoading" @click="confirmClaim">
            {{ submitting ? '提交中…' : '确认领取' }}
          </button>
        </div>
      </div>
    </div>

    <div v-if="toastMsg" class="claim-toast">
      {{ toastMsg }}
    </div>
    </template>
  </div>
</template>

<style scoped>
.claim-page {
    min-height: 100vh;
    min-height: 100dvh;
    padding: 22px 14px 40px;
    background:
        radial-gradient(circle at 50% 0%, rgba(255, 193, 7, 0.18) 0%, rgba(255, 193, 7, 0) 36%),
        linear-gradient(180deg, #a31616 0%, #7c1010 45%, #4a0808 100%);
    color: #fff3e0;
    -webkit-tap-highlight-color: transparent;
}
.claim-header {
    position: relative;
    text-align: center;
    margin-bottom: 16px;
}
.claim-logout {
    position: absolute;
    top: 2px;
    right: 0;
    padding: 5px 10px;
    border-radius: 8px;
    border: 1px solid rgba(255, 213, 79, 0.35);
    background: rgba(30, 8, 8, 0.5);
    color: rgba(255, 231, 163, 0.8);
    font-size: 12px;
    cursor: pointer;
}
.claim-gate {
    min-height: calc(100vh - 62px);
    min-height: calc(100dvh - 62px);
    display: flex;
    align-items: center;
    justify-content: center;
}
.claim-gate-card {
    width: 100%;
    max-width: 420px;
    padding: 28px 22px 24px;
    border-radius: 20px;
    text-align: center;
    background: rgba(34, 8, 8, 0.78);
    border: 1px solid rgba(255, 213, 79, 0.4);
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.4);
}
.claim-gate-icon {
    font-size: 40px;
    line-height: 1;
}
.claim-gate-title {
    margin: 12px 0 0;
    font-size: 26px;
    font-weight: 800;
    letter-spacing: 3px;
    color: #ffd54f;
    text-shadow: 0 2px 12px rgba(0, 0, 0, 0.35);
}
.claim-gate-tip {
    margin: 10px 0 18px;
    font-size: 14px;
    color: rgba(255, 243, 224, 0.85);
}
.claim-gate-input {
    width: 100%;
    height: 46px;
    padding: 0 14px;
    border-radius: 12px;
    border: 1px solid rgba(255, 213, 79, 0.45);
    background: rgba(30, 8, 8, 0.75);
    color: #ffe7a3;
    font-size: 16px;
    outline: none;
    box-sizing: border-box;
}
.claim-gate-input:focus {
    border-color: #ffd54f;
}
.claim-gate-error {
    text-align: left;
}
.claim-gate-btn {
    width: 100%;
    height: 48px;
    margin-top: 4px;
    border-radius: 12px;
    border: 1px solid rgba(255, 213, 79, 0.85);
    background: linear-gradient(180deg, #ffca28 0%, #ff8f00 55%, #e65100 100%);
    color: #4a1500;
    font-size: 17px;
    font-weight: 800;
    letter-spacing: 2px;
    box-shadow: 0 4px 14px rgba(255, 152, 0, 0.35);
    touch-action: manipulation;
    cursor: pointer;
}
.claim-gate-btn:disabled {
    opacity: 0.6;
}
.claim-gate-notice {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: #ffcc80;
}
.claim-title {
    margin: 0;
    font-size: 26px;
    font-weight: 800;
    letter-spacing: 3px;
    color: #ffd54f;
    text-shadow: 0 2px 12px rgba(0, 0, 0, 0.35);
}
.claim-subtitle {
    margin: 8px 0 0;
    font-size: 14px;
    color: rgba(255, 243, 224, 0.85);
}
.claim-filters {
    position: sticky;
    top: 8px;
    z-index: 10;
    display: flex;
    gap: 8px;
    margin-bottom: 14px;
    padding: 10px;
    border-radius: 14px;
    background: rgba(40, 8, 8, 0.82);
    border: 1px solid rgba(255, 213, 79, 0.3);
    backdrop-filter: blur(6px);
}
.claim-select,
.claim-input {
    height: 42px;
    border-radius: 10px;
    border: 1px solid rgba(255, 213, 79, 0.45);
    background: rgba(30, 8, 8, 0.75);
    color: #ffe7a3;
    font-size: 15px;
    padding: 0 10px;
    outline: none;
}
.claim-select {
    flex: 0 0 44%;
    min-width: 0;
}
.claim-input {
    flex: 1 1 auto;
    min-width: 0;
}
.claim-input::placeholder {
    color: rgba(255, 231, 163, 0.55);
}
.claim-select:focus,
.claim-input:focus {
    border-color: #ffd54f;
}
.claim-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
}
.claim-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 14px;
    border-radius: 16px;
    background: rgba(34, 8, 8, 0.68);
    border: 1px solid rgba(255, 213, 79, 0.35);
    box-shadow: 0 2px 14px rgba(0, 0, 0, 0.22);
}
.claim-card.is-claimed {
    opacity: 0.72;
    border-color: rgba(102, 187, 106, 0.45);
}
.claim-info {
    min-width: 0;
    flex: 1 1 auto;
}
.claim-name-row {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
}
.claim-uid {
    font-size: 15px;
    font-weight: 600;
    color: rgba(255, 231, 163, 0.82);
}
.claim-name {
    font-size: 22px;
    font-weight: 800;
    color: #fff;
    letter-spacing: 1px;
}
.claim-prize {
    margin-top: 5px;
    font-size: 14px;
    color: #ffd54f;
}
.claim-round {
    margin-left: 6px;
    padding: 1px 6px;
    font-size: 12px;
    border-radius: 6px;
    background: rgba(255, 213, 79, 0.16);
    color: rgba(255, 231, 163, 0.9);
}
.claim-time {
    margin-top: 5px;
    font-size: 12px;
    color: rgba(200, 245, 200, 0.9);
}
.claim-photo-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    font-size: 12px;
    color: #9ccc9c;
    text-decoration: underline;
}
.claim-thumb {
    width: 44px;
    height: 44px;
    object-fit: cover;
    border-radius: 8px;
    border: 1px solid rgba(255, 213, 79, 0.35);
}
.claim-action {
    flex: 0 0 auto;
}
.claim-btn {
    height: 44px;
    padding: 0 16px;
    border-radius: 12px;
    border: 1px solid rgba(255, 213, 79, 0.85);
    background: linear-gradient(180deg, #ffca28 0%, #ff8f00 55%, #e65100 100%);
    color: #4a1500;
    font-size: 16px;
    font-weight: 800;
    letter-spacing: 1px;
    box-shadow: 0 4px 14px rgba(255, 152, 0, 0.35);
    touch-action: manipulation;
    cursor: pointer;
}
.claim-btn:active {
    transform: scale(0.96);
}
.claim-done {
    display: inline-flex;
    align-items: center;
    height: 44px;
    padding: 0 14px;
    border-radius: 12px;
    font-size: 15px;
    font-weight: 700;
    color: #a5d6a7;
    background: rgba(76, 175, 80, 0.14);
    border: 1px solid rgba(129, 199, 132, 0.4);
}
.claim-empty {
    padding: 60px 16px;
    text-align: center;
    font-size: 16px;
    color: rgba(255, 243, 224, 0.72);
}
.claim-error-text {
    color: #ffab91;
}
.claim-retry {
    display: block;
    margin: 14px auto 0;
    padding: 8px 20px;
    border-radius: 10px;
    border: 1px solid rgba(255, 213, 79, 0.6);
    background: transparent;
    color: #ffe7a3;
    font-size: 14px;
}
.claim-refreshing {
    margin-top: 14px;
    text-align: center;
    font-size: 12px;
    color: rgba(255, 243, 224, 0.5);
}
.claim-mask {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    background: rgba(0, 0, 0, 0.62);
    padding: 12px;
}
.claim-modal {
    width: 100%;
    max-width: 520px;
    max-height: 90vh;
    overflow-y: auto;
    padding: 18px 16px 16px;
    border-radius: 20px 20px 14px 14px;
    background: #2b0b0b;
    border: 1px solid rgba(255, 213, 79, 0.4);
    box-shadow: 0 -8px 40px rgba(0, 0, 0, 0.5);
}
.claim-modal-title {
    font-size: 18px;
    font-weight: 800;
    color: #ffd54f;
    text-align: center;
    letter-spacing: 2px;
}
.claim-modal-person {
    display: flex;
    align-items: baseline;
    justify-content: center;
    gap: 8px;
    margin-top: 14px;
}
.claim-modal-uid {
    font-size: 15px;
    color: rgba(255, 231, 163, 0.85);
}
.claim-modal-name {
    font-size: 24px;
    font-weight: 800;
    color: #fff;
}
.claim-modal-prize {
    margin-top: 4px;
    text-align: center;
    font-size: 15px;
    color: #ffd54f;
}
.claim-photo-tip {
    margin-top: 16px;
    font-size: 13px;
    color: rgba(255, 243, 224, 0.78);
}
.claim-photo-actions {
    display: flex;
    gap: 10px;
    margin-top: 10px;
}
.claim-photo-btn {
    flex: 1 1 0;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 44px;
    border-radius: 12px;
    border: 1px dashed rgba(255, 213, 79, 0.65);
    background: rgba(255, 213, 79, 0.08);
    color: #ffe7a3;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
    touch-action: manipulation;
}
.claim-file-input {
    display: none;
}
.claim-photo-loading {
    margin-top: 8px;
    font-size: 12px;
    color: rgba(255, 243, 224, 0.65);
}
.claim-preview-wrap {
    display: flex;
    gap: 12px;
    align-items: center;
    margin-top: 12px;
    padding: 10px;
    border-radius: 14px;
    background: rgba(0, 0, 0, 0.28);
}
.claim-preview {
    width: 96px;
    height: 96px;
    object-fit: cover;
    border-radius: 10px;
    border: 1px solid rgba(255, 213, 79, 0.35);
}
.claim-preview-meta {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
}
.claim-preview-name {
    font-size: 12px;
    color: rgba(255, 243, 224, 0.7);
    word-break: break-all;
}
.claim-remove-photo {
    align-self: flex-start;
    padding: 5px 12px;
    border-radius: 8px;
    border: 1px solid rgba(255, 138, 128, 0.6);
    background: transparent;
    color: #ff8a80;
    font-size: 13px;
}
.claim-warning {
    margin-top: 12px;
    padding: 8px 10px;
    border-radius: 10px;
    font-size: 12px;
    line-height: 1.5;
    color: #ffe082;
    background: rgba(255, 193, 7, 0.1);
}
.claim-error {
    margin-top: 10px;
    padding: 8px 10px;
    border-radius: 10px;
    font-size: 13px;
    color: #ffab91;
    background: rgba(244, 67, 54, 0.14);
}
.claim-modal-actions {
    display: flex;
    gap: 10px;
    margin-top: 16px;
}
.claim-cancel,
.claim-confirm {
    flex: 1 1 0;
    height: 46px;
    border-radius: 12px;
    font-size: 16px;
    font-weight: 700;
    cursor: pointer;
    touch-action: manipulation;
}
.claim-cancel {
    border: 1px solid rgba(255, 243, 224, 0.35);
    background: transparent;
    color: rgba(255, 243, 224, 0.85);
}
.claim-confirm {
    border: 1px solid rgba(255, 213, 79, 0.85);
    background: linear-gradient(180deg, #ffca28 0%, #ff8f00 55%, #e65100 100%);
    color: #4a1500;
    box-shadow: 0 4px 14px rgba(255, 152, 0, 0.35);
}
.claim-cancel:disabled,
.claim-confirm:disabled,
.claim-remove-photo:disabled {
    opacity: 0.55;
}
.claim-toast {
    position: fixed;
    left: 50%;
    bottom: 40px;
    transform: translateX(-50%);
    z-index: 120;
    max-width: 86vw;
    padding: 10px 18px;
    border-radius: 999px;
    background: rgba(20, 60, 24, 0.94);
    border: 1px solid rgba(129, 199, 132, 0.7);
    color: #e8f5e9;
    font-size: 14px;
    text-align: center;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.4);
}
</style>
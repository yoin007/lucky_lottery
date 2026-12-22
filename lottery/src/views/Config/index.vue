<script setup lang="ts">
import dayjs from 'dayjs'
import QRCode from 'qrcode'
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { getAuthHeader } from '@/utils/auth'
import { getBackendMode } from '@/utils/backendMode'
import { flushSnapshotNow } from '@/utils/persistence'
import { configRoutes } from '../../router'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const menuList = ref<any[]>(configRoutes.children)
const currentYear = dayjs().year()
const saving = ref(false)
const saveMsg = ref('')
const saveErr = ref('')
const mobileUrl = ref('')
const mobileQr = ref('')
const mobileQrError = ref('')
const mobileLanEnabled = ref(true)
const mobileQrLoading = ref(true)
const qrEnlarged = ref(false)
const tipEnlarged = ref(false)
const tipQrUrl = '/lottery/static/images/zanshang.jpg'
const tipQrFailed = ref(false)

async function loadMobileQr() {
    mobileQrLoading.value = true
    mobileQrError.value = ''
    let url = ''
    try {
        if (getBackendMode() === 'server') {
            const headers: Record<string, string> = {}
            const auth = getAuthHeader()
            if (auth) {
                headers.Authorization = auth
            }
            const res = await fetch('/api/mobile/info', { headers, cache: 'no-store' })
            if (res.ok) {
                const data = await res.json()
                url = String(data?.url || '')
                mobileLanEnabled.value = data?.lanEnabled !== false
            }
        }
        if (!url) {
            url = `${window.location.origin}/lottery/mobile`
        }
        mobileUrl.value = url
        mobileQr.value = await QRCode.toDataURL(url, {
            width: 420,
            margin: 1,
            errorCorrectionLevel: 'M',
            color: { dark: '#111827', light: '#ffffff' },
        })
    }
    catch (e: any) {
        mobileQrError.value = e?.message || '二维码生成失败'
    }
    finally {
        mobileQrLoading.value = false
    }
}

onMounted(loadMobileQr)

async function saveAndRefresh() {
    saving.value = true
    saveMsg.value = ''
    saveErr.value = ''
    try {
        const res = await flushSnapshotNow()
        if (!res.ok) {
            throw new Error(res.message || '保存失败')
        }
        if (getBackendMode() === 'server') {
            const headers: Record<string, string> = {}
            const auth = getAuthHeader()
            if (auth) {
                headers.Authorization = auth
            }
            const r = await fetch('/api/refresh', { method: 'POST', headers })
            if (!r.ok) {
                let msg = `刷新抽奖页失败（${r.status}）`
                try {
                    const j = await r.json()
                    if (j?.message) {
                        msg = j.message
                    }
                }
                catch {}
                throw new Error(msg)
            }
        }
        try {
            localStorage.setItem('lotteryRefreshPing', String(Date.now()))
        }
        catch {}
        saveMsg.value = '已保存，抽奖页已刷新'
    }
    catch (e: any) {
        saveErr.value = e?.message || '保存或刷新失败'
    }
    finally {
        saving.value = false
    }
}

function cleanMenuList(menu: any) {
    const newList = menu
    for (let i = 0; i < newList.length; i++) {
        if (newList[i].children) {
            cleanMenuList(newList[i].children)
        }
        if (!newList[i].meta) {
            newList.splice(i, 1)
            i--
        }
    }

    return newList
}

menuList.value = cleanMenuList(menuList.value)

function skip(path: string) {
    router.push(path)
}
</script>

<template>
  <div class="flex min-h-[calc(100%-280px)]">
    <div class="flex flex-col w-56 min-w-56 mr-3">
      <div class="sticky top-0 z-10 p-2 rounded-t-xl bg-base-200">
        <button class="w-full btn btn-warning btn-sm" :disabled="saving" @click="saveAndRefresh">
          {{ saving ? '保存中...' : '保存并刷新抽奖页' }}
        </button>
        <p v-if="saveMsg" class="mt-2 text-xs text-success">
          {{ saveMsg }}
        </p>
        <p v-if="saveErr" class="mt-2 text-xs text-error">
          {{ saveErr }}
        </p>
      </div>
    <ul class="flex-1 w-full m-0 menu bg-base-200 pt-2">
      <li v-for="item in menuList" :key="item.name">
        <details v-if="item.children && !item.meta.hidden" open>
          <summary>{{ item.meta.title }}</summary>
          <ul>
            <li v-for="subItem in item.children" :key="subItem.name">
              <details v-if="subItem.children" open>
                <summary>{{ subItem.meta!.title }}</summary>
                <ul>
                  <li v-for="subSubItem in subItem.children" :key="subSubItem.name">
                    <a
                      :style="subSubItem.name === route.name ? 'background-color:rgba(12,12,12,0.2)' : ''"
                      @click="skip(subItem.path)"
                    >{{
                      subSubItem.meta!.title }}</a>
                  </li>
                </ul>
              </details>
              <a
                v-else :style="subItem.name === route.name ? 'background-color:rgba(12,12,12,0.2)' : ''"
                @click="skip(subItem.path)"
              >{{
                subItem.meta!.title }}</a>
            </li>
          </ul>
        </details>
        <a
          v-else-if="!item.meta.hidden" :style="item.name === route.name ? 'background-color:rgba(12,12,12,0.2)' : ''"
          @click="skip(item.path)"
        >{{ item.meta!.title }}</a>
        <div v-else />
      </li>
    </ul>
      <div class="p-3 mt-2 border rounded-xl bg-base-200 border-base-300">
        <div class="mb-2 text-sm font-bold text-center">
          手机遥控
        </div>
        <div v-if="mobileQr" class="flex flex-col items-center gap-2">
          <button
            class="p-1 bg-white rounded-lg cursor-zoom-in"
            title="点击放大二维码"
            @click="qrEnlarged = true"
          >
            <img :src="mobileQr" alt="手机遥控二维码" class="block w-40 h-40">
          </button>
          <div class="w-full text-[11px] leading-snug break-all text-center text-base-content/70">
            {{ mobileUrl }}
          </div>
          <div class="text-[11px] text-center text-base-content/60">
            手机扫码打开控制页 · 点击放大
          </div>
          <div v-if="!mobileLanEnabled" class="text-[11px] text-center text-warning">
            服务当前仅监听本机，手机可能无法访问
          </div>
        </div>
        <div v-else-if="mobileQrError" class="text-xs text-error">
          {{ mobileQrError }}
        </div>
        <div v-else-if="mobileQrLoading" class="text-xs text-center opacity-60">
          二维码生成中...
        </div>
      </div>
      <div class="p-3 mt-2 border rounded-xl bg-base-200 border-base-300">
        <div class="mb-2 text-sm font-bold text-center text-warning">
          赞赏支持
        </div>
        <div class="flex flex-col items-center gap-2">
          <button
            v-if="!tipQrFailed"
            class="p-1 bg-white rounded-lg cursor-zoom-in"
            title="点击放大赞赏码"
            @click="tipEnlarged = true"
          >
            <img
              :src="tipQrUrl"
              alt="赞赏码"
              class="block object-contain w-40 h-40 rounded"
              @error="tipQrFailed = true"
            >
          </button>
          <div v-else class="w-full text-xs text-center text-warning">
            未找到赞赏码图片
          </div>
          <div class="text-xs leading-relaxed text-center text-base-content/70">
            如果这套抽奖系统帮到了你，欢迎扫码请作者喝杯咖啡，你的支持是持续更新的动力，感谢！
          </div>
          <div class="text-[11px] text-center text-base-content/60">
            点击图片可放大扫码
          </div>
        </div>
      </div>
    </div>
    <router-view class="flex-1 mt-5" />
  </div>
  <footer class="py-6 text-center text-sm text-base-content/60">
    Developed by Tech_T
    <div class="mt-1 text-xs">
      觉得好用？左侧「赞赏支持」扫码请作者喝杯咖啡，感谢支持！
    </div>
  </footer>

  <!-- 二维码放大层，方便手机远距离扫码 -->
  <div
    v-if="qrEnlarged"
    class="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/75"
    @click.self="qrEnlarged = false"
  >
    <div class="p-5 text-center bg-base-100 rounded-2xl max-w-[92vw] shadow-2xl">
      <div class="mb-3 text-lg font-bold">
        手机扫码遥控抽奖
      </div>
      <img
        :src="mobileQr"
        alt="手机遥控二维码"
        class="block p-2 mx-auto bg-white rounded-xl w-[min(76vw,360px)] h-[min(76vw,360px)]"
      >
      <div class="mt-3 text-xs break-all text-base-content/70">
        {{ mobileUrl }}
      </div>
      <button class="mt-4 btn btn-sm btn-outline" @click="qrEnlarged = false">
        关闭
      </button>
    </div>
  </div>

  <!-- 赞赏码放大层，方便扫码打赏 -->
  <div
    v-if="tipEnlarged"
    class="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/75"
    @click.self="tipEnlarged = false"
  >
    <div class="p-5 text-center bg-base-100 rounded-2xl max-w-[92vw] shadow-2xl">
      <div class="mb-3 text-lg font-bold">
        扫码赞赏支持
      </div>
      <img
        :src="tipQrUrl"
        alt="赞赏码"
        class="block p-2 mx-auto bg-white rounded-xl w-[min(76vw,420px)] h-[min(76vw,420px)] object-contain"
      >
      <div class="mt-3 text-xs text-base-content/70">
        如果这套抽奖系统帮到了你，欢迎扫码请作者喝杯咖啡，感谢支持！
      </div>
      <button class="mt-4 btn btn-sm btn-outline" @click="tipEnlarged = false">
        关闭
      </button>
    </div>
  </div>
</template>

<style scoped></style>

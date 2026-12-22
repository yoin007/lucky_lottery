<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import PageHeader from '@/components/PageHeader/index.vue'
import { getAuthHeader } from '@/utils/auth'
import { getBackendMode, refreshServerHealth } from '@/utils/backendMode'
import { flushSnapshotNow, restoreFromServerAndReload, syncState } from '@/utils/persistence'

const serverMode = ref(getBackendMode() === 'server')
const busy = ref(false)
const message = ref('')
const messageType = ref<'ok' | 'err'>('ok')

interface BackupItem { name: string, size: number, mtime: string }
const backups = ref<BackupItem[]>([])
const backupsLoading = ref(false)
const currentRevision = ref(0)
const currentUpdatedAt = ref('')
const healthRefreshing = ref(false)
let healthTimer: any = null

function notify(msg: string, type: 'ok' | 'err' = 'ok') {
    message.value = msg
    messageType.value = type
}

async function apiFetch(url: string, options: RequestInit = {}) {
    const headers: Record<string, string> = { ...(options.headers as any || {}) }
    const auth = getAuthHeader()
    if (auth) {
        headers.Authorization = auth
    }
    if (options.body && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json'
    }
    const res = await fetch(url, { ...options, headers, cache: 'no-store' })
    let data: any = null
    try {
        data = await res.json()
    }
    catch {}
    if (!res.ok) {
        const err: any = new Error(data?.message || `请求失败（${res.status}）`)
        err.status = res.status
        throw err
    }
    return data
}

async function refreshHealth() {
    healthRefreshing.value = true
    try {
        const h = await refreshServerHealth()
        serverMode.value = !!h
        if (h) {
            syncState.revision = Number(h.stateRevision) || 0
            syncState.dataDir = h.dataDir || ''
        }
    }
    finally {
        healthRefreshing.value = false
    }
}

async function loadBackups() {
    if (!serverMode.value) {
        return
    }
    backupsLoading.value = true
    try {
        const data = await apiFetch('/api/backups')
        backups.value = data.backups || []
        currentRevision.value = Number(data.currentRevision) || 0
        currentUpdatedAt.value = data.currentUpdatedAt || ''
    }
    catch (e: any) {
        notify(e.message || '读取备份列表失败', 'err')
    }
    finally {
        backupsLoading.value = false
    }
}

async function saveNow() {
    busy.value = true
    try {
        const res = await flushSnapshotNow()
        if (res.ok) {
            notify('已保存到本地磁盘')
            await loadBackups()
        }
        else {
            notify(res.message || '保存失败', 'err')
        }
    }
    finally {
        busy.value = false
    }
}

async function restoreBackup(item: BackupItem) {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`确定用备份「${item.name}」覆盖当前数据吗？当前状态会先自动备份一份。`)) {
        return
    }
    busy.value = true
    try {
        await apiFetch('/api/state/restore', {
            method: 'POST',
            body: JSON.stringify({ name: item.name }),
        })
        notify('恢复成功，正在刷新...')
        await restoreFromServerAndReload()
    }
    catch (e: any) {
        notify(e.message || '恢复失败', 'err')
    }
    finally {
        busy.value = false
    }
}

async function exportAll() {
    busy.value = true
    try {
        // 先确保最新改动已落盘
        await flushSnapshotNow()
        const auth = getAuthHeader()
        const res = await fetch('/api/state/export', {
            headers: auth ? { Authorization: auth } : {},
            cache: 'no-store',
        })
        if (!res.ok) {
            let msg = `导出失败（${res.status}）`
            try {
                const j = await res.json()
                if (j?.message) {
                    msg = j.message
                }
            }
            catch {}
            throw new Error(msg)
        }
        const blob = await res.blob()
        const now = new Date()
        const pad = (n: number) => String(n).padStart(2, '0')
        const filename = `抽奖完整备份-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 2000)
        notify('已导出完整备份（含名单、中奖记录、奖项、配置、图片/音频资源）')
    }
    catch (e: any) {
        notify(e.message || '导出失败', 'err')
    }
    finally {
        busy.value = false
    }
}

const importInputRef = ref<HTMLInputElement | null>(null)
function pickImportFile() {
    importInputRef.value?.click()
}
async function onImportFile(e: Event) {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) {
        return
    }
    // eslint-disable-next-line no-alert
    if (!window.confirm('导入会覆盖服务端当前的名单、奖项、配置与图片资源，确定继续吗？')) {
        return
    }
    busy.value = true
    try {
        const text = await file.text()
        const json = JSON.parse(text)
        const state = json?.state?.state || json?.state || json
        await apiFetch('/api/state/import', {
            method: 'POST',
            body: JSON.stringify({ state }),
        })
        notify('导入成功，正在刷新...')
        await restoreFromServerAndReload()
    }
    catch (err: any) {
        notify(`导入失败：${err?.message || '文件格式不正确'}`, 'err')
    }
    finally {
        busy.value = false
    }
}

function formatSize(size: number) {
    if (size > 1024 * 1024) {
        return `${(size / 1024 / 1024).toFixed(2)} MB`
    }
    return `${(size / 1024).toFixed(1)} KB`
}
function formatTime(iso: string) {
    if (!iso) {
        return '-'
    }
    try {
        return new Date(iso).toLocaleString('zh-CN', { hour12: false })
    }
    catch {
        return iso
    }
}

onMounted(async () => {
    if (serverMode.value) {
        await loadBackups()
    }
    healthTimer = setInterval(refreshHealth, 4000)
})
onUnmounted(() => {
    if (healthTimer) {
        clearInterval(healthTimer)
    }
})
</script>

<template>
  <div class="w-4/5">
    <PageHeader title="数据与备份">
      <template #buttons>
        <button class="btn btn-outline btn-sm" :disabled="healthRefreshing" @click="refreshHealth">
          刷新状态
        </button>
      </template>
    </PageHeader>

    <div v-if="message" class="mt-3 alert" :class="messageType === 'ok' ? 'alert-success' : 'alert-error'">
      <span>{{ message }}</span>
    </div>

    <!-- 服务状态 -->
    <div class="p-5 mt-4 border rounded-xl bg-base-200 border-base-300">
      <h3 class="mb-3 text-lg font-bold">
        本地服务状态
      </h3>
      <div v-if="!serverMode" class="text-sm text-amber-300">
        当前不是服务端模式（可能通过纯静态方式打开了页面）。请关闭后双击项目根目录的 启动抽奖.bat，数据才会自动落盘到 data 目录。
      </div>
      <div v-else class="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
        <div class="p-3 rounded-lg bg-base-300/60">
          <div class="text-xs opacity-70">
            服务连接
          </div>
          <div class="mt-1 font-bold" :class="syncState.serverOnline ? 'text-green-400' : 'text-red-400'">
            {{ syncState.serverOnline ? '在线' : '离线' }}
          </div>
        </div>
        <div class="p-3 rounded-lg bg-base-300/60">
          <div class="text-xs opacity-70">
            实时同步通道
          </div>
          <div class="mt-1 font-bold" :class="syncState.sseConnected ? 'text-green-400' : 'text-amber-400'">
            {{ syncState.sseConnected ? '已连接' : '未连接' }}
          </div>
        </div>
        <div class="p-3 rounded-lg bg-base-300/60">
          <div class="text-xs opacity-70">
            数据版本号
          </div>
          <div class="mt-1 font-bold">
            #{{ syncState.revision }}
          </div>
        </div>
        <div class="p-3 rounded-lg bg-base-300/60">
          <div class="text-xs opacity-70">
            最近保存
          </div>
          <div class="mt-1 text-xs font-bold">
            {{ formatTime(syncState.lastSavedAt) }}
          </div>
        </div>
        <div class="p-3 rounded-lg md:col-span-2 bg-base-300/60">
          <div class="text-xs opacity-70">
            数据目录
          </div>
          <div class="mt-1 font-mono text-xs break-all">
            {{ syncState.dataDir || '-' }}
          </div>
        </div>
        <div class="p-3 rounded-lg md:col-span-2 bg-base-300/60">
          <div class="text-xs opacity-70">
            保存说明
          </div>
          <div class="mt-1 text-xs">
            修改配置、导入名单、抽奖确认结果后会自动保存；抽奖结果保存失败时会在此提示原因。
          </div>
        </div>
      </div>
      <div v-if="syncState.lastError" class="mt-3 text-sm text-red-400">
        最近一次保存异常：{{ syncState.lastError }}
      </div>
      <div class="flex flex-wrap gap-3 mt-4">
        <button class="btn btn-warning btn-sm" :disabled="busy || !serverMode" @click="saveNow">
          立即保存到磁盘
        </button>
        <button class="btn btn-outline btn-sm" :disabled="busy || !serverMode" @click="exportAll">
          导出完整备份（JSON）
        </button>
        <button class="btn btn-outline btn-sm" :disabled="busy || !serverMode" @click="pickImportFile">
          导入完整备份
        </button>
        <input ref="importInputRef" type="file" accept="application/json,.json" class="hidden" @change="onImportFile">
      </div>
    </div>

    <!-- 备份列表 -->
    <div class="p-5 mt-4 border rounded-xl bg-base-200 border-base-300">
      <div class="flex items-center justify-between mb-3">
        <h3 class="text-lg font-bold">
          自动备份记录
        </h3>
        <div class="flex items-center gap-3">
          <span class="text-xs opacity-70">
            当前数据：版本 #{{ currentRevision }}，{{ formatTime(currentUpdatedAt) }}
          </span>
          <button class="btn btn-xs btn-outline" :disabled="backupsLoading || !serverMode" @click="loadBackups">
            刷新
          </button>
        </div>
      </div>
      <p class="mb-3 text-xs opacity-70">
        每次保存时自动写入 data/state.json，并定期在 data/backups 目录生成备份（最多保留 60 份）；每次写入前会先写临时文件再原子替换，避免断电写坏文件。
      </p>
      <div v-if="backups.length === 0" class="text-sm opacity-60">
        {{ serverMode ? '暂无备份（产生第一次保存后会自动生成）' : '服务端模式下可用' }}
      </div>
      <div v-else class="max-h-80 overflow-auto">
        <table class="table table-sm">
          <thead>
            <tr>
              <th>备份文件</th>
              <th>大小</th>
              <th>生成时间</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in backups" :key="b.name">
              <td class="font-mono text-xs">
                {{ b.name }}
              </td>
              <td>{{ formatSize(b.size) }}</td>
              <td>{{ formatTime(b.mtime) }}</td>
              <td>
                <button class="btn btn-xs btn-warning" :disabled="busy" @click="restoreBackup(b)">
                  恢复此备份
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped></style>
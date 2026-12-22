<script setup lang="ts">
import type { IMusic } from '@/types/storeType'
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useToast } from 'vue-toast-notification'
import PageHeader from '@/components/PageHeader/index.vue'
import useStore from '@/store'
import { getAuthHeader } from '@/utils/auth'
import { previewMusic, stopPreviewMusic } from '@/utils/musicPlayer'

type MusicKey = 'start' | 'end' | 'bg'
type MusicField = 'startMusic' | 'endMusic' | 'bgMusic'
interface MusicFile {
    id: string
    name: string
    url: string
}

const globalConfig = useStore().globalConfig
const { getGlobalConfig: cfg } = storeToRefs(globalConfig)

const musicList = ref<Record<MusicKey, MusicFile[]>>({
    start: [],
    end: [],
    bg: [],
})
const loading = ref(false)
const loadError = ref('')
const previewingId = ref('')
const toast = useToast()
const uploadInputRef = ref<HTMLInputElement | null>(null)
const uploadCategory = ref<MusicKey | null>(null)
const uploadingKey = ref<MusicKey | ''>('')
const uploadError = ref('')

const sections: { key: MusicKey, field: MusicField, title: string, desc: string, defaultName: string }[] = [
    {
        key: 'start',
        field: 'startMusic',
        title: '开始抽奖音乐',
        desc: '点击“开始抽奖”后自动播放，并停止其他正在播放的音乐，只播放一次。',
        defaultName: 'worldcup.mp3',
    },
    {
        key: 'end',
        field: 'endMusic',
        title: '结束抽奖音乐',
        desc: '点击“抽取幸运儿”后自动播放，并停止其他正在播放的音乐，只播放一次。',
        defaultName: 'dong.wav',
    },
    {
        key: 'bg',
        field: 'bgMusic',
        title: '背景音乐',
        desc: '抽奖页右侧音乐按钮控制，默认打开抽奖页即自动循环播放；开始/结束音乐播放时会自动暂停，需人工点击按钮恢复播放。',
        defaultName: '背景音乐1.mp3',
    },
]

async function loadMusicList() {
    loading.value = true
    loadError.value = ''
    try {
        const resp = await fetch('/api/music/list', { cache: 'no-store' })
        if (!resp.ok)
            throw new Error(`读取失败（${resp.status}）`)
        const data = await resp.json()
        musicList.value = {
            start: Array.isArray(data.start) ? data.start : [],
            end: Array.isArray(data.end) ? data.end : [],
            bg: Array.isArray(data.bg) ? data.bg : [],
        }
        ensureSelections()
    }
    catch (e: any) {
        loadError.value = e?.message || '无法读取 static/Music 目录'
    }
    finally {
        loading.value = false
    }
}

function ensureSelections() {
    for (const section of sections) {
        const files = musicList.value[section.key]
        if (!files.length)
            continue
        const current = cfg.value[section.field] as IMusic | undefined
        const exists = current && files.some(f => f.name === current.name)
        if (!exists) {
            const fallback = files.find(f => f.name === section.defaultName) || files[0]
            chooseMusic(section.field, fallback)
        }
    }
}

function isSelected(field: MusicField, item: MusicFile) {
    const current = cfg.value[field] as IMusic | undefined
    return !!current && current.name === item.name
}

function chooseMusic(field: MusicField, item: MusicFile) {
    const music: IMusic = { id: item.id, name: item.name, url: item.url }
    if (field === 'startMusic') {
        globalConfig.setStartMusic(music)
    }
    else if (field === 'endMusic') {
        globalConfig.setEndMusic(music)
    }
    else {
        globalConfig.setBgMusic(music)
    }
}

function currentMissing(key: MusicKey, field: MusicField) {
    const files = musicList.value[key]
    if (!files.length)
        return false
    const current = cfg.value[field] as IMusic | undefined
    return !current || !files.some(f => f.name === current.name)
}

async function preview(item: MusicFile) {
    if (previewingId.value === item.id) {
        stopPreviewMusic()
        previewingId.value = ''
        return
    }
    previewingId.value = item.id
    await previewMusic({ id: item.id, name: item.name, url: item.url })
    setTimeout(() => {
        if (previewingId.value === item.id) {
            previewingId.value = ''
        }
    }, 8000)
}

function triggerUpload(key: MusicKey) {
    uploadError.value = ''
    uploadCategory.value = key
    if (uploadInputRef.value) {
        uploadInputRef.value.value = ''
        uploadInputRef.value.click()
    }
}

async function handleUploadChange(e: Event) {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    const category = uploadCategory.value
    if (!file || !category) {
        return
    }
    uploadError.value = ''
    uploadingKey.value = category
    try {
        const headers: Record<string, string> = {
            'Content-Type': file.type || 'application/octet-stream',
            'X-File-Name': encodeURIComponent(file.name),
        }
        const auth = getAuthHeader()
        if (auth) {
            headers.Authorization = auth
        }
        const resp = await fetch(`/api/music/upload?category=${encodeURIComponent(category)}`, {
            method: 'POST',
            headers,
            body: file,
        })
        let data: any = null
        try {
            data = await resp.json()
        }
        catch {}
        if (!resp.ok) {
            throw new Error(data?.message || `上传失败（${resp.status}）`)
        }
        const uploadedName = data?.item?.name || file.name
        toast.open({
            message: `已上传音乐“${uploadedName}”`,
            type: 'success',
            position: 'top-right',
        })
        await loadMusicList()
    }
    catch (err: any) {
        uploadError.value = err?.message || '上传失败'
        toast.open({
            message: uploadError.value,
            type: 'error',
            position: 'top-right',
            duration: 6000,
        })
    }
    finally {
        uploadingKey.value = ''
        uploadCategory.value = null
        input.value = ''
    }
}

onMounted(loadMusicList)
onBeforeUnmount(stopPreviewMusic)
</script>

<template>
  <div class="pb-10">
    <PageHeader title="音乐管理">
      <template #buttons>
        <div class="flex items-center gap-3">
          <span v-if="loading" class="text-sm opacity-70">读取中...</span>
          <button class="btn btn-primary btn-sm" :disabled="loading" @click="loadMusicList">
            刷新音乐列表
          </button>
        </div>
      </template>
    </PageHeader>

    <p class="mb-5 text-sm opacity-80">
      音乐文件读取自项目目录 <code>static/Music</code>：开始音乐放在 <code>Start</code> 子目录，结束音乐放在 <code>end</code> 子目录，背景音乐放在 <code>Music</code> 根目录。可点击各分类中的“上传音乐”直接上传，单个文件不超过100MB，支持 mp3、wav、ogg、m4a、flac、aac。
    </p>

    <input
      ref="uploadInputRef"
      type="file"
      class="hidden"
      accept=".mp3,.wav,.ogg,.m4a,.flac,.aac,audio/*"
      @change="handleUploadChange"
    >

    <div v-if="loadError" class="alert alert-error mb-4">
      <span>{{ loadError }}</span>
    </div>
    <div v-if="uploadError" class="mb-4 alert alert-error">
      <span>{{ uploadError }}</span>
    </div>

    <div class="grid grid-cols-1 gap-5 xl:grid-cols-3">
      <div v-for="section in sections" :key="section.key" class="card bg-base-200 border border-base-300">
        <div class="card-body p-5">
          <h3 class="text-lg font-bold">
            {{ section.title }}
          </h3>
          <p class="text-xs leading-5 opacity-70">
            {{ section.desc }}
          </p>
          <div class="flex items-center justify-between mt-2">
            <div class="flex items-center gap-2 text-sm">
              <span class="opacity-70">当前选择：</span>
              <span class="font-semibold text-warning">
                {{ (cfg[section.field] as IMusic)?.name || '未选择' }}
              </span>
            </div>
            <button
              class="btn btn-primary btn-xs"
              :disabled="uploadingKey !== ''"
              @click="triggerUpload(section.key)"
            >
              {{ uploadingKey === section.key ? '上传中...' : '上传音乐' }}
            </button>
          </div>

          <div v-if="currentMissing(section.key, section.field)" class="mt-2 text-xs text-error">
            当前选择的文件不在目录中，请重新选择（默认：{{ section.defaultName }}）
          </div>

          <div v-if="musicList[section.key].length === 0 && !loading" class="mt-4 text-sm opacity-60">
            目录中没有找到音频文件，请将 mp3/wav 等文件放入对应目录后刷新。
          </div>

          <div v-else class="mt-4 flex max-h-96 flex-col gap-2 overflow-y-auto pr-1">
            <label
              v-for="item in musicList[section.key]"
              :key="item.id"
              class="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 transition"
              :class="isSelected(section.field, item) ? 'border-warning bg-warning/15' : 'border-base-300 hover:bg-base-300/50'"
            >
              <span class="flex min-w-0 items-center gap-2">
                <input
                  type="radio"
                  class="radio radio-sm radio-warning"
                  :name="section.key"
                  :checked="isSelected(section.field, item)"
                  @change="chooseMusic(section.field, item)"
                >
                <span class="truncate text-sm" :title="item.name">{{ item.name }}</span>
              </span>
              <button class="btn btn-xs btn-outline" @click.prevent="preview(item)">
                {{ previewingId === item.id ? '停止' : '试听' }}
              </button>
            </label>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
</style>